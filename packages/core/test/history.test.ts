// What the history offers to undo, over facts of the real pipeline.
import { describe, expect, it } from 'vitest';
import { commandKey, history, resultFor, type Command, type Fact, type HistoryEntry, type Viewer } from '../src/index.ts';
import { ALICE, alice, aliceView, BOB, bob, create, handlers, HERO, pub, withHero, type Session } from './session.ts';

const DM: Viewer = { person: '', isDm: true, session: 'open' };
const entries = (s: Session, viewer: Viewer = DM): HistoryEntry[] =>
  history(s.state, s.facts, viewer, { categoryOf: (type) => handlers[type]?.category });
const key = (fact: Fact): string => commandKey(fact.command as Command);
const entryOf = (s: Session, fact: Fact): HistoryEntry | undefined => entries(s).find((e) => e.at.seq === fact.seq);

describe('what can be undone', () => {
  it('an applied command names itself; once undone it is not offered again', () => {
    const s = withHero();
    const hit = s.send(alice, 'applyDamage', { character: HERO, amount: 3 });
    expect(entryOf(s, hit)).toMatchObject({ undoable: true, command: key(hit) });
    const undo = s.dm('undo', { command: key(hit) });
    expect(entryOf(s, hit)).toMatchObject({ undoable: false });
    expect(entryOf(s, hit)?.command).toBeUndefined();
    expect(entryOf(s, undo)).toMatchObject({ undoable: false, summary: { of: 'applyDamage', character: HERO, amount: 3 } });
  });

  it('an approval undoes the request it approved', () => {
    const s = withHero();
    const asked = s.send(bob, 'applyDamage', { character: HERO, amount: 2 });
    const approval = s.dm('approve', { command: key(asked) });
    expect(entryOf(s, asked)).toMatchObject({ undoable: false, status: 'accepted' });
    expect(entryOf(s, approval)).toMatchObject({ undoable: true, command: key(asked), summary: { of: 'applyDamage', amount: 2 } });
    expect(s.dm('undo', { command: key(asked) }).status).toBe('accepted');
    expect(entryOf(s, approval)).toMatchObject({ undoable: false });
  });

  it("a player is never given the key of another's command", () => {
    const s = withHero();
    const hit = s.dm('applyDamage', { character: HERO, amount: 1 });
    const seen = entries(s, { person: s.state.characters[HERO]?.owner ?? '', isDm: false, session: 'open' });
    expect(seen.find((e) => e.at.seq === hit.seq)).toBeDefined();
    expect(seen.find((e) => e.at.seq === hit.seq)?.command).toBeUndefined();
  });
});

describe('a character no player plays', () => {
  const NPC = 'chr_npc00001';
  const npc = { id: NPC, name: 'Guard', species: 'srd52:species/human', abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, class: 'srd52:class/fighter' };

  it('is not in a player’s view, nor in their history, until the DM gives it to someone', () => {
    const s = withHero();
    s.dm('createCharacter', npc);
    const hit = s.dm('applyDamage', { character: NPC, amount: 2 });
    const player: Viewer = { person: ALICE, isDm: false, session: 'open' };
    expect(Object.keys(aliceView(s).characters)).toEqual([HERO]);
    expect(entries(s, player).find((e) => e.at.seq === hit.seq)).toBeUndefined();
    s.dm('assignCharacter', { character: NPC, person: BOB });
    expect(Object.keys(aliceView(s).characters).toSorted()).toEqual([NPC, HERO].toSorted());
  });
});

describe('a request in the history', () => {
  it('shows how it was decided, not that it waits', () => {
    const s = withHero();
    s.send(alice, 'applyDamage', { character: HERO, amount: 5 });
    const asked = s.send(bob, 'heal', { character: HERO, amount: 2 });
    expect(entryOf(s, asked)?.status).toBe('pending');
    s.dm('deny', { command: key(asked) });
    expect(entryOf(s, asked)?.status).toBe('rejected');
  });
});

describe('a rule the table does without', () => {
  const ALLY = 'chr_ally0001';
  it('is told to the DM on the line that broke it, and never to a player', () => {
    const s = withHero();
    s.dm('createCharacter', { id: ALLY, name: 'Sef', species: 'srd52:species/elf', background: 'srd52:background/acolyte', abilities: { str: 10, dex: 12, con: 14, int: 10, wis: 16, cha: 12 }, class: 'srd52:class/cleric' });
    for (const rule of ['effectDiffers', 'effectSource']) s.dm('setHouseRule', { rule, allow: true });
    const source = { kind: 'die', entry: 'srd52:spell/guidance', die: 12, sign: 1, on: ['check'], spent: false };
    const fact = s.send(alice, 'addEffect', { targets: { [HERO]: 'eff_guide001' }, effect: { source, cause: { character: HERO }, concentration: false, duration: null, lasts: 'removed' }, combat: null });
    expect(fact.status).toBe('accepted');
    expect(entryOf(s, fact)?.waived?.toSorted()).toEqual(['effectDiffers', 'effectSource']);
    const player: Viewer = { person: ALICE, isDm: false, session: 'open' };
    expect(entries(s, player).find((e) => e.at.seq === fact.seq)).not.toHaveProperty('waived');
    expect(resultFor(fact, player)?.reasons ?? []).toEqual([]);
  });
});

describe('what is never undone', () => {
  it('a revoked device and a removed member stay so, and the history does not offer it', () => {
    const s = withHero();
    const revoke = s.dm('revokeDevice', { device: pub(alice) });
    expect(s.dm('undo', { command: key(revoke) })).toMatchObject({ status: 'rejected', reasons: [{ code: 'final' }] });
    const removal = s.dm('removeMember', { person: BOB });
    expect(s.dm('undo', { command: key(removal) })).toMatchObject({ status: 'rejected', reasons: [{ code: 'final' }] });
    expect(Object.values(s.state.devices).every((d) => d.revoked)).toBe(true);
    expect(entryOf(s, revoke)?.undoable).toBe(false);
    expect(entryOf(s, s.facts[0] as Fact)?.undoable).toBe(false);
  });
});

describe('what a player reads of what befell their own character', () => {
  const player = (person: string): Viewer => ({ person, isDm: false, session: 'open' });
  const read = (s: Session, fact: Fact, person: string) => entries(s, player(person)).find((e) => e.at.seq === fact.seq)?.summary;

  it('has the amount, and nobody else has it', () => {
    const s = withHero();
    s.dm('createCharacter', { ...create(), id: 'chr_hero0002', name: 'Brom' });
    s.dm('assignCharacter', { character: 'chr_hero0002', person: BOB });
    const hit = s.dm('applyDamage', { character: HERO, amount: 3 });
    expect(read(s, hit, ALICE)).toMatchObject({ character: HERO, amount: 3 });
    expect(read(s, hit, BOB)?.['amount']).toBeUndefined();
  });

  it('has the spell put on it, and who cast it', () => {
    const s = withHero();
    s.dm('createCharacter', { ...create({ class: 'srd52:class/cleric' }), id: 'chr_hero0002', name: 'Brom' });
    s.dm('assignCharacter', { character: 'chr_hero0002', person: BOB });
    const cast = s.dm('castSpell', {
      character: 'chr_hero0002', class: 'srd52:class/cleric', spell: 'srd52:spell/bless', pay: { slot: 1 }, concentration: 'con_bless001', coins: null, combat: null,
      effect: { targets: { [HERO]: 'eff_bless001' }, duration: { rounds: 10, at: 'start' }, lasts: 'removed' },
    });
    expect(cast).toMatchObject({ status: 'accepted' });
    expect(read(s, cast, ALICE)).toMatchObject({ character: HERO, entry: 'srd52:spell/bless', caster: 'chr_hero0002' });
  });
});
