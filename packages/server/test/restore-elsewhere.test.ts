// A backup restored where its keys do not open: the same campaign, as a new table.
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, describe, expect, it } from 'vitest';
import { commandKey, keyId, newClientState, signingKeyFromSeed, TableClient, toBase64Url, type CampaignState, type Command, type OutboxEntry } from '@twentide/core';
import { createCampaign, Host, inspectBackup, openDm, prepareRestore, readCampaign, SqliteStorage, startCampaign, systemClock, systemRandom, writeBackup, type KeySealer, type PackFile } from '../src/index.ts';

const srd = JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.16.twentide.json', import.meta.url), 'utf8')) as { id: string, visibility: string };
const packs: PackFile[] = [{ id: srd.id, visibility: srd.visibility, json: srd }];
const dir = mkdtempSync(join(tmpdir(), 'twentide-elsewhere-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** What seals the keys on one PC: another one, of the same kind, does not open them. */
const pc = (mark: number): KeySealer => ({
  kind: 'system',
  seal: async (plain) => Uint8Array.from([mark, ...plain]),
  open: async (sealed) => {
    if (sealed[0] !== mark) throw new Error('sealed on another PC');
    return sealed.slice(1);
  },
});
const oldPc = pc(1);
const newPc = pc(2);

async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (check()) return;
    await new Promise((done) => setTimeout(done, 10));
  }
  throw new Error(`timed out waiting for ${what}`);
}

async function outcome(client: TableClient, type: string, args: Record<string, unknown>): Promise<OutboxEntry> {
  const key = commandKey(await client.submit(type, args));
  const find = () => client.state.outbox.find((e) => commandKey(e.command) === key);
  await until(() => find()?.result !== undefined || find()?.dropped !== undefined, type);
  return find() as OutboxEntry;
}

async function program(path: string, sealer: KeySealer) {
  const storage = new SqliteStorage(path);
  const host = await Host.open({ storage, clock: systemClock, random: systemRandom, packs, sealer, code: 'test', appDir: null, port: 0, listen: '127.0.0.1' });
  const dm = await openDm(host, { storage, clock: systemClock, random: systemRandom });
  await until(() => dm.view !== null, 'the DM view');
  const stop = async (): Promise<void> => {
    await dm.close();
    await host.stop();
    storage.close();
  };
  return { storage, host, dm, stop };
}

const phoneOf = (host: Host, seed: number): TableClient => {
  const { campaign, table, secret } = host.joinPayload();
  return new TableClient(newClientState(campaign.id, table), { key: signingKeyFromSeed(new Uint8Array(32).fill(seed)), random: systemRandom, clock: systemClock, secret, name: 'Alice' });
};
const keyOf = (seed: number): string => toBase64Url(signingKeyFromSeed(new Uint8Array(32).fill(seed)).publicKey);
const alice = toBase64Url(new Uint8Array(32).fill(14));
const stateOf = (dm: TableClient): CampaignState => {
  if (dm.view?.kind !== 'dm') throw new Error('no DM view');
  return dm.view.state;
};
const renew = { random: systemRandom, now: new Date('2026-12-21T20:00:00Z'), sealer: newPc };

/** A campaign played on the old PC, with a phone admitted, and its backup. */
async function played(name: string) {
  const path = join(dir, `${name}.db`);
  const storage = new SqliteStorage(path);
  await createCampaign(storage, { name, random: systemRandom, now: new Date(), sealer: oldPc });
  storage.close();
  const { storage: open, host, dm, stop } = await program(path, oldPc);
  await startCampaign(dm, host, 'Sam');
  await until(() => dm.state.outbox.every((e) => e.result), 'createCampaign');
  const phone = phoneOf(host, 5);
  await phone.connect(await host.connectLocal());
  await until(() => host.gateway.waiting.length === 1, 'the request');
  await outcome(dm, 'addMember', { person: alice, name: 'Alice' });
  await outcome(dm, 'admitDevice', { device: keyOf(5), person: alice });
  await until(() => phone.view?.kind === 'player', 'the admission');
  const renamed = await outcome(dm, 'setSetting', { key: 'conflictWinner', value: 'dm' });
  const backup = join(dir, `${name}.twentide-backup`);
  writeBackup(open, backup);
  const before = { state: stateOf(dm), record: host.record, facts: await open.readFacts(null) };
  await phone.close();
  await stop();
  return { backup, before, setting: renamed.command as Command };
}

async function restored(backup: string, name: string, sealer = newPc) {
  const path = join(dir, `${name}.db`);
  (await prepareRestore(backup, path, { ...renew, sealer }))();
  return { path, ...(await program(path, sealer)) };
}

describe('a backup restored on another PC', () => {
  it('is told apart from one whose keys open, and the backup is left as it was', async () => {
    const { backup } = await played('Told');
    expect(await inspectBackup(backup, oldPc)).toMatchObject({ name: 'Told', keysOpen: true });
    expect(await inspectBackup(backup, newPc)).toMatchObject({ name: 'Told', keysOpen: false });
    const bytes = readFileSync(backup);
    const { stop } = await restored(backup, 'told-new');
    await stop();
    expect(readFileSync(backup).equals(bytes)).toBe(true);
    expect(existsSync(join(dir, 'told-new.db.restoring'))).toBe(false);
  });

  it('holds the campaign and its log, under a new id and new keys', async () => {
    const { backup, before } = await played('Moved');
    const { host, dm, storage, stop } = await restored(backup, 'moved-new');
    const state = stateOf(dm);
    expect(host.record.id).not.toBe(before.record.id);
    expect(state.campaign).toEqual({ ...before.state.campaign, id: host.record.id, roomSecret: host.record.roomSecret });
    expect(state.campaign.roomSecret).not.toBe(before.state.campaign.roomSecret);
    expect(state.members).toEqual(before.state.members);
    expect(host.record.genesis.body.dm).not.toBe(before.record.genesis.body.dm);
    expect(host.record.earlier).toEqual([{ genesis: before.record.genesis, rotations: [], presented: before.record.presented }]);

    // The facts of the old table are kept to the letter, and the new epoch is linked to the last of them.
    const facts = await storage.readFacts(null);
    expect(facts.slice(0, before.facts.length)).toEqual(before.facts);
    expect(facts[before.facts.length]?.system).toMatchObject({ type: 'epochStart', parent: { epoch: before.facts.at(-1)?.epoch, seq: before.facts.at(-1)?.seq } });
    await stop();
  });

  it('the DM is the person of before, and can undo what was done on the old PC', async () => {
    const { backup, before, setting } = await played('Same DM');
    const { host, dm, stop } = await restored(backup, 'same-dm-new');
    const person = Object.keys(before.state.members).find((id) => before.state.members[id]?.role === 'dm');
    const device = keyId(toBase64Url(host.keys.dm.publicKey)) as string;
    expect(stateOf(dm).devices[device]).toEqual({ person });
    expect((await outcome(dm, 'undo', { command: commandKey(setting) })).result?.status).toBe('accepted');
    expect(stateOf(dm).campaign.settings.conflictWinner).toBe('player');
    expect((await host.history()).filter((e) => e.author !== 'table').map((e) => e.author)).toEqual(expect.arrayContaining([person]));
    await stop();
  });

  it('admits no phone of the old table: one asks again, with a new key, and is tied to the same person', async () => {
    const { backup } = await played('Phones');
    const { path, host, dm, stop } = await restored(backup, 'phones-new');
    expect(stateOf(dm).devices[keyId(keyOf(5)) as string]).toEqual({ person: alice, revoked: true });
    await expect(phoneOf(host, 5).connect(await host.connectLocal())).rejects.toThrow('refused');

    const phone = phoneOf(host, 6);
    expect(await phone.connect(await host.connectLocal())).toBe('waiting');
    await until(() => host.gateway.waiting.length === 1, 'the request');
    expect((await outcome(dm, 'admitDevice', { device: keyOf(6), person: alice })).result?.status).toBe('accepted');
    await until(() => phone.view?.kind === 'player', 'the admission');
    await phone.close();
    await stop();

    // Opened again, the table is its own: nobody has to ask twice.
    const again = await program(path, newPc);
    expect(stateOf(again.dm).devices[keyId(keyOf(6)) as string]).toEqual({ person: alice });
    await again.stop();
  });

  it('can be moved again from there', async () => {
    const { backup, before } = await played('Twice');
    const first = await restored(backup, 'twice-1');
    const second = join(dir, 'twice-2.twentide-backup');
    writeBackup(first.storage, second);
    await first.stop();
    const { host, dm, stop } = await restored(second, 'twice-2', pc(3));
    expect(host.record.earlier).toHaveLength(2);
    expect(stateOf(dm).members).toEqual(before.state.members);
    expect(Object.values(stateOf(dm).devices).filter((d) => !d.revoked)).toHaveLength(1);
    await stop();
  });

  it('a log that cannot be read is refused before anything is replaced', async () => {
    const { backup } = await played('Broken');
    const broken = join(dir, 'broken.twentide-backup');
    copyFileSync(backup, broken);
    const database = new DatabaseSync(broken);
    database.exec('DELETE FROM command_facts WHERE fact = 2; DELETE FROM facts WHERE id = 2;');
    database.close();
    const path = join(dir, 'broken-new.db');
    await expect(prepareRestore(broken, path, renew)).rejects.toThrow('cannot be read');
    expect(existsSync(path)).toBe(false);
    expect(existsSync(`${path}.restoring`)).toBe(false);
  });

  it('a file with code of its own in the database is no backup', async () => {
    const { backup } = await played('Trigger');
    const database = new DatabaseSync(backup);
    database.exec('CREATE TRIGGER extra AFTER INSERT ON facts BEGIN DELETE FROM packs; END;');
    database.close();
    await expect(inspectBackup(backup, newPc)).rejects.toThrow('not a campaign backup');
  });

  it('a phone on the table when it is replaced is not told that it will be back', async () => {
    const { backup } = await played('Told off');
    const { host, dm, storage } = await restored(backup, 'told-off-new');
    const phone = phoneOf(host, 6);
    await phone.connect(await host.connectLocal());
    await until(() => host.gateway.waiting.length === 1, 'the request');
    await outcome(dm, 'admitDevice', { device: keyOf(6), person: alice });
    await until(() => phone.view?.kind === 'player', 'the admission');
    await dm.close();
    await host.stop('closed');
    storage.close();
    await until(() => phone.closedBy !== null, 'the reason');
    expect(phone.closedBy).toBe('closed');
  });

  it('restored where its keys open, it stays the table it was', async () => {
    const { backup, before } = await played('Same PC');
    const path = join(dir, 'same-pc-new.db');
    (await prepareRestore(backup, path, null))();
    const storage = new SqliteStorage(path);
    expect(await readCampaign(storage)).toEqual(before.record);
    storage.close();
  });
});
