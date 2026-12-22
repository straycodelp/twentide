// What the phone keeps: its device key, the joined tables and the client's state. IndexedDB of this address, which
// many campaigns of one server share.
import type { ClientState, PackStore } from '@twentide/core';
import type { Invitation } from './join.ts';

const DB = 'twentide';
const STORE = 'kv';

function request<T>(work: IDBRequest<T>): Promise<T> {
  return new Promise((done, fail) => {
    work.addEventListener('success', () => done(work.result));
    work.addEventListener('error', () => fail(work.error));
  });
}

async function open(): Promise<IDBDatabase> {
  const opening = indexedDB.open(DB, 1);
  opening.addEventListener('upgradeneeded', () => opening.result.createObjectStore(STORE));
  return request(opening);
}

export interface DeviceStore extends PackStore {
  /** The device's key at a campaign, made the first time: a restored one is another campaign, where the old key is revoked. */
  readonly seed: (campaign: string) => Promise<Uint8Array>
  /** The invitation to the table of this page. */
  readonly invitation: () => Promise<{ invitation: Invitation, name: string } | null>
  /** The name given at the last table joined from this address. */
  readonly name: () => Promise<string | null>
  readonly saveInvitation: (invitation: Invitation, name: string) => Promise<void>
  readonly client: (campaign: string) => Promise<ClientState | null>
  readonly saveClient: (state: ClientState) => Promise<void>
}

/** `folder` is the page's: each has an invitation of its own. */
export async function openDeviceStore(folder: string): Promise<DeviceStore> {
  // On the local network the page is the whole address, whose invitation is the last one scanned.
  const invitationKey = folder === '/' ? 'invitation' : `invitation:${folder}`;
  const db = await open();
  const get = <T>(key: string): Promise<T | undefined> => request(db.transaction(STORE).objectStore(STORE).get(key) as IDBRequest<T | undefined>);
  const put = async (key: string, value: unknown): Promise<void> => {
    const tx = db.transaction(STORE, 'readwrite', { durability: 'strict' });
    tx.objectStore(STORE).put(value, key);
    await new Promise<void>((done, fail) => {
      tx.addEventListener('complete', () => done());
      tx.addEventListener('error', () => fail(tx.error));
      tx.addEventListener('abort', () => fail(tx.error));
    });
  };
  return {
    seed: async (campaign) => {
      // A phone that joined when it had one key for everything goes on with it there.
      const stored = (await get<Uint8Array>(`device-seed:${campaign}`)) ?? ((await get(`client:${campaign}`)) ? await get<Uint8Array>('device-seed') : undefined);
      if (stored) return stored;
      const seed = crypto.getRandomValues(new Uint8Array(32));
      await put(`device-seed:${campaign}`, seed);
      return seed;
    },
    invitation: async () => (await get<{ invitation: Invitation, name: string }>(invitationKey)) ?? null,
    name: async () => (await get<string>('name')) ?? null,
    saveInvitation: async (invitation, name) => {
      await put(invitationKey, { invitation, name });
      await put('name', name);
    },
    client: async (campaign) => (await get<ClientState>(`client:${campaign}`)) ?? null,
    saveClient: (state) => put(`client:${state.campaign}`, state),
    getPack: async (hash) => (await get<Uint8Array>(`pack:${hash}`)) ?? null,
    putPack: (hash, bytes) => put(`pack:${hash}`, bytes),
  };
}
