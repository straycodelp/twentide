// The history a player receives: the saves of their characters, what visibility leaves of it, and its pages.
import { describe, expect, it } from 'vitest';
import {
  commandKey,
  HISTORY_PAGE,
  history,
  historyPage,
  inOrder,
  outsideView,
  recentHistory,
  resultFor,
  type Command,
  type Fact,
  type HistoryEntry,
  type PlayerView,
  type Viewer,
} from '../src/index.ts';
import { ALICE, alice, aliceView, BOB, bob, handlers, HERO, withHero, type Session } from './session.ts';

const options = { categoryOf: (type: string) => handlers[type]?.category };
const DM: Viewer = { person: '', isDm: true, session: 'open' };
const ALICES: Viewer = { person: ALICE, isDm: false, session: 'open' };
const BOBS: Viewer = { person: BOB, isDm: false, session: 'open' };
const last = (s: Session, viewer: Viewer): HistoryEntry | undefined => history(s.state, s.facts, viewer, options).at(-1);
const key = (fact: Fact): string => commandKey(fact.command as Command);

/** Alice's hero, concentrating on a spell. */
function concentrating(): Session {
  const s = withHero();
  const hero = s.state.characters[HERO];
  if (!hero) throw new Error('no hero');
  s.state = { ...s.state, characters: { ...s.state.characters, [HERO]: { ...hero, concentration: { spell: 'srd52:spell/hex', effects: [] } as unknown as NonNullable<typeof hero.concentration> } } };
  return s;
}

describe('the save that keeps concentration', () => {
  it('is said in the fact and reaches the player of the character and the DM, no one else', () => {
    const s = concentrating();
    const hit = s.dm('applyDamage', { character: HERO, amount: 3 });
    expect(hit.reasons).toEqual([{ code: 'concentration', params: { character: HERO, dc: 10 } }]);
    expect(last(s, ALICES)?.saves).toEqual([{ character: HERO, dc: 10 }]);
    expect(last(s, DM)?.saves).toEqual([{ character: HERO, dc: 10 }]);
    expect(last(s, BOBS)).toMatchObject({ type: 'applyDamage' });
    expect(last(s, BOBS)?.saves).toBeUndefined();
    expect(resultFor(hit, BOBS)?.reasons).toEqual([]);
  });

  it('also when the damage is one of several, and not once it was undone', () => {
    const s = concentrating();
    const hit = s.dm('damageTargets', { targets: [{ target: { character: HERO }, amount: 2 }] });
    expect(last(s, ALICES)).toMatchObject({ type: 'damageTargets', saves: [{ character: HERO, dc: 10 }] });
    s.dm('undo', { command: key(hit) });
    expect(history(s.state, s.facts, ALICES, options).find((e) => e.at.seq === hit.seq)?.saves).toBeUndefined();
  });

  it('is not asked of who falls, of healing, or of who does not concentrate', () => {
    const s = concentrating();
    expect(s.dm('damageTargets', { targets: [{ target: { character: HERO }, amount: 0 }] }).reasons).toBeUndefined();
    expect(s.dm('healTargets', { targets: [{ target: { character: HERO }, amount: 5 }] }).reasons).toBeUndefined();
    expect(s.dm('applyDamage', { character: HERO, amount: 1000 }).reasons).toBeUndefined();
    expect(withHero().dm('applyDamage', { character: HERO, amount: 1 }).reasons).toBeUndefined();
  });
});

describe('what a player keeps of the history', () => {
  it('a long text of their own is cut', () => {
    const s = withHero();
    s.send(alice, 'setText', { character: HERO, field: 'notes', value: 'x'.repeat(1000) });
    expect(String(last(s, ALICES)?.summary['value'])).toHaveLength(201);
    expect(String(last(s, DM)?.summary['value'])).toHaveLength(1000);
  });

  it('a stored view outside a session keeps their own entries only', () => {
    const s = withHero();
    s.dm('applyDamage', { character: HERO, amount: 1 });
    const { state } = s;
    const mine = { ...aliceView(s), history: recentHistory(state, s.facts, ALICES, options) } as PlayerView;
    const closed = { ...mine, campaign: { ...mine.campaign, settings: { ...mine.campaign.settings, visibility: { ...mine.campaign.settings.visibility, outside: 'none' as const } } } };
    expect(inOrder(outsideView(closed).history).map((e) => e.type)).toContain('applyDamage');
    const bobs = { ...closed, me: { ...closed.me, person: BOB, characters: [] }, history: recentHistory(state, s.facts, BOBS, options) };
    expect(inOrder(bobs.history).map((e) => e.type)).toContain('applyDamage');
    expect(inOrder(outsideView(bobs).history).map((e) => e.type)).not.toContain('applyDamage');
  });
});

describe('pages', () => {
  it('go back from the oldest entry known to the first, with none missing or twice', () => {
    const s = withHero();
    for (let i = 0; i < HISTORY_PAGE * 2; i++) s.send(i % 2 ? alice : bob, 'setInspiration', { character: HERO, value: 1 });
    for (let i = 0; i < HISTORY_PAGE * 2; i++) s.dm('applyDamage', { character: HERO, amount: 1 });
    const all = history(s.state, s.facts, ALICES, options);
    let known = inOrder(recentHistory(s.state, s.facts, ALICES, options));
    expect(known).toHaveLength(HISTORY_PAGE);
    for (let more = true; more; ) {
      const page = historyPage(s.state, s.facts, known[0]?.at ?? null, ALICES, options);
      known = [...page.entries, ...known];
      more = page.more;
    }
    expect(known).toEqual(all);
  });

  it('a point not in the log has none before it', () => {
    const s = withHero();
    expect(historyPage(s.state, s.facts, { epoch: 'ep_other', seq: 1 }, ALICES, options)).toEqual({ entries: [], more: false });
  });
});
