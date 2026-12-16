// The rules of play, by the engine's play functions: our counters go in as its play state and come back out.
import {
  applyDamage,
  applyHealing,
  createPlayState,
  currentHp,
  gainTempHp,
  longRest,
  setExhaustion,
  shortRest,
  spendHitDie,
  type PlayState,
} from 'srd-rules-engine';
import type { DerivedSheet, PlayCounters, PlayRules } from './types.ts';

const SPELL_LEVELS = 9;

function toEngine(play: PlayCounters, max: number): PlayState {
  return {
    ...createPlayState(),
    hp: Math.max(0, max - play.damage),
    tempHp: play.temp,
    deathSaves: { ...play.deathSaves },
    ...(play.exhaustion > 0 && { exhaustion: play.exhaustion }),
    hitDiceUsed: { ...play.hitDiceUsed },
    slotsUsed: Array.from({ length: SPELL_LEVELS }, (_, i) => play.slotsUsed[String(i + 1)] ?? 0),
    pactUsed: play.pactUsed,
    resourcesUsed: { ...play.resourcesUsed },
  };
}

/** Hit points the engine left alone keep their damage, even past a maximum lowered since. */
function fromEngine(before: PlayCounters, was: PlayState, next: PlayState, max: number): PlayCounters {
  const hp = currentHp(next, max);
  const damage = hp === currentHp(was, max) ? before.damage : max - hp;
  const slotsUsed: Record<string, number> = { ...before.slotsUsed };
  next.slotsUsed.forEach((used, i) => {
    if (used !== was.slotsUsed[i]) slotsUsed[String(i + 1)] = used;
  });
  return {
    damage,
    temp: next.tempHp,
    deathSaves: { ...next.deathSaves },
    exhaustion: next.exhaustion ?? 0,
    hitDiceUsed: { ...next.hitDiceUsed },
    slotsUsed,
    pactUsed: next.pactUsed ?? 0,
    resourcesUsed: { ...next.resourcesUsed },
  };
}

/** Runs one change of the engine's on our counters. */
function through(play: PlayCounters, max: number, change: (p: PlayState) => PlayState): PlayCounters {
  const was = toEngine(play, max);
  return fromEngine(play, was, change(was), max);
}

function restoredOnShortRest(sheet: DerivedSheet): { all: string[], partial: { id: string, count: number }[] } {
  const all = sheet.resources.filter((r) => r.recovery === 'short').map((r) => r.id);
  const partial = sheet.resources.flatMap((r) => (r.recovery === 'long' && r.shortRegain ? [{ id: r.id, count: r.shortRegain }] : []));
  return { all, partial };
}

const rules: PlayRules = {
  damage: (play, sheet, amount) => through(play, sheet.hitPoints.max, (p) => applyDamage(p, sheet.hitPoints.max, amount)),
  heal: (play, sheet, amount) => through(play, sheet.hitPoints.max, (p) => applyHealing(p, sheet.hitPoints.max, amount)),
  // The maximum plays no part in temporary hit points; any positive number keeps `hp` as it is.
  tempHp: (play, amount) => through(play, Number.MAX_SAFE_INTEGER, (p) => gainTempHp(p, amount)),
  spendHitDie: (play, sheet, die, rolled) =>
    through(play, sheet.hitPoints.max, (p) => spendHitDie(p, sheet.hitPoints.max, die, rolled, sheet.abilityModifiers.con)),
  shortRest: (play, sheet) => {
    const { all, partial } = restoredOnShortRest(sheet);
    return through(play, sheet.hitPoints.max, (p) => shortRest(p, sheet.shortRestSlots, all, partial));
  },
  longRest: (play, sheet) => through(play, sheet.hitPoints.max, (p) => longRest(p, sheet.hitPoints.hitDice, { allHitDice: true })),
  setExhaustion: (play, level) => through(play, Number.MAX_SAFE_INTEGER, (p) => setExhaustion(p, level)),
};

export const srdPlay: PlayRules = Object.freeze(rules);
