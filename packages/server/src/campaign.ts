// A campaign held by this program: its authority, its table key and the DM's device key.
import {
  deriveAuthority,
  hashGenesis,
  logStart,
  makeGenesis,
  newCampaignId,
  newId,
  personRoot,
  replay,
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
import { forgetDm } from './dm.ts';
import { forgetSecret } from './join-secret.ts';
import type { SqliteStorage } from './storage.ts';
import { openSeeds, sealSeeds, type KeySealer, type SealedSeeds } from './sealer.ts';

const RECORD_KEY = 'campaign';
const SEED_BYTES = 32;

/** What the program keeps about the campaign. */
export interface CampaignRecord {
  readonly id: string
  readonly name: string
  readonly genesis: Genesis
  readonly rotations: readonly Rotation[]
  readonly presented: Presented
  /** The authority's, the table's and the DM device's seeds, sealed. */
  readonly keys: SealedSeeds
  /** A secret of the campaign, given to its members. */
  readonly roomSecret: string
  /** The authorities of the tables this campaign was restored from, oldest first: what the first part of its log was signed under. */
  readonly earlier?: readonly Authority[]
}

type Authority = Pick<CampaignRecord, 'genesis' | 'rotations' | 'presented'>;

/** What new keys are made with. */
export interface KeyMaking {
  readonly random: Random
  readonly now: Date
  readonly sealer: KeySealer
}

export interface CampaignKeys {
  readonly authority: SigningKeyPair
  readonly table: SigningKeyPair
  readonly dm: SigningKeyPair
}

export async function openKeys(record: CampaignRecord, sealer: KeySealer): Promise<CampaignKeys> {
  if (record.keys === undefined) throw new Error('this campaign was created by an earlier build that kept its keys unsealed: create it again');
  const seeds = await openSeeds(record.keys, sealer);
  return {
    authority: signingKeyFromSeed(fromBase64Url(seeds.authority)),
    table: signingKeyFromSeed(fromBase64Url(seeds.table)),
    dm: signingKeyFromSeed(fromBase64Url(seeds.dm)),
  };
}

export const genesisHashOf = (record: CampaignRecord): string => hashGenesis(record.genesis);

async function grant(random: Random, campaign: string, authority: SigningKeyPair, holder: SigningKeyPair, caps: Capability[], issued: string): Promise<SignedGrant> {
  const body: GrantBody = { kind: 'grant', id: newId('grt', await random.bytes(16)), campaign, holder: toBase64Url(holder.publicKey), caps, issued };
  return signObject(body, authority);
}

/**
 * A new id with new keys: the genesis signed by a root that is not kept, the authority, and grants for this program's
 * table key and the DM's device key.
 */
async function newRecord(name: string, { random, now, sealer }: KeyMaking): Promise<CampaignRecord> {
  const root = personRoot(await random.bytes(RECOVERY_BYTES));
  const id = newCampaignId(await random.bytes(16));
  const created = now.toISOString();
  const genesis = makeGenesis({ campaign: id, root, created });
  const authority = deriveAuthority(root.secretKey, id, 0);
  const tableSeed = await random.bytes(SEED_BYTES);
  const dmSeed = await random.bytes(SEED_BYTES);
  const table = signingKeyFromSeed(tableSeed);
  const dm = signingKeyFromSeed(dmSeed);
  return {
    id,
    name,
    genesis,
    rotations: [],
    presented: {
      grants: [await grant(random, id, authority, table, ['run-table', 'issue-lease'], created), await grant(random, id, authority, dm, ['act-as-dm'], created)],
      revocations: [],
    },
    keys: await sealSeeds({ authority: toBase64Url(authority.secretKey), table: toBase64Url(tableSeed), dm: toBase64Url(dmSeed) }, sealer),
    roomSecret: toBase64Url(await random.bytes(16)),
  };
}

export async function createCampaign(storage: Storage, { name, ...making }: KeyMaking & { readonly name: string }): Promise<CampaignRecord> {
  if (await storage.get(RECORD_KEY)) throw new Error('this storage already holds a campaign');
  const record = await newRecord(name, making);
  await storage.put(RECORD_KEY, record as unknown as Json);
  return record;
}

/**
 * Makes the campaign in `storage` a new table, for a program that cannot open its keys: a new id and new keys, the same
 * log. The snapshot goes, since it holds the old id: the state is read from the log again, which this checks can be done.
 */
export async function renewCampaign(storage: SqliteStorage, making: KeyMaking): Promise<void> {
  const old = await readCampaign(storage);
  if (!old) throw new Error('no campaign in this storage');
  const { genesis, rotations, presented } = old;
  const record: CampaignRecord = { ...(await newRecord(old.name, making)), earlier: [...(old.earlier ?? []), { genesis, rotations, presented }] };
  replay(logStart(record.id), await storage.readFacts(null));
  storage.dropSnapshot();
  await forgetDm(storage);
  await forgetSecret(storage);
  await storage.put(RECORD_KEY, record as unknown as Json);
}

export async function readCampaign(storage: Storage): Promise<CampaignRecord | null> {
  return (await storage.get(RECORD_KEY)) as unknown as CampaignRecord | null;
}
