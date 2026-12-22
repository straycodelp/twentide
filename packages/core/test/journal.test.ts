// The DM's journal: private entries, one of which the players read only while it is revealed.
import { describe, expect, it } from 'vitest';
import { commandKey, historyEntry, notesOf, outsideView, STATE_SCHEMA_VERSION, type Command, type Fact, type PlayerView } from '../src/index.ts';
import { convertView } from '../src/views/convert.ts';
import { alice, ALICE, aliceView, handlers, withHero, type Session } from './session.ts';

const FIRST = 'note_first001';
const SECOND = 'note_second01';
const first = { id: FIRST, title: 'The mill', date: '2026-12-10', text: 'SECRET: the miller is the cultist.' };
const second = { id: SECOND, title: 'The chapel', date: '2026-12-17', text: 'They found the crypt.' };

const undo = (s: Session, fact: Fact): Fact => s.dm('undo', { command: commandKey(fact.command as Command) });

function written(): Session {
  const s = withHero();
  expect(s.dm('writeNote', first).status).toBe('accepted');
  expect(s.dm('writeNote', second).status).toBe('accepted');
  return s;
}

describe("the DM's journal", () => {
  it('keeps the entries by day, the latest first, and changes them', () => {
    const s = written();
    expect(notesOf(s.state).map((n) => n.title)).toEqual(['The chapel', 'The mill']);
    const changed = s.dm('writeNote', { ...first, text: 'Burnt.' });
    expect(changed.effects.map((e) => e.path)).toEqual([['world', FIRST, 'text']]);
    expect(notesOf(s.state)[1]).toEqual({ id: FIRST, title: 'The mill', date: '2026-12-10', text: 'Burnt.' });
    undo(s, changed);
    expect(notesOf(s.state)[1]?.text).toBe(first.text);
  });

  it('refuses a day that does not exist, an entry with no title and one that is not there', () => {
    const s = withHero();
    for (const wrong of [{ date: '2026-02-30' }, { date: '2026-13-01' }, { date: '10/12/2026' }, { title: '' }, { id: 'enc_first001' }, { text: 'x'.repeat(20_001) }]) {
      expect(s.dm('writeNote', { ...first, ...wrong }).reasons).toEqual([{ code: 'invalidArgs' }]);
    }
    for (const type of ['revealNote', 'hideNote', 'removeNote']) expect(s.dm(type, { id: FIRST }).reasons).toEqual([{ code: 'noNote' }]);
  });

  it('shows the players an entry only while it is revealed, as it is now', () => {
    const s = written();
    expect(aliceView(s).journal).toEqual({});
    expect(JSON.stringify(aliceView(s))).not.toContain('SECRET');
    s.dm('revealNote', { id: SECOND });
    const { id: _id, ...read } = second;
    expect(aliceView(s).journal).toEqual({ [SECOND]: read });
    s.dm('writeNote', { ...second, text: 'They fled.' });
    expect(aliceView(s).journal[SECOND]?.text).toBe('They fled.');
    s.dm('hideNote', { id: SECOND });
    expect(aliceView(s).journal).toEqual({});
  });

  it('is not revealed again by undoing a change made while it was', () => {
    const s = written();
    s.dm('revealNote', { id: FIRST });
    const changed = s.dm('writeNote', { ...first, text: 'SECRET, more of it.' });
    s.dm('hideNote', { id: FIRST });
    expect(undo(s, changed).status).toBe('accepted');
    expect(aliceView(s).journal).toEqual({});
  });

  it('comes back as it was when its removal is undone', () => {
    const s = written();
    const before = s.state.world;
    const removed = s.dm('removeNote', { id: FIRST });
    expect(notesOf(s.state)).toHaveLength(1);
    undo(s, removed);
    expect(s.state.world).toEqual(before);
  });

  it("is the DM's: a player cannot write or reveal, and reads nothing of it in the history", () => {
    const s = written();
    expect(s.send(alice, 'writeNote', { ...first, text: 'mine' }).reasons).toEqual([{ code: 'permission' }]);
    expect(s.send(alice, 'revealNote', { id: FIRST }).reasons).toEqual([{ code: 'permission' }]);
    s.dm('revealNote', { id: FIRST });
    const viewer = { person: ALICE, isDm: false, session: 'open' } as const;
    const seen = s.facts.filter((f) => f.command?.type.endsWith('Note') && f.status === 'accepted').map((f) => historyEntry(s.state, f, viewer, { categoryOf: (type) => handlers[type]?.category }));
    expect(seen).toEqual([null, null, null]);
  });

  it('stays readable on a phone after the session, and a view saved before the journal has an empty one', () => {
    const s = written();
    s.dm('revealNote', { id: SECOND });
    expect(Object.keys(outsideView(aliceView(s)).journal)).toEqual([SECOND]);
    const { journal: _journal, ...old } = aliceView(s);
    for (const from of [STATE_SCHEMA_VERSION, STATE_SCHEMA_VERSION - 1]) expect((convertView(old as PlayerView, from) as PlayerView).journal).toEqual({});
  });
});
