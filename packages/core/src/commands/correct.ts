// Corrections of stored values: one recorded command for each value no other command can set to every valid
// value. A counter moves by the difference from the value its author saw, so changes made meanwhile still add up; a
// written value is set.
import * as v from 'valibot';
import type { Effect, Path } from '../log/types.ts';
import type { Handler, HandlerResult } from '../pipeline/types.ts';
import { experienceFloor, experienceOf, MAX_EXPERIENCE } from '../rules/experience.ts';
import { counterAmong } from '../rules/stored-ids.ts';
import type { DerivedSheet, RulesEngine, RulesPacks } from '../rules/types.ts';
import type { CampaignState, Character } from '../state/types.ts';
import { correctionNote, integer } from './active.ts';
import { characterId, contentId, parseArgs } from './args.ts';
import { classIn, classPath, knownTo, type PlayerPacks } from './character.ts';
import { add, done, own, put, refuse, set } from './effects.ts';
import { experienceLowest, experienceTo } from './experience-total.ts';
import { itemInstanceId, MAX_QUANTITY } from './inventory.ts';
import { counterLimit, playSheet } from './play.ts';

const MAX_LEVEL = 20;
const MAX_DIE = 12;
const MAX_BONUS_HP = 10_000;
const MAX_TEMP_HP = 100_000;
const MAX_HIT_DICE = 40;
const MAX_CHARGES = 1_000;
const MAX_USES = 1_000;
const MAX_INSPIRATION = 1;

const base = { character: characterId, note: correctionNote };
const moved = (min: number, max: number) => ({ from: integer(min, max), to: integer(min, max) });

const correctSchema = v.variant('field', [
  v.strictObject({ ...base, field: v.literal('hpRoll'), class: contentId, level: integer(1, MAX_LEVEL), value: integer(1, MAX_DIE) }),
  v.strictObject({ ...base, field: v.literal('subclass'), class: contentId, subclass: v.nullable(contentId) }),
  v.strictObject({ ...base, field: v.literal('bonusMax'), value: integer(-MAX_BONUS_HP, MAX_BONUS_HP) }),
  v.strictObject({ ...base, field: v.literal('tempHp'), ...moved(0, MAX_TEMP_HP) }),
  v.strictObject({ ...base, field: v.literal('deathSaves'), which: v.picklist(['successes', 'failures']), ...moved(0, 3) }),
  v.strictObject({ ...base, field: v.literal('hitDiceUsed'), die: v.picklist(['d6', 'd8', 'd10', 'd12']), ...moved(0, MAX_HIT_DICE) }),
  v.strictObject({ ...base, field: v.literal('resourceUsed'), resource: v.pipe(v.string(), v.minLength(1), v.maxLength(200)), ...moved(0, MAX_USES) }),
  v.strictObject({ ...base, field: v.literal('itemQuantity'), instance: itemInstanceId, ...moved(1, MAX_QUANTITY) }),
  v.strictObject({ ...base, field: v.literal('itemCharges'), instance: itemInstanceId, ...moved(0, MAX_CHARGES) }),
  v.strictObject({ ...base, field: v.literal('inspiration'), ...moved(0, MAX_INSPIRATION) }),
  v.strictObject({ ...base, field: v.literal('experience'), ...moved(0, MAX_EXPERIENCE) }),
]);

type Correction = v.InferOutput<typeof correctSchema>;
/** The values `correct` sets right. */
export type CorrectField = Correction['field'];

/** How a stored field of a character is set right: by `correct`, by the commands that write it, or not, and why. */
export type FieldRepair = { readonly correct: CorrectField } | { readonly by: readonly string[] } | { readonly not: string };

/**
 * Every stored field of a character, by path (`*` for an array index or a record's key). A test holds it whole: a
 * field added to the character must be listed here.
 */
export const CHARACTER_FIELDS = {
  id: { not: "the record's key: a character with another id is another character" },
  owner: { by: ['assignCharacter'] },
  npc: { by: ['setNpc', 'assignCharacter'] },
  archived: { by: ['archiveCharacter', 'restoreCharacter'] },
  rev: { not: 'kept by the table for each write, never by a person' },
  name: { by: ['setText'] },
  species: { by: ['setSpecies'] },
  background: { by: ['setBackground'] },
  abilities: { by: ['setAbilities'] },
  'classes.*.class': { by: ['gainLevel', 'gainLevels', 'removeLevel'] },
  'classes.*.subclass': { correct: 'subclass' },
  'classes.*.levels': { by: ['gainLevel', 'gainLevels', 'removeLevel'] },
  'classes.*.hpRolls': { correct: 'hpRoll' },
  choices: { by: ['chooseFeature'] },
  granted: { by: ['grantEntry', 'revokeEntry'] },
  spells: { by: ['learnSpell', 'forgetSpell', 'prepareSpells'] },
  text: { by: ['setText'] },
  arms: { by: ['setArms'] },
  'hp.damage': { by: ['applyDamage', 'heal', 'damageTargets', 'healTargets'] },
  'hp.temp': { correct: 'tempHp' },
  'inventory.*.lasts': { by: ['makeItems', 'removeItem'] },
  'hp.bonusMax': { correct: 'bonusMax' },
  'deathSaves.successes': { correct: 'deathSaves' },
  'deathSaves.failures': { correct: 'deathSaves' },
  'hitDice.used': { correct: 'hitDiceUsed' },
  exhaustion: { by: ['setExhaustion'] },
  conditions: { by: ['addCondition', 'removeCondition'] },
  'slots.used': { by: ['spendSlot', 'restoreSlot'] },
  'slots.pactUsed': { by: ['spendSlot', 'restoreSlot'] },
  'resources.*.used': { correct: 'resourceUsed' },
  'resources.*.held': { by: ['useResource', 'restoreResource'] },
  concentration: { by: ['startConcentration', 'endConcentration', 'concentrationSave'] },
  inspiration: { correct: 'inspiration' },
  experience: { correct: 'experience' },
  experienceLent: { by: ['gainLevel', 'gainLevels', 'removeLevel'] },
  'forms.active': { not: 'no command writes it' },
  'inventory.*.entry': { by: ['removeItem', 'addItem', 'giveItem'] },
  'inventory.*.shownAs': { by: ['addItem', 'identifyItem'] },
  'inventory.*.quantity': { correct: 'itemQuantity' },
  'inventory.*.charges': { correct: 'itemCharges' },
  'inventory.*.used': { correct: 'resourceUsed' },
  'inventory.*.equipped': { by: ['equip', 'unequip'] },
  'inventory.*.attuned': { by: ['attune', 'unattune'] },
  coins: { by: ['gainCoins', 'spendCoins', 'moveCoins'] },
  effects: { by: ['addEffect', 'endEffect'] },
  overrides: { by: ['setOverride'] },
} as const satisfies Readonly<Record<string, FieldRepair>>;

interface Counter {
  readonly path: Path
  readonly current: number
  /** The highest it may reach; the lowest is the schema's. */
  readonly max: number
  readonly min: number
  /** Absent: the counter has no record yet, and the effect puts one. */
  readonly record?: { readonly path: Path, readonly field: string }
}

/** Where a move of `wanted` stops. A counter already past a bound (its maximum lowered since) may move back towards it, never further away. */
function bounded(counter: Counter, next: number, wanted: number): number {
  if (wanted > 0) return next > counter.max ? Math.max(counter.current, counter.max) : next;
  return next < counter.min ? Math.min(counter.current, counter.min) : next;
}

/** A move of a counter: by `to - from`, as its author saw it. */
interface Move {
  readonly from: number
  readonly to: number
}

/**
 * A counter moved by `to - from`. Past its bounds it is refused when sent, so the author sees it at once; when the DM
 * approves it later, it stops at the bound, since the counter may have moved while it waited.
 */
function move(counter: Counter, { from, to }: Move, granted: boolean): HandlerResult {
  const wanted = to - from;
  if (wanted === 0) return done();
  const next = counter.current + wanted;
  const kept = bounded(counter, next, wanted);
  if (kept !== next && !granted) return refuse('outOfRange', { now: counter.current, by: wanted });
  const by = kept - counter.current;
  const capped = kept !== next ? { capped: true } : {};
  if (by === 0) return { effects: [], ...capped };
  const effect: Effect = counter.record ? put(counter.record.path, { [counter.record.field]: by }, undefined) : add(counter.path, by);
  return { effects: [effect], ...capped };
}

/** The total moves from the one shown, which a level given some other way may have raised above the one stored. */
function experience(c: Character, at: Path, a: Move, granted: boolean): HandlerResult {
  const current = experienceOf(c);
  const result = move({ path: [...at, 'experience'], current, min: experienceFloor(c), max: MAX_EXPERIENCE }, a, granted);
  if ('reject' in result) return result;
  const by = result.effects.reduce((sum, e) => sum + (e.op === 'add' ? e.by : 0), 0);
  return { ...result, effects: experienceTo(c, current + by) };
}

function item(c: Character, at: Path, instance: string, field: 'quantity' | 'charges', a: Move, granted: boolean): HandlerResult {
  const it = own(c.inventory, instance);
  if (!it) return refuse('noItem');
  const max = field === 'quantity' ? MAX_QUANTITY : MAX_CHARGES;
  return move({ path: [...at, 'inventory', instance, field], current: it[field], min: field === 'quantity' ? 1 : 0, max }, a, granted);
}

function resourceUsed(c: Character, sheet: DerivedSheet, at: Path, a: Extract<Correction, { field: 'resourceUsed' }>, counter: string, granted: boolean): HandlerResult {
  const resource = sheet.resources.find((r) => r.id === counter);
  if (resource?.item !== undefined) {
    return move({ path: [...at, 'inventory', resource.item, 'used'], current: own(c.inventory, resource.item)?.used ?? 0, min: 0, max: resource.max }, a, granted);
  }
  // A record the sheet has no counter for is named by its own id.
  const key = resource ? (resource.stored ?? resource.id) : a.resource;
  const record = own(c.resources, key);
  // One filled in play counts the points held, which `useResource` and `restoreResource` move to any value.
  if (resource?.fills === 'play') return refuse('noResource');
  const max = resource?.max;
  // A record for a use the sheet no longer has can only go down.
  if (max === undefined && !record) return refuse('noResource');
  const path = [...at, 'resources', key];
  const current = record?.used ?? 0;
  return move({ path: [...path, 'used'], current, min: 0, max: max ?? current, ...(record ? {} : { record: { path, field: 'used' } }) }, a, granted);
}

/** An item is never undone below one: none is the instance taken away (`removeItem`). */
const floor: NonNullable<Handler['floor']> = (state, path) => (path[2] === 'inventory' && path[4] === 'quantity' ? 1 : experienceLowest(state, path));

type Run = (c: Character, sheet: DerivedSheet, at: Path) => HandlerResult;

export function correctHandlers(engine: RulesEngine, packs: RulesPacks, players?: PlayerPacks): Readonly<Record<string, Handler>> {
  const withSheet = (state: CampaignState, id: string, run: Run): HandlerResult => {
    const c = own(state.characters, id);
    if (!c) return refuse('noCharacter');
    const sheet = playSheet(engine, packs, c);
    return sheet ? run(c, sheet, ['characters', c.id]) : refuse('badCharacter');
  };

  const classOf = (c: Character, id: string) => classIn(c, id, packs);

  const hpRoll = (c: Character, at: Path, a: Extract<Correction, { field: 'hpRoll' }>): HandlerResult => {
    const cls = classOf(c, a.class);
    if (!cls) return refuse('noSuchClass');
    const die = packs.hitDie(cls.class);
    if (a.level > cls.levels || die === null || a.value > die) return refuse('invalidArgs');
    if (cls.hpRolls[a.level - 1] === a.value) return done();
    const hpRolls = cls.hpRolls.map((n, i) => (i === a.level - 1 ? a.value : n));
    return done(set([...classPath(c, cls), 'hpRolls'], hpRolls, cls.hpRolls));
  };

  const subclass = (c: Character, at: Path, a: Extract<Correction, { field: 'subclass' }>, known: ReturnType<typeof knownTo>): HandlerResult => {
    const cls = classOf(c, a.class);
    if (!cls) return refuse('noSuchClass');
    const live = a.subclass === null ? null : known(a.subclass, 'subclass');
    if (a.subclass !== null && live === null) return refuse('unknownContent');
    if (cls.subclass === live || (live !== null && cls.subclass !== null && packs.resolve(cls.subclass) === live)) return done();
    return done(set([...classPath(c, cls), 'subclass'], live, cls.subclass));
  };

  const correct: Handler['resolve'] = (state, args, _dice, by, granted) => {
    const a = parseArgs(correctSchema, args);
    return withSheet(state, a.character, (c, sheet, at) => {
      switch (a.field) {
        case 'hpRoll':
          return hpRoll(c, at, a);
        case 'subclass':
          return subclass(c, at, a, knownTo(packs, players, by));
        case 'bonusMax':
          return c.hp.bonusMax === a.value ? done() : done(set([...at, 'hp', 'bonusMax'], a.value, c.hp.bonusMax));
        case 'tempHp':
          return move({ path: [...at, 'hp', 'temp'], current: c.hp.temp, min: 0, max: MAX_TEMP_HP }, a, granted);
        case 'deathSaves':
          return move({ path: [...at, 'deathSaves', a.which], current: c.deathSaves[a.which], min: 0, max: 3 }, a, granted);
        case 'hitDiceUsed': {
          const max = own(sheet.hitPoints.hitDice, a.die) ?? 0;
          return move({ path: [...at, 'hitDice', 'used', a.die], current: own(c.hitDice.used, a.die) ?? 0, min: 0, max }, a, granted);
        }
        case 'resourceUsed':
          return resourceUsed(c, sheet, at, a, counterAmong(packs.counter(a.resource), sheet.resources), granted);
        case 'itemQuantity':
          return item(c, at, a.instance, 'quantity', a, granted);
        case 'itemCharges':
          return item(c, at, a.instance, 'charges', a, granted);
        case 'inspiration':
          return move({ path: [...at, 'inspiration'], current: c.inspiration, min: 0, max: MAX_INSPIRATION }, a, granted);
        case 'experience':
          return experience(c, at, a, granted);
      }
    });
  };

  const played = counterLimit(engine, packs);
  /** The bounds `correct` keeps a counter in, so an undo keeps it there too. */
  const limit: Handler['limit'] = (state, path) => {
    const [field, key, sub] = path.slice(2);
    if (field === 'hp' && key === 'temp') return MAX_TEMP_HP;
    if (field === 'inspiration') return MAX_INSPIRATION;
    if (field === 'experience') return MAX_EXPERIENCE;
    if (field === 'inventory' && sub === 'quantity') return MAX_QUANTITY;
    if (field === 'inventory' && sub === 'charges') return MAX_CHARGES;
    return played(state, path);
  };
  return { correct: { category: 'override', version: 1, resolve: correct, limit, floor } };
}
