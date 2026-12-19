// The rules of play, by the engine's play functions: our counters go in as its play state and come back out.
import {
  applyDamage,
  applyHealing,
  createPlayState,
  currentHp,
  deathSaveRoll,
  gainTempHp,
  longRest,
  setDeathSave,
  setExhaustion,
  shortRest,
  spendHitDie,
  type PlayState,
} from 'srd-rules-engine';
import type { DerivedSheet, PlayCounters, PlayRules } from './types.ts';

const SPELL_LEVELS = 9;
const DEATH_SAVE_DC = 10;
/** What each level of exhaustion takes from a d20 test (2024). */
const EXHAUSTION_PENALTY = 2;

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
  const all = sheet.resources.filter((r) => r.recovery === 'short').map((r) => r.stored ?? r.id);
  const partial = sheet.resources.flatMap((r) => (r.recovery === 'long' && r.shortRegain ? [{ id: r.stored ?? r.id, count: r.shortRegain }] : []));
  return { all, partial };
}

const rules: PlayRules = {
  damage: (play, sheet, amount, critical) =>
    through(play, sheet.hitPoints.max, (p) => {
      const next = applyDamage(p, sheet.hitPoints.max, amount);
      const hitWhileDown = currentHp(p, sheet.hitPoints.max) === 0 && amount > p.tempHp;
      return critical && hitWhileDown ? setDeathSave(next, 'failures', next.deathSaves.failures + 1) : next;
    }),
  deathSave: (play, sheet, natural, bonus) => {
    // A 1 and a 20 count by the die alone; anything else by the total, which the engine reads as a plain success or failure.
    const total = natural + bonus - EXHAUSTION_PENALTY * play.exhaustion;
    const read = natural === 1 || natural === 20 ? natural : total >= DEATH_SAVE_DC ? DEATH_SAVE_DC : DEATH_SAVE_DC - 1;
    return through(play, sheet.hitPoints.max, (p) => deathSaveRoll(p, sheet.hitPoints.max, read));
  },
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
