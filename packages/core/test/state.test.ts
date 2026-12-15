// Campaign state and replay.
import { describe, expect, it } from 'vitest';
import {
  addCounter,
  applyFact,
  emptyState,
  isRecorded,
  MAX_DEDUP_RANGES,
  replay,
  SNAPSHOT_EVERY,
  snapshotDue,
  StateError,
  stateHash,
  STATE_SCHEMA_VERSION,
  takeSnapshot,
  type CampaignState,
  type Command,
  type DedupMark,
  type Effect,
  type Fact,
  type Snapshot,
} from '../src/index.ts';

const DEV = 'device-a';
const command = (n: number, dev = DEV): Command => ({
  v: 1,
  id: { dev, n },
  campaign: 'cmp_1',
  type: 'test',
  args: {},
  base: { epoch: 'E1', seq: 1 },
  at: '2026-12-16T20:00:00Z',
  sig: 'sig',
});

interface FactInput {
  readonly seq: number;
  readonly epoch?: string;
  readonly n?: number;
  readonly status?: Fact['status'];
  readonly effects?: readonly Effect[];
  readonly reasons?: Fact['reasons'];
  readonly exceptions?: Fact['exceptions'];
  readonly resolves?: string;
}

/** A fact with a command when `n` is given, otherwise a system fact. */
function fact(input: FactInput): Fact {
  const { seq, epoch = 'E1', n, status = 'accepted', effects = [], reasons, exceptions, resolves } = input;
  return {
    epoch,
    seq,
    prev: 'prev',
    sv: STATE_SCHEMA_VERSION,
    time: seq,
    ...(n === undefined
      ? { kind: 'system' as const, system: { type: seq === 1 ? ('epochStart' as const) : ('clamp' as const) } }
      : { kind: 'command' as const, command: command(n) }),
    status,
    effects,
    ...(reasons ? { reasons } : {}),
    ...(exceptions ? { exceptions } : {}),
    ...(resolves ? { resolves } : {}),
    sig: 'sig',
  };
}

const START = fact({ seq: 1 });
const counter = (by: number): Effect => ({ op: 'add', path: ['world', 'count'], by });

describe('empty state', () => {
  it('has the documented defaults', () => {
    const state = emptyState('cmp_1');
    expect(state.campaign.id).toBe('cmp_1');
    expect(state.campaign.settings).toEqual({ visibility: { during: 'summary', outside: 'none' }, conflictWinner: 'player' });
    expect(state.combat).toBeNull();
    expect(state.characters).toEqual({});
    expect(state.pending).toEqual({});
    expect(state.dedup).toEqual({});
  });
});

describe('dedup ranges', () => {
  it('records counters as sorted disjoint ranges and merges neighbours', () => {
    let mark: DedupMark = [];
    for (const n of [5, 1, 2, 9, 3]) mark = addCounter(mark, n);
    expect(mark).toEqual([[1, 3], [5, 5], [9, 9]]);
    expect(addCounter(mark, 4)).toEqual([[1, 5], [9, 9]]);
    expect(isRecorded(mark, 2)).toBe(true);
    expect(isRecorded(mark, 4)).toBe(false);
  });

  it('adding a recorded counter changes nothing and never mutates the input', () => {
    const mark: DedupMark = Object.freeze([Object.freeze([1, 3] as const)]);
    expect(addCounter(mark, 2)).toBe(mark);
    expect(addCounter(mark, 7)).toEqual([[1, 3], [7, 7]]);
    expect(mark).toEqual([[1, 3]]);
  });

  it(`folds the oldest holes beyond ${MAX_DEDUP_RANGES} ranges`, () => {
    let mark: DedupMark = [];
    for (let i = 0; i <= MAX_DEDUP_RANGES; i++) mark = addCounter(mark, i * 2);
    expect(mark).toHaveLength(MAX_DEDUP_RANGES);
    expect(mark[0]).toEqual([0, 2]);
    expect(isRecorded(mark, 1)).toBe(true);
    expect(isRecorded(mark, 3)).toBe(false);
  });
});

describe('applying a fact', () => {
  it('applies the effects of an accepted fact and records its counter', () => {
    const state = applyFact(emptyState('cmp_1'), fact({ seq: 2, n: 7, effects: [counter(3)] }));
    expect(state.world).toEqual({ count: 3 });
    expect(state.dedup[DEV]).toEqual([[7, 7]]);
  });

  it('applies the effects of a system fact', () => {
    const state = applyFact(emptyState('cmp_1'), fact({ seq: 2, effects: [counter(2)] }));
    expect(state.world).toEqual({ count: 2 });
    expect(state.dedup).toEqual({});
  });

  it('a rejected fact only records its counter', () => {
    const before = emptyState('cmp_1');
    const after = applyFact(before, fact({ seq: 2, n: 1, status: 'rejected' }));
    expect(after).toEqual({ ...before, dedup: { [DEV]: [[1, 1]] } });
  });

  it('a pending fact enters state.pending with every reason and its place in the log', () => {
    const state = applyFact(
      emptyState('cmp_1'),
      fact({ seq: 2, n: 1, status: 'pending', reasons: [{ code: 'permission' }, { code: 'rules' }], exceptions: ['slots'] }),
    );
    expect(state.pending[`${DEV}/1`]).toEqual({
      command: command(1),
      why: ['permission', 'rules'],
      exceptions: ['slots'],
      at: { epoch: 'E1', seq: 2 },
    });
  });

  it('a fact that resolves a command takes it out of pending, whatever its status', () => {
    const waiting = applyFact(emptyState('cmp_1'), fact({ seq: 2, n: 1, status: 'pending', reasons: [{ code: 'permission' }] }));
    for (const status of ['accepted', 'rejected'] as const) {
      const state = applyFact(waiting, fact({ seq: 3, n: 2, status, resolves: `${DEV}/1` }));
      expect(state.pending).toEqual({});
    }
  });

  it('a resubmission that is still pending replaces the earlier entry', () => {
    const waiting = applyFact(emptyState('cmp_1'), fact({ seq: 2, n: 1, status: 'pending', reasons: [{ code: 'version' }] }));
    const again = applyFact(
      waiting,
      fact({ seq: 3, n: 1, status: 'pending', reasons: [{ code: 'permission' }], resolves: `${DEV}/1` }),
    );
    expect(again.pending[`${DEV}/1`]?.why).toEqual(['permission']);
    expect(again.pending[`${DEV}/1`]?.at.seq).toBe(3);
  });

  it('does not modify the state it is given', () => {
    const before = emptyState('cmp_1');
    const copy = structuredClone(before);
    applyFact(before, fact({ seq: 2, n: 1, effects: [counter(1)] }));
    expect(before).toEqual(copy);
  });

  it.each([
    ['a newer schema version', { ...fact({ seq: 2 }), sv: STATE_SCHEMA_VERSION + 1 }, 'schema'],
    ['a pending fact without a command', { ...fact({ seq: 2 }), status: 'pending' as const }, 'malformed'],
    ['a pending fact with no reason it can record', fact({ seq: 2, n: 1, status: 'pending' }), 'malformed'],
    ['effects on a rejected fact', fact({ seq: 2, n: 1, status: 'rejected', effects: [counter(1)] }), 'malformed'],
    ['a command fact without its command', { ...fact({ seq: 2 }), kind: 'command' as const }, 'malformed'],
    ['an effect that writes dedup', fact({ seq: 2, effects: [{ op: 'put', path: ['dedup', DEV], value: [], prev: null }] }), 'malformed'],
    ['an effect that writes pending', fact({ seq: 2, effects: [{ op: 'put', path: ['pending', 'x'], value: {}, prev: null }] }), 'malformed'],
  ])('refuses %s', (_name, bad, code) => {
    expect(() => applyFact(emptyState('cmp_1'), bad)).toThrow(expect.objectContaining({ name: 'StateError', code }));
  });
});

describe('replay', () => {
  it('returns the state and the last point applied', () => {
    const result = replay({ state: emptyState('cmp_1'), at: null }, [START, fact({ seq: 2, effects: [counter(4)] })]);
    expect(result.state.world).toEqual({ count: 4 });
    expect(result.at).toEqual({ epoch: 'E1', seq: 2 });
  });

  it('follows a new epoch that starts at seq 1', () => {
    const result = replay({ state: emptyState('cmp_1'), at: null }, [START, fact({ seq: 2 }), fact({ seq: 1, epoch: 'E2' })]);
    expect(result.at).toEqual({ epoch: 'E2', seq: 1 });
  });

  it.each([
    ['a gap', [START, fact({ seq: 3 })]],
    ['a repeat', [START, START]],
    ['a new epoch that does not start at 1', [START, fact({ seq: 2, epoch: 'E2' })]],
    ['a first fact that is not the start of an epoch', [fact({ seq: 2 })]],
  ])('refuses %s', (_name, facts) => {
    expect(() => replay({ state: emptyState('cmp_1'), at: null }, facts)).toThrow(StateError);
  });
});

describe('snapshots', () => {
  it('are due at epochStart, at epochEnd and every 500 facts', () => {
    expect(snapshotDue(START, 0)).toBe(true);
    expect(snapshotDue({ ...fact({ seq: 9 }), system: { type: 'epochEnd' } }, 3)).toBe(true);
    expect(snapshotDue(fact({ seq: 9 }), SNAPSHOT_EVERY - 1)).toBe(false);
    expect(snapshotDue(fact({ seq: 9 }), SNAPSHOT_EVERY)).toBe(true);
  });

  it('carry the state, its hash and the code version', () => {
    const state = emptyState('cmp_1');
    const snapshot = takeSnapshot({ epoch: 'E1', seq: 1 }, state, '0.1.0');
    expect(snapshot).toEqual({ at: { epoch: 'E1', seq: 1 }, state, hash: stateHash(state), code: '0.1.0' });
  });

  it('the hash does not depend on the order in which keys were added', () => {
    const a = applyFact(applyFact(emptyState('cmp_1'), fact({ seq: 2, n: 1 })), fact({ seq: 3, effects: [counter(1)] }));
    const b = { ...emptyState('cmp_1'), world: { count: 1 }, dedup: { [DEV]: [[1, 1]] as DedupMark } };
    expect(stateHash(a)).toBe(stateHash(b));
    expect(stateHash(a)).not.toBe(stateHash(emptyState('cmp_1')));
  });
});

/** mulberry32: a small seeded generator, so a failing log can be replayed from its seed. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A valid log of `length` facts over `epochs` epochs, with the state snapshotted as the table would. */
function randomLog(seed: number, length: number): { facts: Fact[]; snapshots: Snapshot[] } {
  const next = random(seed);
  const int = (n: number) => Math.floor(next() * n);
  const counters = new Map<string, number>();
  const facts: Fact[] = [];
  const snapshots: Snapshot[] = [];
  let state: CampaignState = emptyState('cmp_1');
  let epoch = 1;
  let seq = 0;
  let since = 0;

  const effect = (): Effect => {
    const world = state.world;
    const key = `k${int(8)}`;
    const current = world[key];
    const choice = int(4);
    if (choice === 0) return { op: 'add', path: ['world', `n${int(4)}`], by: int(21) - 10 };
    if (current === undefined) return { op: 'put', path: ['world', key], value: { v: int(100) }, prev: null };
    if (choice === 1) return { op: 'drop', path: ['world', key], prev: current };
    if (choice === 2) return { op: 'set', path: ['world', key], value: { v: int(100) }, prev: current };
    return { op: 'put', path: ['world', key], value: { v: int(100) }, prev: current };
  };

  for (let i = 0; i < length; i++) {
    seq = seq === 0 || int(200) === 0 ? 1 : seq + 1;
    if (seq === 1 && i > 0) epoch++;
    const dev = `device-${int(3)}`;
    const kind = seq === 1 || int(10) === 0 ? 'system' : 'command';
    const pendingKeys = Object.keys(state.pending);
    const roll = int(20);
    const status: Fact['status'] = kind === 'system' || roll > 2 ? 'accepted' : roll === 0 ? 'rejected' : 'pending';
    const resolves = kind === 'command' && status !== 'pending' && pendingKeys.length > 0 && int(3) === 0 ? pendingKeys[int(pendingKeys.length)] : undefined;
    const n = (counters.get(dev) ?? 0) + 1 + (int(10) === 0 ? int(5) : 0);
    if (kind === 'command') counters.set(dev, n);
    const made: Fact = {
      epoch: `E${epoch}`,
      seq,
      prev: 'prev',
      sv: STATE_SCHEMA_VERSION,
      time: i,
      ...(kind === 'system'
        ? { kind, system: { type: seq === 1 ? ('epochStart' as const) : ('clamp' as const) } }
        : { kind, command: command(n, dev) }),
      status,
      effects: status === 'accepted' ? [effect()] : [],
      ...(status === 'pending' ? { reasons: [{ code: 'permission' }] } : {}),
      ...(resolves ? { resolves } : {}),
      sig: 'sig',
    };
    facts.push(made);
    state = applyFact(state, made);
    since++;
    if (snapshotDue(made, since)) {
      snapshots.push(takeSnapshot({ epoch: made.epoch, seq: made.seq }, state, 'test'));
      since = 0;
    }
  }
  return { facts, snapshots };
}

describe('determinism', () => {
  const { facts, snapshots } = randomLog(1234, 1000);
  const start = { state: emptyState('cmp_1'), at: null };

  it('the random log exercises what it should', () => {
    expect(facts).toHaveLength(1000);
    expect(new Set(facts.map((f) => f.status))).toEqual(new Set(['accepted', 'rejected', 'pending']));
    expect(facts.some((f) => f.resolves !== undefined)).toBe(true);
    expect(snapshots.length).toBeGreaterThan(2);
  });

  it('a thousand facts replay identically twice', () => {
    expect(stateHash(replay(start, facts).state)).toBe(stateHash(replay(start, facts).state));
  });

  it('replaying the log gives the state hash of every snapshot', () => {
    let from: { state: CampaignState; at: Snapshot['at'] | null } = start;
    let done = 0;
    for (const snapshot of snapshots) {
      const end = facts.findIndex((f) => f.epoch === snapshot.at.epoch && f.seq === snapshot.at.seq) + 1;
      from = replay(from, facts.slice(done, end));
      done = end;
      expect(stateHash(from.state)).toBe(snapshot.hash);
    }
  });

  it('resuming from a stored snapshot reaches the same state as the whole log', () => {
    const snapshot = snapshots[1] as Snapshot;
    const end = facts.findIndex((f) => f.epoch === snapshot.at.epoch && f.seq === snapshot.at.seq) + 1;
    const stored = JSON.parse(JSON.stringify(snapshot)) as Snapshot;
    expect(stateHash(replay({ state: stored.state, at: stored.at }, facts.slice(end)).state)).toBe(stateHash(replay(start, facts).state));
  });
});
