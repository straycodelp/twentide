// Trust objects: each signer is accepted with the right key and refused when forged.
import { describe, expect, it } from 'vitest';
import {
  addRotation,
  canActAsDm,
  checkLease,
  checkTable,
  currentAuthority,
  deriveAuthority,
  holds,
  makeGenesis,
  openTrust,
  revocableByDevice,
  signingKeyFromSeed,
  signObject,
  toBase64Url,
  TrustError,
  verifySigned,
  type Genesis,
  type GrantBody,
  type LeaseBody,
  type LogPoint,
  type Presented,
  type RevocationBody,
  type Rotation,
  type RotationBody,
  type SignedGrant,
  type SigningKeyPair,
  type Trust,
} from '../src/index.ts';

const CAMPAIGN = 'cmp_test';
const key = (n: number): SigningKeyPair => signingKeyFromSeed(new Uint8Array(32).fill(n));
const pub = (k: SigningKeyPair): string => toBase64Url(k.publicKey);

const root = key(1); // the DM's person root, regenerated from the recovery code
const tableA = key(2);
const dmDevice = key(3);
const player = key(4);
const thief = key(5);
const tableB = key(6);

const authority0 = deriveAuthority(root.secretKey, CAMPAIGN, 0);
const authority1 = deriveAuthority(root.secretKey, CAMPAIGN, 1);

const genesis: Genesis = makeGenesis({ campaign: CAMPAIGN, root, created: '2026-12-16T20:00:00Z' });

const grant = (by: SigningKeyPair, holder: SigningKeyPair, caps: GrantBody['caps'], id: string): SignedGrant =>
  signObject<GrantBody>({ kind: 'grant', id, campaign: CAMPAIGN, holder: pub(holder), caps, issued: '2026-12-16T20:00:00Z' }, by);

const lease = (by: SigningKeyPair, body: Partial<LeaseBody> = {}) =>
  signObject<LeaseBody>({ kind: 'lease', campaign: CAMPAIGN, epoch: 'ep_1', parent: null, table: pub(tableA), forced: false, ...body }, by);

const revocation = (by: SigningKeyPair, target: RevocationBody['target']) =>
  signObject<RevocationBody>({ kind: 'revocation', campaign: CAMPAIGN, target, cut: [], issued: '2026-12-16T21:00:00Z' }, by);

const tableGrant0 = grant(authority0, tableA, ['run-table', 'issue-lease'], 'g-table-a');
const dmGrant0 = grant(authority0, dmDevice, ['act-as-dm'], 'g-dm');
const presented0: Presented = { grants: [tableGrant0, dmGrant0], revocations: [] };

const BACKUP: LogPoint & { hash: string } = { epoch: 'ep_1', seq: 120, hash: 'h120' };
const tableGrant1 = grant(authority1, tableB, ['run-table', 'issue-lease'], 'g-table-b');
const rotation1: Rotation = signObject<RotationBody>(
  { kind: 'rotation', campaign: CAMPAIGN, old: pub(authority0), new: pub(authority1), counter: 1, after: BACKUP, grants: [tableGrant1] },
  root,
);
const restoreLease = lease(authority1, { epoch: 'ep_r', parent: BACKUP, table: pub(tableB), forced: true, supersedes: 'ep_1' });

const trust0: Trust = openTrust(genesis, CAMPAIGN);
const trust1: Trust = addRotation(trust0, rotation1);

/** Ancestry in a log where ep_1 runs up to seq 200 and ep_2 follows it. */
const precedesOrEqual = (a: LogPoint, b: LogPoint): boolean =>
  a.epoch === b.epoch ? a.seq <= b.seq : a.epoch === 'ep_1' && b.epoch === 'ep_2';

describe('signed objects', () => {
  it('verify under the label of their kind and refuse any change', () => {
    expect(verifySigned(dmGrant0)).toBe(true);
    const widened: SignedGrant = { ...dmGrant0, body: { ...dmGrant0.body, caps: ['act-as-dm', 'issue-lease'] } };
    expect(verifySigned(widened)).toBe(false);
    expect(verifySigned({ ...dmGrant0, by: pub(thief) })).toBe(false);
  });

  it('a signature for one kind never stands for another', () => {
    const asLease = { ...dmGrant0, body: { ...dmGrant0.body, kind: 'lease' } } as unknown as SignedGrant;
    expect(verifySigned(asLease)).toBe(false);
  });

  it('refuse a body that is not integer JSON', () => {
    expect(() => signObject({ kind: 'grant', n: 1.5 } as never, authority0)).toThrow();
  });
});

describe('the authority', () => {
  it('is derived from the person root, the campaign and the counter, and nothing else', () => {
    expect(deriveAuthority(root.secretKey, CAMPAIGN, 0).publicKey).toEqual(authority0.publicKey);
    expect(pub(deriveAuthority(root.secretKey, CAMPAIGN, 1))).not.toBe(pub(authority0));
    expect(pub(deriveAuthority(root.secretKey, 'cmp_other', 0))).not.toBe(pub(authority0));
    expect(pub(deriveAuthority(key(9).secretKey, CAMPAIGN, 0))).not.toBe(pub(authority0));
  });
});

describe('genesis', () => {
  it('is signed by the DM person root and names the authority of counter 0', () => {
    expect(genesis.body).toMatchObject({ kind: 'campaign', campaign: CAMPAIGN, authority: pub(authority0), dm: pub(root) });
    expect(currentAuthority(trust0)).toBe(pub(authority0));
  });

  it.each<[string, Genesis]>([
    ['signed by another key', { ...signObject({ ...genesis.body }, thief) }],
    ['with a changed authority', { ...genesis, body: { ...genesis.body, authority: pub(thief) } }],
    ['of another campaign', makeGenesis({ campaign: 'cmp_other', root, created: genesis.body.created })],
  ])('is refused when %s', (_name, bad) => {
    expect(() => openTrust(bad, CAMPAIGN)).toThrow(TrustError);
  });
});

describe('grants and act-as-dm', () => {
  it('a key holds what a grant of the current authority gives it', () => {
    expect(holds(trust0, pub(tableA), 'run-table', presented0)).toBe(true);
    expect(canActAsDm(trust0, pub(dmDevice), presented0)).toBe(true);
    expect(canActAsDm(trust0, pub(player), presented0)).toBe(false);
    expect(holds(trust0, pub(dmDevice), 'run-table', presented0)).toBe(false);
  });

  it.each<[string, SignedGrant]>([
    ['by a key that is not the authority', grant(dmDevice, player, ['act-as-dm'], 'g-x')],
    ['by the person root instead of the authority', grant(root, player, ['act-as-dm'], 'g-x')],
    ['with its caps changed after signing', { ...dmGrant0, body: { ...dmGrant0.body, holder: pub(player) } }],
    ['for another campaign', signObject<GrantBody>({ ...dmGrant0.body, campaign: 'cmp_other', holder: pub(player) }, authority0)],
  ])('a grant %s gives nothing', (_name, forged) => {
    expect(canActAsDm(trust0, pub(player), { grants: [forged], revocations: [] })).toBe(false);
  });

  it('an object of another kind signed by the authority is not a grant', () => {
    const disguised = signObject({ kind: 'revocation', id: 'g-x', campaign: CAMPAIGN, holder: pub(player), caps: ['act-as-dm'], issued: 'x' }, authority0);
    expect(canActAsDm(trust0, pub(player), { grants: [disguised as unknown as SignedGrant], revocations: [] })).toBe(false);
  });

  it('compares keys in their X25519 form', () => {
    const negated = negate(dmDevice.publicKey);
    expect(canActAsDm(trust0, toBase64Url(negated), presented0)).toBe(true);
  });
});

describe('revocations', () => {
  it('the authority revokes a grant by id or a key, without a cut', () => {
    for (const target of [{ grant: 'g-dm' }, { key: pub(dmDevice) }]) {
      const presented = { ...presented0, revocations: [revocation(authority0, target)] };
      expect(canActAsDm(trust0, pub(dmDevice), presented)).toBe(false);
      expect(holds(trust0, pub(tableA), 'run-table', presented)).toBe(true);
    }
  });

  it('a revocation not signed by the authority, or tampered with, revokes nothing', () => {
    const forged = revocation(dmDevice, { key: pub(tableA) });
    const tampered = { ...revocation(authority0, { grant: 'g-dm' }), body: { ...revocation(authority0, { grant: 'g-dm' }).body, target: { key: pub(tableA) } } };
    for (const bad of [forged, tampered]) {
      expect(holds(trust0, pub(tableA), 'run-table', { ...presented0, revocations: [bad] })).toBe(true);
    }
  });

  it('revokeDevice may target only a key that holds no grant', () => {
    expect(revocableByDevice(trust0, pub(player), presented0)).toBe(true);
    expect(revocableByDevice(trust0, pub(dmDevice), presented0)).toBe(false);
    expect(revocableByDevice(trust0, toBase64Url(negate(tableA.publicKey)), presented0)).toBe(false);
  });
});

describe('leases', () => {
  it('the table own lease is signed by a key holding issue-lease', () => {
    expect(checkLease(trust0, lease(tableA), presented0)).toEqual({ ok: true, era: 0 });
    expect(checkTable(trust0, { lease: lease(tableA), table: pub(tableA), presented: presented0 })).toEqual({ ok: true });
  });

  it.each([
    ['signed by a key without issue-lease', () => lease(dmDevice), 'signer'],
    ['signed by a stranger', () => lease(thief), 'signer'],
    ['forced without force-lease', () => lease(tableA, { forced: true }), 'signer'],
    ['changed after signing', () => ({ ...lease(tableA), body: { ...lease(tableA).body, table: pub(thief) } }), 'signature'],
    ['for another campaign', () => lease(tableA, { campaign: 'cmp_other' }), 'campaign'],
  ])('a lease %s is refused', (_name, make, reason) => {
    expect(checkLease(trust0, make(), presented0)).toEqual({ ok: false, reason });
  });

  it('a table is refused when its key is not the lease table or lacks run-table', () => {
    expect(checkTable(trust0, { lease: lease(tableA), table: pub(thief), presented: presented0 })).toEqual({ ok: false, reason: 'table' });
    const onlyLease = grant(authority0, tableA, ['issue-lease'], 'g-only');
    expect(checkTable(trust0, { lease: lease(tableA), table: pub(tableA), presented: { grants: [onlyLease], revocations: [] } })).toEqual({
      ok: false,
      reason: 'run-table',
    });
  });
});

describe('rotation, as a restore does it', () => {
  it('the new authority replaces the old one', () => {
    expect(currentAuthority(trust1)).toBe(pub(authority1));
  });

  it('the restore lease, signed by the new authority on the backup point, is accepted', () => {
    const presented = { grants: rotation1.body.grants, revocations: [] };
    expect(checkLease(trust1, restoreLease, presented)).toEqual({ ok: true, era: 1 });
    expect(checkTable(trust1, { lease: restoreLease, table: pub(tableB), presented })).toEqual({ ok: true });
  });

  it.each([
    ['not forced', () => lease(authority1, { ...restoreLease.body, forced: false }), 'restore'],
    ['on another point than the backup', () => lease(authority1, { ...restoreLease.body, parent: { ...BACKUP, seq: 121 } }), 'restore'],
    ['signed by the old authority', () => lease(authority0, restoreLease.body), 'signer'],
  ])('an authority lease %s is refused', (_name, make, reason) => {
    expect(checkLease(trust1, make(), { grants: rotation1.body.grants, revocations: [] })).toEqual({ ok: false, reason });
  });

  it('a client that knows the rotation refuses the old table', () => {
    expect(checkTable(trust1, { lease: lease(tableA), table: pub(tableA), presented: presented0 })).toEqual({ ok: false, reason: 'replaced' });
    expect(canActAsDm(trust1, pub(dmDevice), presented0)).toBe(false);
  });

  it('keeps what the old authority signed up to the backup point, and nothing after it', () => {
    const before = lease(tableA, { epoch: 'ep_1', parent: null });
    expect(checkLease(trust1, before, presented0)).toEqual({ ok: false, reason: 'replaced' });
    const after = lease(tableA, { epoch: 'ep_2', parent: { epoch: 'ep_1', seq: 200, hash: 'h200' } });
    expect(checkLease(trust1, before, presented0, { precedesOrEqual })).toEqual({ ok: true, era: 0 });
    expect(checkLease(trust1, after, presented0, { precedesOrEqual })).toEqual({ ok: false, reason: 'replaced' });
  });

  it('a revocation applies only to grants of the authority that signed it', () => {
    const presented = { grants: rotation1.body.grants, revocations: [revocation(authority0, { key: pub(tableB) })] };
    expect(holds(trust1, pub(tableB), 'run-table', presented)).toBe(true);
    const signedAgain = revocation(authority1, { key: pub(tableB) });
    expect(holds(trust1, pub(tableB), 'run-table', { ...presented, revocations: [signedAgain] })).toBe(false);
  });

  it('a grant carried by the rotation must be signed by the new authority', () => {
    const smuggled = signObject<RotationBody>({ ...rotation1.body, grants: [grant(authority0, tableB, ['run-table'], 'g-s')] }, root);
    expect(() => addRotation(trust0, smuggled)).toThrow(expect.objectContaining({ code: 'grant' }));
  });

  it.each<[string, () => Rotation, string]>([
    ['signed by the old authority', () => signObject<RotationBody>(rotation1.body, authority0), 'signer'],
    ['signed by a thief', () => signObject<RotationBody>({ ...rotation1.body, new: pub(thief) }, thief), 'signer'],
    ['with a skipped counter', () => signObject<RotationBody>({ ...rotation1.body, counter: 2 }, root), 'counter'],
    ['changed after signing', () => ({ ...rotation1, body: { ...rotation1.body, new: pub(thief) } }), 'signature'],
  ])('a rotation %s is refused', (_name, make, code) => {
    expect(() => addRotation(trust0, make())).toThrow(expect.objectContaining({ code }));
  });

  it('a second rotation from an authority already replaced is refused', () => {
    const other = deriveAuthority(root.secretKey, CAMPAIGN, 7);
    const fork = signObject<RotationBody>({ ...rotation1.body, new: pub(other), after: { ...BACKUP, seq: 50 } }, root);
    expect(() => addRotation(trust1, fork)).toThrow(expect.objectContaining({ code: 'replaced' }));
  });

  it('the same rotation seen twice changes nothing', () => {
    expect(addRotation(trust1, rotation1)).toBe(trust1);
  });

  it('a later rotation continues the chain', () => {
    const authority2 = deriveAuthority(root.secretKey, CAMPAIGN, 2);
    const rotation2 = signObject<RotationBody>(
      { kind: 'rotation', campaign: CAMPAIGN, old: pub(authority1), new: pub(authority2), counter: 2, after: { epoch: 'ep_r', seq: 9, hash: 'h9' }, grants: [] },
      root,
    );
    expect(currentAuthority(addRotation(trust1, rotation2))).toBe(pub(authority2));
  });
});

/** -P for an Ed25519 public key P: the same X25519 key, so it must be the same holder. */
function negate(publicKey: Uint8Array): Uint8Array {
  const out = publicKey.slice();
  out[31] = (out[31] as number) ^ 0x80;
  return out;
}
