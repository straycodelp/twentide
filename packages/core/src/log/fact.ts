// Hashing, signing and verifying the chain of an epoch.
import { sha256 } from '../crypto/hash.ts';
import { isValidPublicKey, sign, verify } from '../crypto/ed25519.ts';
import { fromBase64Url, toBase64Url } from '../encoding/base64url.ts';
import { canonicalBytes } from '../encoding/json.ts';
import { DOMAINS, labelled } from '../crypto/domains.ts';
import { verifyCommand } from './command.ts';
import { LogError } from './errors.ts';
import { assertCounter, assertIntegerJson } from './integers.ts';
import type { Fact, Key, UnsignedFact } from './types.ts';

const hashBytes = (fact: UnsignedFact): Uint8Array => sha256(labelled(DOMAINS.factHash, canonicalBytes(fact)));

const STATUSES = new Set(['accepted', 'rejected', 'pending']);

function checkFact(fact: UnsignedFact): void {
  assertIntegerJson(fact, 'fact');
  assertCounter(fact.seq, 'seq');
  assertCounter(fact.sv, 'sv');
  if (!STATUSES.has(fact.status)) throw new LogError('format', `unknown status ${String(fact.status)}`);
  if (fact.kind === 'command' ? !fact.command || fact.system : !fact.system || fact.command || fact.kind !== 'system') {
    throw new LogError('format', 'a command fact has a command and no system content, and the reverse');
  }
  if (fact.status !== 'accepted' && fact.effects.length > 0) throw new LogError('format', 'only an accepted fact has effects');
}

/** SHA-256 of the labelled canonical fact without `sig`, base64url. */
export function hashFact(fact: Fact | UnsignedFact): string {
  const { sig: _sig, ...unsigned } = fact as Fact;
  return toBase64Url(hashBytes(unsigned));
}

/** The table signs the fact's hash, under its own label. */
export function signFact(fact: UnsignedFact | Fact, tableSecret: Uint8Array): Fact {
  const { sig: _sig, ...unsigned } = fact as Fact;
  checkFact(unsigned);
  return { ...unsigned, sig: toBase64Url(sign(labelled(DOMAINS.factSig, hashBytes(unsigned)), tableSecret)) };
}

export type ChainFailure = 'empty' | 'format' | 'first' | 'epoch' | 'seq' | 'prev' | 'sig' | 'command' | 'after-end';

export type EpochCheck =
  | { readonly ok: true; readonly tableKey: Key; readonly last: string }
  | { readonly ok: false; readonly at: number; readonly reason: ChainFailure };

function tableKeyOf(first: Fact): Key | null {
  if (first.kind !== 'system' || first.system?.type !== 'epochStart' || first.seq !== 1) return null;
  const table = first.system['table'];
  if (typeof table !== 'string') return null;
  try {
    return isValidPublicKey(fromBase64Url(table)) ? table : null;
  } catch {
    return null;
  }
}

function signedBy(fact: Fact, key: Uint8Array, hash: string): boolean {
  try {
    return verify(fromBase64Url(fact.sig), labelled(DOMAINS.factSig, fromBase64Url(hash)), key);
  } catch {
    return false;
  }
}

/**
 * Checks that `facts` are one whole epoch, in order, unaltered and linked to `prev` (the parent's hash, or the
 * Genesis hash for the first epoch). It checks the chain, the table's signatures and the commands' signatures;
 * the lease and the security-relevant handlers are checked by the caller.
 */
export function verifyEpoch(facts: readonly Fact[], expected: { readonly prev: string }): EpochCheck {
  const first = facts[0];
  if (!first) return { ok: false, at: 0, reason: 'empty' };
  const table = tableKeyOf(first);
  if (!table) return { ok: false, at: 0, reason: 'first' };
  const tableKey = fromBase64Url(table);
  let prev = expected.prev;
  for (let i = 0; i < facts.length; i++) {
    const fact = facts[i] as Fact;
    const fail = (reason: ChainFailure): EpochCheck => ({ ok: false, at: i, reason });
    let hash: string;
    try {
      const { sig: _sig, ...unsigned } = fact;
      checkFact(unsigned);
      hash = hashFact(fact);
    } catch {
      return fail('format');
    }
    if (fact.epoch !== first.epoch) return fail('epoch');
    if (fact.seq !== i + 1) return fail('seq');
    if (i > 0 && facts[i - 1]?.system?.type === 'epochEnd') return fail('after-end');
    if (fact.prev !== prev) return fail('prev');
    if (!signedBy(fact, tableKey, hash)) return fail('sig');
    if (fact.kind === 'command' && (!fact.command || !verifyCommand(fact.command))) return fail('command');
    prev = hash;
  }
  return { ok: true, tableKey: table, last: prev };
}
