// A pack the DM adds from a file: what is refused, and the table that opens with it.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { commandKey, srdEngine, TableClient, type OutboxEntry } from '@twentide/core';
import { packBytes, packHashOfBytes, parseAnyPack } from '@twentide/core/packs';
import { createCampaign, Host, openDm, SqliteStorage, startCampaign, systemClock, systemRandom, unsealed, type PackFile, type PackProblem } from '../src/index.ts';
import { packReport } from '../src/check-pack.ts';
import { aboutOf, addedPacks, checkPackFile, idleNames, keepPack, satisfies } from '../src/packs.ts';
import { factsOf } from '../../core/test/facts.ts';

const srd = JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json', import.meta.url), 'utf8')) as { id: string, visibility: string };
const builtIn: PackFile[] = [{ id: srd.id, visibility: srd.visibility, json: srd }];
const dir = mkdtempSync(join(tmpdir(), 'twentide-packs-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const species = (slug: string): object => ({ kind: 'species', text: { it: { name: slug } }, data: {} });
const homebrew = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  kind: 'pack',
  format: 1,
  id: 'table',
  version: '1.0.0',
  title: { en: 'Table pack' },
  licence: 'private',
  visibility: 'players',
  languages: ['it'],
  requires: [{ id: 'srd52', version: '5.2.1' }],
  entries: { 'table:species/mothfolk': species('Falene') },
  ...over,
});

const ENGINE = { name: 'srd-rules-engine', format: '1' };

let files = 0;
function write(content: unknown): string {
  const path = join(dir, `${++files}.twentide.json`);
  writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content));
  return path;
}

const open = (storage: SqliteStorage) =>
  Host.open({ storage, clock: systemClock, random: systemRandom, packs: builtIn, sealer: unsealed, code: 'test' });

async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (check()) return;
    await new Promise((done) => setTimeout(done, 10));
  }
  throw new Error(`timed out waiting for ${what}`);
}

async function started(name: string) {
  const storage = new SqliteStorage(join(dir, `${name}.db`));
  await createCampaign(storage, { name, random: systemRandom, now: new Date('2026-12-18T20:00:00Z'), sealer: unsealed });
  const host = await open(storage);
  const dm = await openDm(host, { storage, clock: systemClock, random: systemRandom });
  await until(() => dm.view !== null, 'the DM view');
  await startCampaign(dm, host, 'Sam');
  await until(() => dm.state.outbox.every((e) => e.result), 'createCampaign');
  return { storage, host, dm };
}

async function outcome(client: TableClient, type: string, args: Record<string, unknown>): Promise<OutboxEntry> {
  const key = commandKey(await client.submit(type, args));
  const find = () => client.state.outbox.find((e) => commandKey(e.command) === key);
  await until(() => find()?.result !== undefined, type);
  return find() as OutboxEntry;
}

const campaignPacks = (dm: TableClient): Readonly<Record<string, string>> => (dm.view?.kind === 'dm' ? dm.view.state.campaign.packs : {});

describe('a pack from a file', () => {
  it('is refused when it cannot be used, and nothing is kept', async () => {
    const { storage, host, dm } = await started('Refusals');
    const refused = async (content: unknown, problem: PackProblem): Promise<void> => {
      await expect(host.checkPack(write(content))).rejects.toMatchObject({ problem });
    };
    await refused('not json', 'notPack');
    await refused({ ...homebrew(), extra: true }, 'notPack');
    await refused(homebrew({ id: 'srd52', entries: {} }), 'builtIn');
    await refused(homebrew({ requires: [{ id: 'other', version: '1.0.0' }] }), 'requires');
    await refused(homebrew({ requires: [{ id: 'srd52', version: '5.2.2' }] }), 'requires');
    // Rules need a pack that declares the engine, and add to an entry without changing what it has.
    await refused(homebrew({ extends: { 'srd52:species/elf': { data: { speed: 90 } } } }), 'unsupported');
    await refused(homebrew({ engine: ENGINE, extends: { 'srd52:species/elf': { data: { speed: 90 } } } }), 'mistakes');
    await refused(homebrew({ engine: ENGINE, extends: { 'srd52:species/nobody': { data: { speed: 90 } } } }), 'mistakes');
    await refused(homebrew({ format: 3 }), 'unsupported');
    await refused(homebrew({ kind: 'export', format: 3 }), 'notPack');
    // Format 2: a field nobody knows, and a name that leads nowhere.
    const trait = (effect: object): object => homebrew({ format: 2, entries: { 'table:trait/x': { kind: 'trait', text: {}, data: {}, effects: [effect] } } });
    await refused(trait({ type: 'modifier', target: 'ac', value: 1, wen: 'heavyArmor' }), 'notPack');
    await refused(trait({ type: 'conditionImmunity', condition: 'sleepy' }), 'mistakes');
    await expect(host.checkPack(join(dir, 'missing.json'))).rejects.toMatchObject({ problem: 'file' });
    await expect(host.checkPack(dir)).rejects.toMatchObject({ problem: 'file' });
    expect(await addedPacks(storage, builtIn)).toEqual({ files: [], unreadable: [] });
    await dm.close();
    await host.stop();
    storage.close();
  });

  it('is pinned by the next epoch and loaded at every opening', async () => {
    const first = await started('Adding');
    const checked = await first.host.checkPack(write(homebrew()));
    expect(checked.replaces).toBeNull();
    const args = await first.host.keepPack(checked);
    expect((await outcome(first.dm, 'setPacks', args)).result?.status).toBe('accepted');
    await first.dm.close();
    await first.host.stop();

    const host = await open(first.storage);
    expect(host.packs['table']).toBe(checked.hash);
    expect(host.files.map((f) => f.id)).toEqual(['srd52', 'table']);
    const dm = await openDm(host, { storage: first.storage, clock: systemClock, random: systemRandom });
    await until(() => campaignPacks(dm)['table'] === checked.hash, 'the pinned pack');
    const start = await factsOf(first.storage);
    expect(start.findLast((f) => f.system?.type === 'epochStart')?.system).toMatchObject({ packs: { table: checked.hash } });

    await expect(host.checkPack(write(homebrew()))).rejects.toMatchObject({ problem: 'same' });
    await expect(host.checkPack(write(homebrew({ version: '1.1.0', entries: { 'table:species/newts': species('Tritoni') } })))).rejects.toMatchObject({ problem: 'dropsIds' });
    const next = await host.checkPack(write(homebrew({ version: '1.1.0', entries: { 'table:species/newts': species('Tritoni') }, aliases: { 'table:species/mothfolk': 'table:species/newts' } })));
    expect(next.replaces).toBe('1.0.0');
    await dm.close();
    await host.stop();
    first.storage.close();
  });

  it('is removed while nothing uses it, and not while something does', async () => {
    const first = await started('Removing');
    await outcome(first.dm, 'setPacks', await first.host.keepPack(await first.host.checkPack(write(homebrew()))));
    await first.dm.close();
    await first.host.stop();

    const host = await open(first.storage);
    const dm = await openDm(host, { storage: first.storage, clock: systemClock, random: systemRandom });
    await until(() => campaignPacks(dm)['table'] !== undefined, 'the added pack');
    expect(() => host.withoutPack('srd52')).toThrow('builtIn');
    const character = 'chr_AAAAAAAAAAAAAAAAAAAAAA';
    const abilities = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
    const made = await outcome(dm, 'createCharacter', { id: character, name: 'Moth', species: 'table:species/mothfolk', background: null, abilities, class: 'srd52:class/fighter', hp: 'average' });
    expect(made.result?.status).toBe('accepted');
    expect((await outcome(dm, 'setPacks', host.withoutPack('table'))).result?.reasons?.[0]?.code).toBe('packInUse');
    await outcome(dm, 'setSpecies', { character, species: 'srd52:species/elf' });
    expect((await outcome(dm, 'setPacks', host.withoutPack('table'))).result?.status).toBe('accepted');
    await host.dropPack('table');
    await dm.close();
    await host.stop();

    const again = await open(first.storage);
    expect(Object.keys(again.packs)).toEqual(['srd52']);
    await again.stop();
    first.storage.close();
  });

  it('says who wrote it, and which entries have an effect that does not count yet', async () => {
    const idle = { effects: [{ type: 'selfHeal', dice: '1d6' }] };
    const path = write(homebrew({
      format: 2, languages: ['es'], authors: ['Sam'], url: 'https://example.com/table', description: { es: 'Cosas' },
      entries: { 'table:trait/x': { kind: 'trait', text: { es: { name: 'Vista' } }, data: {}, ...idle } }, extends: { 'srd52:species/elf': idle },
    }));
    const { pack } = await checkPackFile(path, builtIn, new Set(['srd52']));
    expect(aboutOf(pack)).toEqual({ authors: ['Sam'], url: 'https://example.com/table', description: { es: 'Cosas' } });
    expect(idleNames(pack, builtIn)).toEqual([{ es: 'Vista' }, expect.objectContaining({ en: 'Elf' })]);
    expect(aboutOf(parseAnyPack(homebrew()))).toEqual({ authors: [], url: null, description: {} });
  });

  it('names as many mistakes as asked', async () => {
    const trait = (id: string) => ({ kind: 'trait', text: {}, data: {}, effects: [{ type: 'trait', id }] });
    const path = write(homebrew({ format: 2, entries: Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`table:trait/t${i}`, trait(`table:trait/none${i}`)])) }));
    const named = async (shown?: number) => {
      const error = await checkPackFile(path, builtIn, new Set(['srd52']), shown).catch((e: unknown) => e);
      return (error as { readonly detail: string }).detail.split('; ').length;
    };
    expect(await named()).toBe(5);
    expect(await named(Infinity)).toBe(8);
  });

  it('asks for a version at least as late as the one required', () => {
    expect(satisfies('5.2.1-twentide.4', '5.2.1')).toBe(true);
    expect(satisfies('5.2.1-twentide.4', '5.2.1-twentide.2')).toBe(true);
    expect(satisfies('5.2.1', '5.2.1-twentide.2')).toBe(false);
    expect(satisfies('5.2.1-twentide.17', '5.2.1-twentide.17')).toBe(true);
    expect(satisfies('1.10.0', '1.9.0')).toBe(true);
    expect(satisfies('1.0.0', '1.0.1')).toBe(false);
  });

  it('reports a stored pack it can no longer read, and opens without it', async () => {
    const { storage, host, dm } = await started('Lost');
    const checked = await host.checkPack(write(homebrew()));
    await host.keepPack(checked);
    await storage.putPack(checked.hash, new TextEncoder().encode('{}'));
    await dm.close();
    await host.stop();
    const again = await open(storage);
    expect(again.unreadable).toEqual(['table']);
    expect(Object.keys(again.packs)).toEqual(['srd52']);
    await again.stop();
    storage.close();
  });

  it('gives rules to an entry of a text-only pack it requires', async () => {
    const text: PackFile = { id: 'table', visibility: 'players', json: homebrew() };
    const rules = homebrew({
      id: 'rules',
      engine: ENGINE,
      requires: [{ id: 'table', version: '1.0.0' }],
      entries: {},
      extends: { 'table:species/mothfolk': { data: { size: 'small', speed: 25 }, rules: { effects: [{ type: 'trait', id: 'srd52:trait/darkvision-60' }] } } },
    });
    const checked = await checkPackFile(write(rules), [...builtIn, text], new Set(['srd52']));
    const packs = srdEngine.loadPacks([srd, homebrew(), checked.file.json]);
    const moth = srdEngine.derive(
      { id: 'c', species: 'table:species/mothfolk', background: null, abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, classes: [{ class: 'srd52:class/fighter', subclass: null, levels: 1, hpRolls: [10] }] },
      packs,
    );
    expect(moth).toMatchObject({ speed: 25, size: 'small', senses: { darkvision: 60 } });
    // Without the pack it extends, the rules have nothing to apply to.
    await expect(checkPackFile(write(rules), builtIn, new Set(['srd52']))).rejects.toMatchObject({ problem: 'requires' });
  });

  it('loads stored packs after the packs they require, whatever their ids', async () => {
    const storage = new SqliteStorage(join(dir, 'order.db'));
    const text = await checkPackFile(write(homebrew()), builtIn, new Set(['srd52']));
    const rules = homebrew({
      id: 'rules',
      engine: ENGINE,
      requires: [{ id: 'table', version: '1.0.0' }],
      entries: {},
      extends: { 'table:species/mothfolk': { data: { speed: 25 } } },
    });
    const first = await checkPackFile(write(rules), [...builtIn, text.file], new Set(['srd52']));
    await keepPack(storage, text);
    await keepPack(storage, first);
    const { files, unreadable } = await addedPacks(storage, builtIn);
    expect(unreadable).toEqual([]);
    expect(files.map((f) => f.id)).toEqual(['rules', 'table']);
    storage.close();
  });

  it('opens without what an accepted pack names and another pack no longer has, and says so', async () => {
    const { storage, host, dm } = await started('Skipped');
    const moth = { kind: 'species', text: { it: { name: 'Falene' } }, data: { speed: 25 }, effects: [{ type: 'trait', id: 'srd52:trait/brave' }, { type: 'trait', id: 'srd52:trait/darkvision-60' }] };
    await host.keepPack(await host.checkPack(write(homebrew({ format: 2, entries: { 'table:species/mothfolk': moth } }))));
    await dm.close();
    await host.stop();
    const { 'srd52:trait/brave': _gone, ...entries } = (srd as unknown as { entries: Record<string, unknown> }).entries;
    const again = await Host.open({ storage, clock: systemClock, random: systemRandom, packs: [{ ...builtIn[0] as PackFile, json: { ...srd, entries } }], sealer: unsealed, code: 'test' });
    expect(again.unreadable).toEqual([]);
    expect(again.skipped).toContainEqual({ pack: 'table', entry: 'table:species/mothfolk', problem: 'missing', what: 'srd52:trait/brave' });
    await again.stop();
    storage.close();
  });

  it('leaves out only the pack the others cannot load with', async () => {
    const storage = new SqliteStorage(join(dir, 'together.db'));
    const text = await checkPackFile(write(homebrew()), builtIn, new Set(['srd52']));
    const pack = parseAnyPack(homebrew({
      id: 'rules', engine: ENGINE, requires: [{ id: 'table', version: '1.0.0' }], entries: {},
      extends: { 'table:species/mothfolk': { rules: { effects: [{ type: 'nonsense' }] } } },
    }));
    const bytes = packBytes(pack);
    await keepPack(storage, text);
    await keepPack(storage, { file: { id: 'rules', visibility: 'players', json: pack }, pack, bytes, hash: packHashOfBytes(bytes), replaces: null });
    const { files, unreadable } = await addedPacks(storage, builtIn);
    expect(files.map((f) => f.id)).toEqual(['table']);
    expect(unreadable).toEqual(['rules']);
    storage.close();
  });

  it('serves a text-only entry to the engine as one it does not compute', () => {
    const packs = srdEngine.loadPacks([homebrew(), srd]);
    expect(packs.resolve('table:species/mothfolk')).toBe('table:species/mothfolk');
  });
});


describe('the report on a pack file', () => {
  const trait = (effect: object) => ({ kind: 'trait', text: { en: { name: 'Sight' } }, data: {}, effects: [effect] });
  const two = (effect: object, over: object = {}) => write(homebrew({ format: 2, languages: ['en'], entries: { 'table:trait/a': trait(effect) }, ...over }));

  it('says it is right, and what does not count yet', async () => {
    const report = await packReport(two({ type: 'selfHeal', dice: '1d6' }), [], builtIn);
    expect(report.ok).toBe(true);
    expect(report.lines.join()).toMatch(/table 1\.0\.0: no mistakes.*Sight/);
  });

  it('names the mistakes, with the packs it requires beside it', async () => {
    const path = two({ type: 'trait', id: 'more:trait/none' }, { requires: [{ id: 'more', version: '1.0.0' }] });
    expect(await packReport(path, [], builtIn)).toMatchObject({ ok: false, lines: [expect.stringContaining('requires'), '  more 1.0.0'] });
    const more = write(homebrew({ format: 2, id: 'more', entries: {} }));
    expect(await packReport(path, [more], builtIn)).toMatchObject({ ok: false, lines: [expect.stringContaining('mistakes'), expect.stringContaining('more:trait/none')] });
  });
});
