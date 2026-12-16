// What the history offers to undo, over facts of the real pipeline.
import { describe, expect, it } from 'vitest';
import { commandKey, history, type Command, type Fact, type HistoryEntry, type Viewer } from '../src/index.ts';
import { alice, bob, handlers, HERO, withHero, type Session } from './session.ts';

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
    expect(entryOf(s, asked)).toMatchObject({ undoable: false });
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
