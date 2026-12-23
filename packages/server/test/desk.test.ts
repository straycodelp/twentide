// What the DM's screens ask of a campaign, with no window: the desk over SQLite on disk.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { toBase64Url, type LogPoint } from '@twentide/core';
import { Desk, Lan, readPackFiles, unsealed, type DeskOptions, type Host, type Reach } from '../src/index.ts';

const packs = readPackFiles([fileURLToPath(new URL('../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json', import.meta.url))]);
const ALICE = toBase64Url(new Uint8Array(32).fill(14));
const root = mkdtempSync(join(tmpdir(), 'twentide-desk-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

interface Fixture {
  readonly desk: Desk
  readonly lan: Lan
  readonly dir: string
  readonly awake: () => number
  /** The secret of the invitation in use. */
  readonly secret: () => string
}

/** A desk whose files are chosen by the test; `picks` is read at each call. */
async function start(name: string, picks: { save?: string, open?: string | null, folder?: string } = {}, dir = join(root, name), lastingInvitation = false): Promise<Fixture> {
  mkdirSync(dir, { recursive: true });
  let awake = 0;
  const reach = new Lan({ appDir: null, port: 0, network: { warns: false, check: async () => false, trust: () => {} } });
  let host: Host | null = null;
  const open = reach.open.bind(reach);
  reach.open = (opened, changed) => {
    host = opened;
    return open(opened, changed);
  };
  const options: DeskOptions = {
    dir,
    sealer: unsealed,
    packs,
    code: 'test',
    files: {
      pickPack: async () => picks.open ?? null,
      pickBackup: async () => picks.open ?? null,
      saveBackup: async () => picks.save ?? null,
      pickBackupFolder: async () => picks.folder ?? null,
    },
    reach,
    lastingInvitation,
    keepAwake: () => {
      awake++;
      return () => void awake--;
    },
    changed: () => {},
  };
  const desk = new Desk(options);
  await desk.start();
  return { desk, lan: reach, dir, awake: () => awake, secret: () => host?.joinPayload().secret ?? '' };
}

describe('the desk', () => {
  it('creates a campaign, keeps it across a restart and lets go when stopped', async () => {
    const first = await start('create');
    expect(first.desk.snapshot().phase).toBe('new');
    expect(first.desk.isOpen).toBe(false);

    await first.desk.create({ name: ' The Keep ', dmName: 'Sam' });
    expect(first.desk.snapshot()).toMatchObject({ phase: 'open', campaign: { name: 'The Keep' } });
    expect(first.awake()).toBe(1);
    await expect(first.desk.create({ name: 'Other', dmName: 'Sam' })).rejects.toThrow('already open');
    await first.desk.stop();
    expect(first.awake()).toBe(0);

    const again = await start('create');
    expect(again.desk.snapshot().campaign?.name).toBe('The Keep');
    await again.desk.stop();
  });

  it('refuses what the screens may not ask', async () => {
    const { desk, lan } = await start('refusals');
    await expect(desk.create({ name: '', dmName: 'Sam' })).rejects.toThrow('the campaign name');
    await expect(desk.submit('setPacks', {})).rejects.toThrow('no campaign is open');
    await desk.create({ name: 'The Keep', dmName: 'Sam' });
    await expect(desk.submit('setPacks', {})).rejects.toThrow('campaign settings');
    await expect(desk.submit('rename', [])).rejects.toThrow('type and its arguments');
    await expect(lan.listenOn('203.0.113.1')).rejects.toThrow('not an address');
    expect(() => desk.refuse(1)).toThrow('device key');
    await desk.stop();
  });

  it('saves a backup where asked and restores it', async () => {
    const file = join(root, 'keep.backup');
    const picks: { save?: string, open?: string } = {};
    const { desk } = await start('backup', picks);
    await desk.create({ name: 'The Keep', dmName: 'Sam' });
    await expect(desk.backupNow()).resolves.toBe(false);
    picks.save = file;
    await expect(desk.backupNow()).resolves.toBe(true);

    await expect(desk.restoreBackup('x')).rejects.toThrow('no backup was picked');
    picks.open = file;
    const picked = await desk.pickBackup();
    expect(picked).toMatchObject({ name: 'The Keep', newKeys: false });
    await desk.restoreBackup(picked?.id);
    expect(desk.snapshot()).toMatchObject({ phase: 'open', campaign: { name: 'The Keep' } });
    await desk.stop();
  });

  it('keeps a lasting invitation until the DM replaces it, a member is removed or a backup is restored', async () => {
    const file = join(root, 'link.backup');
    const { desk, secret } = await start('link', { save: file, open: file }, undefined, true);
    await expect(desk.newInvitation()).rejects.toThrow('no campaign is open');
    await desk.create({ name: 'The Keep', dmName: 'Sam' });
    const first = secret();
    await desk.backupNow();

    await desk.newInvitation();
    const second = secret();
    expect(second).not.toBe(first);

    await desk.submit('addMember', { person: ALICE, name: 'Alice' });
    await desk.submit('removeMember', { person: ALICE });
    await vi.waitFor(() => expect(secret()).not.toBe(second), { timeout: 15_000 });
    const third = secret();

    // The invitation replaced since the backup does not come back with it.
    await desk.restoreBackup((await desk.pickBackup())?.id);
    const fourth = secret();
    expect([first, second, third]).not.toContain(fourth);
    await desk.stop();

    const again = await start('link', {}, undefined, true);
    expect(again.secret()).toBe(fourth);
    await again.desk.stop();
  });

  it('confirms what each window picked, not what was picked last', async () => {
    const picks: { save?: string, open?: string } = {};
    const { desk } = await start('two windows', picks);
    await desk.create({ name: 'First', dmName: 'Sam' });
    const save = async (name: string): Promise<void> => {
      picks.save = join(root, `${name}.backup`);
      await desk.backupNow();
    };
    const pick = async (name: string): Promise<string | undefined> => {
      picks.open = join(root, `${name}.backup`);
      return (await desk.pickBackup())?.id;
    };
    await save('empty');
    await desk.submit('addMember', { person: ALICE, name: 'Alice' });
    await vi.waitFor(() => expect(desk.snapshot().outbox.every((e) => e.status === 'accepted')).toBe(true));
    await save('with Alice');
    const [mine] = [await pick('with Alice'), await pick('empty')];
    await desk.restoreBackup(mine);
    await vi.waitFor(() => {
      const { view } = desk.snapshot();
      expect(view?.kind === 'dm' && view.state.members[ALICE]?.name).toBe('Alice');
    });
    await expect(desk.restoreBackup(mine)).rejects.toThrow('no backup was picked');
    await desk.stop();
  });

  it('makes one change at a time, once for each operation, also after a new start', async () => {
    const file = join(root, 'once.backup');
    const first = await start('once', { save: file, open: file }, undefined, true);
    await first.desk.create({ name: 'The Keep', dmName: 'Sam' });
    await first.desk.backupNow();
    const picked = (await first.desk.pickBackup())?.id;
    const [linkOp, restoreOp] = [`${'L'.repeat(21)}A`, `${'R'.repeat(21)}A`];
    await first.desk.newInvitation(linkOp);
    const link = first.secret();
    await first.desk.newInvitation(linkOp);
    expect(first.secret()).toBe(link);
    await first.desk.stop();

    // The browser did not hear the answers of a process that ended.
    const second = await start('once', { save: file, open: file }, undefined, true);
    await second.desk.newInvitation(linkOp);
    expect(second.secret()).toBe(link);
    await expect(second.desk.restoreBackup(picked, restoreOp)).rejects.toThrow('no backup was picked');
    const again = (await second.desk.pickBackup())?.id;
    // Asked together, each waits for the one before.
    await Promise.all([second.desk.restoreBackup(again, restoreOp), second.desk.newInvitation(`${'N'.repeat(21)}A`)]);
    const { restored } = second.desk.snapshot();
    expect(restored).toMatch(/^[\w-]{22}$/);
    const after = second.secret();
    await second.desk.stop();

    const third = await start('once', {}, undefined, true);
    await third.desk.restoreBackup(again, restoreOp);
    await third.desk.newInvitation(linkOp);
    expect([third.desk.snapshot().restored, third.secret()]).toEqual([restored, after]);
    await third.desk.stop();
    await expect(third.desk.newInvitation()).rejects.toThrow('closing');
  });

  it('refuses after a restore what was given before it', async () => {
    const file = join(root, 'before.backup');
    const { desk } = await start('before', { save: file, open: file });
    await desk.create({ name: 'The Keep', dmName: 'Sam' });
    const shown = (): { campaign: string, base: LogPoint, restored: string | null } => {
      const { campaign, view, restored } = desk.snapshot();
      if (!campaign || !view?.at) throw new Error('not open');
      return { campaign: campaign.id, base: view.at, restored };
    };
    const before = shown();
    await desk.backupNow();
    await desk.restoreBackup((await desk.pickBackup())?.id);
    await vi.waitFor(() => expect(desk.snapshot().view).not.toBeNull());
    expect(shown().campaign).toBe(before.campaign);
    await expect(desk.submit('renameCampaign', { name: 'Old' }, { ...before, nonce: 'A'.repeat(22) })).rejects.toThrow('the campaign was replaced');
    await desk.submit('renameCampaign', { name: 'New' }, { ...shown(), nonce: `${'B'.repeat(21)}A` });
    await desk.stop();
  });

  it('adds and removes a pack once, also when the process ended before the answer', async () => {
    const file = join(root, 'extra.json');
    const added = { kind: 'pack', format: 1, id: 'extra', version: '1.0.0', title: { en: 'Extra' }, licence: 'private', visibility: 'dm', languages: ['en'], entries: {} };
    writeFileSync(file, JSON.stringify(added));
    const first = await start('pack once', { open: file });
    await first.desk.create({ name: 'The Keep', dmName: 'Sam' });
    const pick = async (desk: Desk): Promise<string> => {
      const picked = await desk.pickPack();
      if (picked?.problem !== null) throw new Error(JSON.stringify(picked));
      return picked.id;
    };
    const [mine, other] = [await pick(first.desk), await pick(first.desk)];
    const [adding, removing] = [`${'P'.repeat(21)}A`, `${'Q'.repeat(21)}A`];
    await first.desk.addPack(mine, adding);
    // Checked against the packs of before.
    await expect(first.desk.addPack(other)).rejects.toThrow('pick it again');
    await first.desk.stop();

    const second = await start('pack once');
    await second.desk.addPack(mine, adding);
    const extra = (desk: Desk): boolean => desk.snapshot().packs.some((p) => p.id === 'extra');
    expect(extra(second.desk)).toBe(true);
    await expect(second.desk.removePack('extra', removing)).resolves.toBeNull();
    expect(extra(second.desk)).toBe(false);
    await second.desk.stop();

    const third = await start('pack once');
    await expect(third.desk.removePack('extra', removing)).resolves.toBeNull();
    await expect(third.desk.removePack('extra')).rejects.toThrow('no such pack');
    await third.desk.stop();
  });

  it('shows no half state while the table opens again, whenever it is asked', async () => {
    const file = join(root, 'shown.json');
    const saved = join(root, 'shown.twentide');
    writeFileSync(file, JSON.stringify({ kind: 'pack', format: 1, id: 'shown', version: '1.0.0', title: { en: 'Shown' }, licence: 'private', visibility: 'dm', languages: ['en'], entries: {} }));
    const picks = { open: file, save: saved };
    const { desk, lan } = await start('shown', picks);
    await desk.create({ name: 'The Keep', dmName: 'Sam' });
    const seen: string[] = [];
    const look = (): void => {
      const { phase, view, campaign } = desk.snapshot();
      seen.push(`${phase} ${view !== null} ${campaign?.name}`);
    };
    const [open, close] = [lan.open.bind(lan), lan.close.bind(lan)];
    lan.open = (host, changed) => {
      look();
      return open(host, changed);
    };
    lan.close = () => {
      look();
      return close();
    };
    const pack = await desk.pickPack();
    await desk.addPack(pack?.problem === null ? pack.id : '');
    await desk.removePack('shown');
    await desk.backupNow();
    picks.open = saved;
    await desk.restoreBackup((await desk.pickBackup())?.id);
    // Closed and opened by each of the three.
    expect(seen).toEqual(Array<string>(6).fill('open true The Keep'));
    await desk.stop();
  });

  it('on the local network keeps the QR when a member is removed', async () => {
    const { desk, secret } = await start('qr');
    await desk.create({ name: 'The Keep', dmName: 'Sam' });
    const before = secret();
    await desk.submit('addMember', { person: ALICE, name: 'Alice' });
    await desk.submit('removeMember', { person: ALICE });
    await vi.waitFor(() => expect(desk.snapshot().outbox.every((e) => e.status === 'accepted')).toBe(true));
    expect(secret()).toBe(before);
    await desk.stop();
  });

  it('leaves nothing half open when the devices cannot reach the table, and opens when they can', async () => {
    const dir = join(root, 'unreachable');
    mkdirSync(dir, { recursive: true });
    let taken = true;
    let closed = 0;
    const reach: Reach = {
      open: async () => {
        if (taken) throw new Error('the port is taken');
      },
      close: async () => void closed++,
      joinUrls: ['http://192.168.1.2:8787/'],
      publicNetwork: false,
    };
    const noFiles = { pickPack: async () => null, pickBackup: async () => null, saveBackup: async () => null, pickBackupFolder: async () => null };
    const desk = new Desk({ dir, sealer: unsealed, packs, code: 'test', reach, files: noFiles, keepAwake: () => () => {}, changed: () => {} });
    await desk.start();
    await expect(desk.create({ name: 'The Keep', dmName: 'Sam' })).rejects.toThrow('the port is taken');
    expect([desk.isOpen, closed]).toEqual([false, 1]);
    await desk.stop();

    const again = new Desk({ dir, sealer: unsealed, packs, code: 'test', reach, files: noFiles, keepAwake: () => () => {}, changed: () => {} });
    await again.start();
    expect(again.snapshot()).toMatchObject({ phase: 'failed', failure: { detail: 'the port is taken' } });
    taken = false;
    await again.retry();
    expect(again.snapshot()).toMatchObject({ phase: 'open', joinUrls: ['http://192.168.1.2:8787/'] });
    await again.stop();
  });

  it('taken to a server, opens here again only when the DM says so or restores it', async () => {
    const save = join(root, 'to-server.twentide-backup');
    const picks: { save?: string, open?: string } = {};
    const first = await start('moved', picks);
    await first.desk.create({ name: 'Keep', dmName: 'Sam' });
    // Cancelled in the dialog, nothing happens.
    expect(await first.desk.moveOut()).toBe(false);
    expect(first.desk.snapshot().phase).toBe('open');
    picks.save = join(root, 'no such folder', 'x');
    await expect(first.desk.moveOut()).rejects.toThrow();
    expect(first.desk.snapshot()).toMatchObject({ phase: 'open', moved: null });
    picks.save = save;
    expect(await first.desk.moveOut()).toBe(true);
    expect(first.desk.snapshot()).toMatchObject({ phase: 'moved', moved: { name: 'Keep' }, campaign: null });
    expect([first.desk.isOpen, first.awake()]).toEqual([false, 0]);
    await first.desk.stop();

    const second = await start('moved', { open: save }, first.dir);
    expect(second.desk.snapshot().phase).toBe('moved');
    await second.desk.openHere();
    expect(second.desk.snapshot()).toMatchObject({ phase: 'open', moved: null, campaign: { name: 'Keep' } });
    await expect(second.desk.openHere()).rejects.toThrow('not taken elsewhere');
    picks.save = save;
    await second.desk.stop();

    // The backup carries no mark, and restoring one takes it away.
    const third = await start('moved', { save, open: save }, first.dir);
    expect(third.desk.snapshot().phase).toBe('open');
    await third.desk.moveOut();
    const picked = await third.desk.pickBackup();
    await third.desk.restoreBackup(picked?.id);
    expect(third.desk.snapshot()).toMatchObject({ phase: 'open', moved: null });
    await third.desk.stop();
    const fourth = await start('moved', {}, first.dir);
    expect(fourth.desk.snapshot().phase).toBe('open');
    await fourth.desk.stop();
  });

  it('says a database it cannot read is damaged', async () => {
    const dir = join(root, 'damaged');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'campaign.db'), 'not a database, though long enough to be taken for a broken one');
    const { desk } = await start('damaged');
    expect(desk.snapshot().phase).toBe('damaged');
    await desk.stop();
  });
});
