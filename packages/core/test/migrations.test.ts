// Saved campaigns survive a change of the state's format.
import { describe, expect, it } from 'vitest';
import {
  commandKey,
  emptyState,
  logStart,
  migrateState,
  newClientState,
  replay,
  SeededRandom,
  ManualClock,
  STATE_SCHEMA_VERSION,
  StateError,
  TableClient,
  type CampaignState,
  type Command,
  type Effect,
  type Fact,
  type Json,
  type View,
} from '../src/index.ts';
import { dmKey, HERO, withHero } from './session.ts';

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
    expect(now.characters['chr_a']).toMatchObject({ name: 'chr_a', hp: { damage: 3 }, spells: {}, effects: {}, overrides: {}, inventory: { itm_1: { equipped: false, quantity: 1 } } });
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

  it('does not modify the state it converts', () => {
    const { state } = replay(logStart('cmp_1'), [fact(1, 1, [born('chr_a')])]);
    const copy = structuredClone(state);
    migrateState(state, 1);
    expect(state).toEqual(copy);
  });
});

describe('what an update leaves behind', () => {
  it('a command recorded in an older format is not undone', () => {
    const s = withHero();
    const damage = s.dm('applyDamage', { character: HERO, amount: 2 });
    s.facts.splice(-1, 1, { ...damage, sv: 1 });
    expect(s.dm('undo', { command: commandKey(damage.command as Command) })).toMatchObject({ status: 'rejected', reasons: [{ code: 'olderFormat' }] });
  });

  it('a client leaves out a view saved in another format, and keeps its outbox', () => {
    const view = { kind: 'dm', at: { epoch: 'E1', seq: 1 }, state: {} as CampaignState } as unknown as View;
    const options = { key: dmKey, random: new SeededRandom(1), clock: new ManualClock() };
    const saved = { ...newClientState('cmp_1', 'table'), view, outbox: [] };
    expect(new TableClient(saved, options).view).toBeNull();
    expect(new TableClient({ ...saved, viewFormat: STATE_SCHEMA_VERSION }, options).view).toBe(view);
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
    expect({ format: STATE_SCHEMA_VERSION, campaign: Object.keys(s.state).toSorted(), character: shapeOf(s.state.characters[HERO]) }).toMatchSnapshot();
  });
});
