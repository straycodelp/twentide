// A campaign held by this program: its authority, its table key and the DM's device key.
import {
  deriveAuthority,
  hashGenesis,
  makeGenesis,
  newCampaignId,
  newId,
  personRoot,
  recoveryCode,
  RECOVERY_BYTES,
  signingKeyFromSeed,
  signObject,
  toBase64Url,
  fromBase64Url,
  type Capability,
  type Genesis,
  type GrantBody,
  type Json,
  type Presented,
  type Random,
  type Rotation,
  type SignedGrant,
  type SigningKeyPair,
  type Storage,
} from '@twentide/core';

const RECORD_KEY = 'campaign';
const SEED_BYTES = 32;

/** What the program keeps about the campaign. Seeds are base64url. */
export interface CampaignRecord {
  readonly id: string
  readonly name: string
  readonly genesis: Genesis
  readonly rotations: readonly Rotation[]
  readonly presented: Presented
  readonly authority: string
  readonly table: string
  readonly dm: string
  /** A secret of the campaign, given to its members. */
  readonly roomSecret: string
}

export interface CampaignKeys {
  readonly authority: SigningKeyPair
  readonly table: SigningKeyPair
  readonly dm: SigningKeyPair
}

export const keysOf = (record: CampaignRecord): CampaignKeys => ({
  authority: signingKeyFromSeed(fromBase64Url(record.authority)),
  table: signingKeyFromSeed(fromBase64Url(record.table)),
  dm: signingKeyFromSeed(fromBase64Url(record.dm)),
});

export const genesisHashOf = (record: CampaignRecord): string => hashGenesis(record.genesis);

async function grant(random: Random, campaign: string, authority: SigningKeyPair, holder: SigningKeyPair, caps: Capability[], issued: string): Promise<SignedGrant> {
  const body: GrantBody = { kind: 'grant', id: newId('grt', await random.bytes(16)), campaign, holder: toBase64Url(holder.publicKey), caps, issued };
  return signObject(body, authority);
}

/**
 * A new id with new keys: the genesis signed by a root that is not kept, the authority, and grants for this program's
 * table key and the DM's device key.
 */
export async function createCampaign(storage: Storage, input: { readonly name: string, readonly random: Random, readonly now: Date }): Promise<{ readonly record: CampaignRecord, readonly code: string }> {
  if (await storage.get(RECORD_KEY)) throw new Error('this storage already holds a campaign');
  const { random } = input;
  const secret = await random.bytes(RECOVERY_BYTES);
  const code = recoveryCode(secret);
  const root = personRoot(secret);
  const id = newCampaignId(await random.bytes(16));
  const created = input.now.toISOString();
  const genesis = makeGenesis({ campaign: id, root, created });
  const authority = deriveAuthority(root.secretKey, id, 0);
  const tableSeed = await random.bytes(SEED_BYTES);
  const dmSeed = await random.bytes(SEED_BYTES);
  const table = signingKeyFromSeed(tableSeed);
  const dm = signingKeyFromSeed(dmSeed);
  const record: CampaignRecord = {
    id,
    name: input.name,
    genesis,
    rotations: [],
    presented: {
      grants: [await grant(random, id, authority, table, ['run-table', 'issue-lease'], created), await grant(random, id, authority, dm, ['act-as-dm'], created)],
      revocations: [],
    },
    authority: toBase64Url(authority.secretKey),
    table: toBase64Url(tableSeed),
    dm: toBase64Url(dmSeed),
    roomSecret: toBase64Url(await random.bytes(16)),
  };
  await storage.put(RECORD_KEY, record as unknown as Json);
  return { record, code };
}

export async function readCampaign(storage: Storage): Promise<CampaignRecord | null> {
  return (await storage.get(RECORD_KEY)) as unknown as CampaignRecord | null;
}
