// Saved campaigns survive a change of the state's format.
import { describe, expect, it } from 'vitest';
import {
  applyEffects,
  convertFact,
  emptyState,
  invertEffects,
  logStart,
  migrateState,
  newClientState,
  replay,
  SeededRandom,
  ManualClock,
  STATE_SCHEMA_VERSION,
  StateError,
  TableClient,
  type Effect,
  type Fact,
  type Json,
  type PlayerView,
  type View,
} from '../src/index.ts';
import { aliceView, dmKey, HERO, withHero } from './session.ts';

/** A character as the first build of format 1 wrote it. */
const oldCharacter = (id: string): Json => ({
  id, owner: null, rev: {}, name: id, species: 'srd52:species/human', background: null,
  abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
  classes: [{ class: 'srd52:class/fighter', subclass: null, levels: 1, hpRolls: [10] }],
  choices: {}, spells: { known: {}, prepared: {} }, text: { backstory: '', notes: '', appearance: '' },
  hp: { damage: 0, temp: 0, bonusMax: 0 }, deathSaves: { successes: 0, failures: 0 }, hitDice: { used: {} }, exhaustion: 0,
  conditions: {}, slots: { used: {}, pactUsed: 0 }, resources: {}, concentration: null, inspiration: 0, forms: { active: null },
  inventory: { itm_1: { entry: 'srd52:item/shield', shownAs: null, quantity: 1, charges: 0, attuned: false } },
  coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
});

const fact = (seq: number, sv: number, effects: readonly Effect[]): Fact => ({
  epoch: 'E1', seq, prev: 'p', sv, time: seq, kind: 'system', system: { type: 'clamp' }, status: 'accepted', effects, sig: 's',
});
const born = (id: string): Effect => ({ op: 'put', path: ['characters', id], value: oldCharacter(id), prev: null });
const hurt = (id: string): Effect => ({ op: 'add', path: ['characters', id, 'hp', 'damage'], by: 3 });

const keysOf = (value: object | undefined): string[] => Object.keys(value ?? {}).toSorted();

describe('state formats', () => {
  it('the start of a log, converted, is the empty state of today', () => {
    const start = logStart('cmp_1');
    expect(migrateState(start.state, start.sv)).toEqual(emptyState('cmp_1'));
  });

  it('a campaign of format 1 gains what today’s characters have, and keeps what it had', () => {
    const { state, sv } = replay(logStart('cmp_1'), [fact(1, 1, [born('chr_b'), born('chr_a')]), fact(2, 1, [hurt('chr_a')])]);
    expect(sv).toBe(1);
    const now = migrateState(state, sv);
    const today = withHero().state.characters[HERO];
    expect(keysOf(now.characters['chr_a'])).toEqual(keysOf(today));
    expect(now.characters['chr_a']).toMatchObject({ name: 'chr_a', hp: { damage: 3 }, spells: {}, effects: {}, overrides: {}, granted: {}, inventory: { itm_1: { equipped: false, quantity: 1 } } });
    expect(now.characters['chr_a']?.arms.colour).not.toBe(now.characters['chr_b']?.arms.colour);
  });

  it('keeps what later builds of format 1 already wrote', () => {
    const s = withHero();
    expect(migrateState(s.state, 1)).toEqual(s.state);
  });

  it('a log that crosses the formats replays with the conversion where the new one begins', () => {
    const arms = { colour: 'teal', second: 'gold', pattern: 'pale' };
    const before = [fact(1, 1, [born('chr_a')])];
    const converted = migrateState(replay(logStart('cmp_1'), before).state, 1);
    const prev = converted.characters['chr_a']?.arms as unknown as Json;
    const after = [fact(2, 2, [{ op: 'set', path: ['characters', 'chr_a', 'arms'], value: arms, prev }]), fact(3, 2, [hurt('chr_a')])];
    expect(replay(logStart('cmp_1'), [...before, ...after]).state.characters['chr_a']).toMatchObject({ arms, hp: { damage: 3 } });
  });

  it('refuses a fact of a newer format, or a format that goes back', () => {
    expect(() => replay(logStart('cmp_1'), [fact(1, STATE_SCHEMA_VERSION + 1, [])])).toThrow(StateError);
    expect(() => replay(logStart('cmp_1'), [fact(1, 2, []), fact(2, 1, [])])).toThrow(StateError);
  });

  it('a fight and the prepared encounters of format 3 gain hit points and armor class not known', () => {
    const goblin = { kind: 'monster', monster: 'srd52:monster/goblin-warrior', name: 'Goblin', initiative: 12, damage: 4, conditions: {}, reveal: 'name' };
    const hero = { kind: 'character', character: 'chr_a', initiative: 15 };
    const combat = { id: 'cmb_1', round: 1, turn: null, order: ['cbt_g', 'cbt_h'], combatants: { cbt_g: goblin, cbt_h: hero }, timers: {} };
    const encounter = { name: 'Mill', monsters: [{ name: 'Goblin', monster: null, count: 2, reveal: 'hidden' }] };
    const old = { ...emptyState('cmp_1'), combat, world: { enc_mill0001: encounter, note_1: 'a note', list: [1] } } as unknown as Parameters<typeof migrateState>[0];
    const now = migrateState(old, 3);
    expect(now.combat?.combatants).toEqual({ cbt_g: { ...goblin, ac: null, maxHp: null }, cbt_h: { ...hero, reveal: 'name' } });
    expect(now.world).toEqual({ enc_mill0001: { name: 'Mill', monsters: [{ ...encounter.monsters[0], ac: null, maxHp: null }], characters: [] }, note_1: 'a note', list: [1] });
    expect(migrateState({ ...old, combat: null }, 3).combat).toBeNull();
  });

  it('a character of format 4 has at least the experience of its level, and knows which levels gave it', () => {
    const of = (levels: number, experience?: number) => ({ ...(oldCharacter('chr_a') as object), classes: [{ class: 'srd52:class/fighter', subclass: null, levels, hpRolls: [] }], ...(experience === undefined ? {} : { experience }) });
    const old = { ...emptyState('cmp_1'), characters: { chr_a: of(4), chr_b: of(4, 1000), chr_c: of(3, 1000), chr_d: { name: 'part' } } } as unknown as Parameters<typeof migrateState>[0];
    const now = migrateState(old, 4).characters;
    expect(now['chr_a']).toMatchObject({ experience: 2700, experienceLent: { 2: 300, 3: 600, 4: 1800 } });
    expect(now['chr_b']).toMatchObject({ experience: 2700, experienceLent: { 4: 1700 } });
    expect(now['chr_c']).toMatchObject({ experience: 1000, experienceLent: {} });
    expect(now['chr_d']).toEqual({ name: 'part', experience: 0, experienceLent: {}, npc: false });
  });

  it('in format 6 nobody was marked as a character nobody plays, and everyone in a fight was seen', () => {
    const fighter = { kind: 'character', character: 'chr_a', initiative: 15 };
    const goblin = { kind: 'monster', name: 'Goblin', reveal: 'hidden' };
    const old = {
      ...emptyState('cmp_1'),
      characters: { chr_a: { name: 'A', owner: null } },
      combat: { id: 'cmb_1', combatants: { cbt_a: fighter, cbt_g: goblin } },
      world: { enc_mill0001: { name: 'Mill', monsters: [] }, note_1: 'a note' },
    } as unknown as Parameters<typeof migrateState>[0];
    const now = migrateState(old, 6);
    expect(now.characters).toEqual({ chr_a: { name: 'A', owner: null, npc: false } });
    expect(now.combat).toEqual({ id: 'cmb_1', combatants: { cbt_a: { ...fighter, reveal: 'name' }, cbt_g: goblin } });
    expect(now.world).toEqual({ enc_mill0001: { name: 'Mill', monsters: [], characters: [] }, note_1: 'a note' });
    expect(migrateState({ characters: {} } as unknown as Parameters<typeof migrateState>[0], 6)).toEqual({ characters: {} });
  });

  it('does not modify the state it converts', () => {
    const { state } = replay(logStart('cmp_1'), [fact(1, 1, [born('chr_a')])]);
    const copy = structuredClone(state);
    migrateState(state, 1);
    expect(state).toEqual(copy);
  });
});

describe('a fact of an older format, converted', () => {
  it('keeps effects the new shape still takes', () => {
    const before = replay(logStart('cmp_1'), [fact(1, 1, [born('chr_a')])]);
    const damage = fact(2, 1, [hurt('chr_a')]);
    expect(convertFact(before, damage)).toEqual({ ...damage, sv: STATE_SCHEMA_VERSION });
  });

  it('records what the conversion gives, so the inverse fits the converted state', () => {
    const start = logStart('cmp_1');
    const other = fact(1, 1, [born('chr_b')]);
    const birth = fact(2, 1, [born('chr_a')]);
    const now = migrateState(replay(start, [other, birth, fact(3, 1, [born('chr_0')])]).state, 1);
    const converted = convertFact(replay(start, [other]), birth);
    expect(converted.effects).toEqual([{ op: 'put', path: ['characters', 'chr_a'], value: now.characters['chr_a'], prev: null }]);
    expect(Object.keys(applyEffects(now as never, invertEffects(converted.effects))['characters'] as object)).toEqual(['chr_b', 'chr_0']);
  });

  it('a level and an award of format 4 move the total, so an undo leaves what came later', () => {
    const at = (field: string) => ['characters', 'chr_a', 'classes', '0', field];
    const start = replay(logStart('cmp_1'), [fact(1, 1, [born('chr_a')])]);
    const second = fact(2, 4, [{ op: 'set', path: at('levels'), value: 2, prev: 1 }, { op: 'set', path: at('hpRolls'), value: [10, 6], prev: [10] }]);
    const award = fact(3, 4, [{ op: 'put', path: ['characters', 'chr_a', 'experience'], value: 350, prev: null }]);
    // The level keeps the fields it wrote, so a subclass picked since does not stop its undo.
    expect(convertFact(start, second).effects).toEqual([...second.effects, { op: 'add', path: ['characters', 'chr_a', 'experience'], by: 300 }, { op: 'put', path: ['characters', 'chr_a', 'experienceLent', '2'], value: 300, prev: null }]);
    expect(convertFact(replay(start, [second]), award).effects).toContainEqual({ op: 'add', path: ['characters', 'chr_a', 'experience'], by: 50 });
  });

  it('a counter stays a counter, a written value stays written', () => {
    const before = replay(logStart('cmp_1'), [fact(1, 1, [born('chr_a')])]);
    const mixed: Effect[] = [
      { op: 'add', path: ['characters', 'chr_a', 'resources', 'x'], by: 2 },
      { op: 'set', path: ['characters', 'chr_a', 'abilities', 'str'], value: 12, prev: 10 },
      // The old shape of spells is gone in the new one, so these effects cannot be kept as they are.
      { op: 'put', path: ['characters', 'chr_a', 'spells', 'known', 'srd52:spell/light'], value: true, prev: null },
    ];
    expect(convertFact(before, fact(2, 1, mixed)).effects).toEqual([
      { op: 'set', path: ['characters', 'chr_a', 'abilities', 'str'], value: 12, prev: 10 },
      { op: 'add', path: ['characters', 'chr_a', 'resources', 'x'], by: 2 },
    ]);
  });
});

describe('a saved view of an older format', () => {
  const options = { key: dmKey, random: new SeededRandom(1), clock: new ManualClock() };
  const view = {
    kind: 'player', at: { epoch: 'E1', seq: 1 }, me: { person: 'p', role: 'player', characters: ['chr_a'] },
    characters: { chr_a: oldCharacter('chr_a'), chr_b: { id: 'chr_b', name: 'B' } }, combat: { id: 'c' }, pending: {},
  } as unknown as View;
  const saved = { ...newClientState('cmp_1', 'table'), view, outbox: [] };

  it('keeps the player’s own sheet, converted as the table converts it', () => {
    const client = new TableClient(saved, options);
    const now = migrateState(replay(logStart('cmp_1'), [fact(1, 1, [born('chr_a')])]).state, 1);
    expect(client.view).toMatchObject({ at: view.at, characters: { chr_a: now.characters['chr_a'] }, combat: null });
    expect(Object.keys((client.view as PlayerView).characters)).toEqual(['chr_a']);
    expect(client.state.viewFormat).toBe(STATE_SCHEMA_VERSION);
  });

  it('gives an empty history and journal to one saved before views carried them', () => {
    expect(new TableClient({ ...saved, viewFormat: STATE_SCHEMA_VERSION }, options).view).toEqual({ ...view, history: {}, journal: {} });
    expect(new TableClient(saved, options).view).toMatchObject({ history: {}, journal: {} });
  });

  it('leaves today’s as it is, and drops one it cannot read', () => {
    const today = { ...view, history: {}, journal: {} } as View;
    expect(new TableClient({ ...saved, view: today, viewFormat: STATE_SCHEMA_VERSION }, options).view).toBe(today);
    expect(new TableClient({ ...saved, viewFormat: STATE_SCHEMA_VERSION + 1 }, options).view).toBeNull();
  });
});

/** The shape of what is saved, as paths; records keyed by id are left out. */
function shapeOf(value: unknown, path = ''): string[] {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return [path];
  const entries = Object.entries(value);
  return entries.length === 0 ? [path] : entries.flatMap(([k, v]) => shapeOf(v, `${path}.${k}`)).toSorted();
}

describe('a change of shape needs a new format', () => {
  // When this fails, add a step to migrations.ts; only then write the new shape here, with the new number. A field of
  // the view alone, which the table sends again whole, needs no number: `convertView` gives it a default.
  it('a new character and a new campaign have the shape of their format', () => {
    const s = withHero();
    const playerView = { ...aliceView(s), members: {}, me: {} };
    expect({ format: STATE_SCHEMA_VERSION, campaign: Object.keys(s.state).toSorted(), character: shapeOf(s.state.characters[HERO]), playerView: shapeOf(playerView).filter((p) => !p.startsWith('.characters.')) }).toMatchSnapshot();
  });
});
