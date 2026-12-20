// Commands, facts, effects and the hash chain.
import { describe, expect, it } from 'vitest';
import {
  applyEffects,
  canonicalBytes,
  commandKey,
  EffectError,
  hashFact,
  invertEffects,
  LogError,
  sign,
  signCommand,
  signFact,
  signingKeyFromSeed,
  toBase64Url,
  verifyCommand,
  verifyEpoch,
  type Effect,
  type Fact,
  type UnsignedCommand,
  type UnsignedFact,
} from '../src/index.ts';
import { nonceOf } from './nonce.ts';

const keyFrom = (n: number) => signingKeyFromSeed(new Uint8Array(32).fill(n));
const device = keyFrom(1);
const tableKey = keyFrom(2);
const other = keyFrom(3);
const dev = toBase64Url(device.publicKey);
const tablePub = toBase64Url(tableKey.publicKey);
const GENESIS_HASH = toBase64Url(new Uint8Array(32).fill(9));

const unsignedCommand = (n: number, args: Record<string, unknown> = { target: 'c1', amount: 5 }): UnsignedCommand => ({
  v: 1,
  id: { dev, nonce: nonceOf(n) },
  campaign: 'camp-1',
  type: 'applyDamage',
  args,
  base: { epoch: 'E1', seq: 3 },
  at: '2026-12-15T20:00:00Z',
});

describe('commands', () => {
  it('signed by the device key, verified against id.dev', () => {
    const command = signCommand(unsignedCommand(1), device.secretKey);
    expect(verifyCommand(command)).toBe(true);
    expect(commandKey(command)).toBe(`${dev}/${nonceOf(1)}`);
  });

  it('any change after signing breaks the signature', () => {
    const command = signCommand(unsignedCommand(1), device.secretKey);
    expect(verifyCommand({ ...command, args: { target: 'c1', amount: 50 } })).toBe(false);
    expect(verifyCommand({ ...command, id: { dev, nonce: nonceOf(2) } })).toBe(false);
    expect(verifyCommand({ ...command, campaign: 'camp-2' })).toBe(false);
  });

  it('a signature by another key than id.dev is refused', () => {
    const command = unsignedCommand(1);
    const forged = { ...command, sig: toBase64Url(sign(canonicalBytes(command), other.secretKey)) };
    expect(verifyCommand(forged)).toBe(false);
  });

  it('refuses to sign with a key that is not id.dev', () => {
    expect(() => signCommand(unsignedCommand(1), other.secretKey)).toThrow(LogError);
  });

  it('numbers must be safe integers: decimals and huge values are refused', () => {
    expect(() => signCommand(unsignedCommand(1, { amount: 1.5 }), device.secretKey)).toThrow(LogError);
    expect(() => signCommand(unsignedCommand(1, { amount: 2 ** 60 }), device.secretKey)).toThrow(LogError);
    expect(() => signCommand(unsignedCommand(1, { amount: -5 }), device.secretKey)).not.toThrow(); // negative args are fine
  });

  it('a malformed command does not verify, and verification never throws', () => {
    const command = signCommand(unsignedCommand(1), device.secretKey);
    expect(verifyCommand({ ...command, sig: 'not base64url!' })).toBe(false);
    expect(verifyCommand({ ...command, id: { dev: 'short', nonce: nonceOf(1) } })).toBe(false);
    expect(verifyCommand({ ...command, id: { dev, nonce: 'AAAAAAAAAAAAAAAAAAAAAB' } })).toBe(false);
    expect(verifyCommand({ ...command, args: { x: 0.5 } })).toBe(false);
  });
});

// ---------- facts and the chain ----------

const epochStart = (epoch: string): UnsignedFact => ({
  epoch,
  seq: 1,
  prev: GENESIS_HASH,
  sv: 1,
  time: 1_700_000_000_000,
  kind: 'system',
  system: { type: 'epochStart', table: tablePub, parent: null },
  status: 'accepted',
  effects: [],
});

function buildEpoch(epoch: string, count: number): Fact[] {
  const facts: Fact[] = [signFact(epochStart(epoch), tableKey.secretKey)];
  for (let n = 1; n < count; n++) {
    const last = facts[facts.length - 1] as Fact;
    facts.push(
      signFact(
        {
          epoch,
          seq: n + 1,
          prev: hashFact(last),
          sv: 1,
          time: 1_700_000_000_000 + n,
          kind: 'command',
          command: signCommand(unsignedCommand(n), device.secretKey),
          status: 'accepted',
          effects: [{ op: 'add', path: ['characters', 'c1', 'damage'], by: 5 }],
        },
        tableKey.secretKey,
      ),
    );
  }
  return facts;
}

const failure = (list: Fact[], prev = GENESIS_HASH) => {
  const result = verifyEpoch(list, { prev });
  return result.ok ? null : result;
};

describe('facts and the hash chain', () => {
  const facts = buildEpoch('E1', 6);

  it('a complete epoch verifies', () => {
    expect(verifyEpoch(facts, { prev: GENESIS_HASH })).toEqual({ ok: true, tableKey: tablePub, last: hashFact(facts[5] as Fact) });
  });

  it('the hash ignores sig and does not depend on key order', () => {
    const fact = facts[2] as Fact;
    const reordered = Object.fromEntries(Object.entries(fact).toReversed()) as unknown as Fact;
    expect(hashFact(reordered)).toBe(hashFact(fact));
    expect(hashFact({ ...fact, sig: 'x' })).toBe(hashFact(fact));
  });

  it('a missing fact is detected', () => {
    expect(failure([...facts.slice(0, 2), ...facts.slice(3)])).toMatchObject({ at: 2, reason: 'seq' });
  });

  it('a reordered fact is detected', () => {
    const swapped = [facts[0], facts[2], facts[1], ...facts.slice(3)] as Fact[];
    expect(failure(swapped)).toMatchObject({ at: 1 });
  });

  it('an edited fact is detected, even when re-signed by someone else', () => {
    const edited = facts.map((f, i) => (i === 3 ? { ...f, effects: [] } : f));
    expect(failure(edited)).toMatchObject({ at: 3, reason: 'sig' });
    const resigned = facts.map((f, i) => (i === 3 ? signFact({ ...f, effects: [] }, other.secretKey) : f));
    expect(failure(resigned)).toMatchObject({ at: 3, reason: 'sig' });
  });

  it('an edited fact re-signed by the table itself breaks the link to the next one', () => {
    const edited = facts.map((f, i) => (i === 3 ? signFact({ ...f, effects: [] }, tableKey.secretKey) : f));
    expect(failure(edited)).toMatchObject({ at: 4, reason: 'prev' });
  });

  it('a chain that does not start where the verifier expects is refused', () => {
    expect(failure(facts, toBase64Url(new Uint8Array(32)))).toMatchObject({ at: 0, reason: 'prev' });
  });

  it('the first fact must be epochStart, and every fact must be of the same epoch', () => {
    expect(failure(facts.slice(1))).toMatchObject({ at: 0 });
    const mixed = facts.map((f, i) => (i === 2 ? { ...f, epoch: 'E2' } : f));
    expect(failure(mixed)).toMatchObject({ at: 2 });
  });

  it('an empty epoch is refused', () => {
    expect(failure([])).toMatchObject({ at: 0, reason: 'empty' });
  });

  it('a fact whose command has a broken signature is refused', () => {
    const fact = facts[1] as Fact;
    const badCommand = { ...fact, command: { ...(fact.command as NonNullable<Fact['command']>), at: 'changed' } };
    const list = facts.map((f, i) => (i === 1 ? signFact(badCommand, tableKey.secretKey) : f));
    expect(failure(list)).toMatchObject({ at: 1, reason: 'command' });
  });

  it('a fact must be consistent: kind and content agree, effects only when accepted', () => {
    const start = epochStart('E1');
    const command = (facts[1] as Fact).command as NonNullable<Fact['command']>;
    expect(() => signFact({ ...start, kind: 'command' }, tableKey.secretKey)).toThrow(LogError);
    expect(() => signFact({ ...start, command }, tableKey.secretKey)).toThrow(LogError);
    expect(() => signFact({ ...start, status: 'rejected', effects: [{ op: 'add', path: ['x'], by: 1 }] }, tableKey.secretKey)).toThrow(LogError);
    expect(() => signFact({ ...start, status: 'maybe' as 'accepted' }, tableKey.secretKey)).toThrow(LogError);
  });

  it('facts hold only safe integers too', () => {
    expect(() => signFact({ ...epochStart('E1'), time: 1.5 }, tableKey.secretKey)).toThrow(LogError);
  });
});

// ---------- effects ----------

describe('effects: applying never clamps and never mutates', () => {
  const state = {
    characters: {
      c1: { name: 'Lia', damage: 3, conditions: { 'srd52:condition/poisoned': true } },
    },
  };

  it('add, set, put and drop', () => {
    const effects: Effect[] = [
      { op: 'add', path: ['characters', 'c1', 'damage'], by: 100 }, // beyond any maximum: no clamp
      { op: 'set', path: ['characters', 'c1', 'name'], value: 'Lia the Bold', prev: 'Lia' },
      { op: 'put', path: ['characters', 'c1', 'conditions', 'srd52:condition/prone'], value: true, prev: null },
      { op: 'drop', path: ['characters', 'c1', 'conditions', 'srd52:condition/poisoned'], prev: true },
    ];
    const next = applyEffects(state, effects);
    expect(next).toEqual({
      characters: { c1: { name: 'Lia the Bold', damage: 103, conditions: { 'srd52:condition/prone': true } } },
    });
    expect(state.characters.c1.damage).toBe(3); // the input is untouched
    expect(Object.isFrozen(next)).toBe(false);
  });

  it('add to a counter that does not exist yet starts from zero', () => {
    expect(applyEffects(state, [{ op: 'add', path: ['characters', 'c1', 'spent'], by: 2 }])).toMatchObject({
      characters: { c1: { spent: 2 } },
    });
  });

  it('a prev that does not match the state is a divergence, not something to ignore', () => {
    const bad: Effect[][] = [
      [{ op: 'set', path: ['characters', 'c1', 'name'], value: 'X', prev: 'Not Lia' }],
      [{ op: 'put', path: ['characters', 'c1', 'conditions', 'srd52:condition/poisoned'], value: true, prev: null }],
      [{ op: 'drop', path: ['characters', 'c1', 'conditions', 'srd52:condition/prone'], prev: true }],
      [{ op: 'add', path: ['characters', 'c1', 'name'], by: 1 }],
      [{ op: 'set', path: ['characters', 'nobody', 'name'], value: 'X', prev: 'Y' }],
    ];
    for (const effects of bad) expect(() => applyEffects(state, effects), JSON.stringify(effects)).toThrow(EffectError);
  });

  it('a counter that would leave the safe integers is refused', () => {
    expect(() => applyEffects({ n: Number.MAX_SAFE_INTEGER }, [{ op: 'add', path: ['n'], by: 1 }])).toThrow(EffectError);
  });

  it('paths are arrays: ids with / and : are single segments', () => {
    const next = applyEffects({}, [{ op: 'put', path: ['srd52:spell/fireball'], value: 1, prev: null }]);
    expect(next).toEqual({ 'srd52:spell/fireball': 1 });
  });

  it('reaches a member of an object in an array, and never an element itself', () => {
    const state = { list: [{ n: 1, name: 'a' }, { n: 2 }] };
    expect(applyEffects(state, [{ op: 'add', path: ['list', '1', 'n'], by: 3 }, { op: 'set', path: ['list', '0', 'name'], value: 'b', prev: 'a' }])).toEqual({ list: [{ n: 1, name: 'b' }, { n: 5 }] });
    expect(state.list[1]).toEqual({ n: 2 });
    for (const path of [['list', '0'], ['list', '2', 'n'], ['list', '01', 'n'], ['list', '-1', 'n'], ['list', 'length', 'n']]) {
      expect(() => applyEffects(state, [{ op: 'add', path, by: 1 }])).toThrow(EffectError);
    }
    expect(() => applyEffects({ list: [1] }, [{ op: 'add', path: ['list', '0', 'n'], by: 1 }])).toThrow(EffectError);
  });

  it('refuses empty paths and keys that could reach the prototype', () => {
    expect(() => applyEffects({ list: [1] }, [{ op: 'add', path: ['list', '0'], by: 1 }])).toThrow(EffectError);
    expect(() => applyEffects({}, [{ op: 'put', path: [], value: 1, prev: null }])).toThrow(EffectError);
    expect(() => applyEffects({}, [{ op: 'put', path: ['__proto__'], value: 1, prev: null }])).toThrow(EffectError);
  });

  it('undo: the inverse effects restore the state exactly', () => {
    const effects: Effect[] = [
      { op: 'add', path: ['characters', 'c1', 'damage'], by: 7 },
      { op: 'set', path: ['characters', 'c1', 'name'], value: 'Lia the Bold', prev: 'Lia' },
      { op: 'put', path: ['characters', 'c1', 'conditions', 'srd52:condition/prone'], value: true, prev: null },
      { op: 'drop', path: ['characters', 'c1', 'conditions', 'srd52:condition/poisoned'], prev: true },
    ];
    const after = applyEffects(state, effects);
    expect(applyEffects(after, invertEffects(effects))).toEqual(state);
  });
});
