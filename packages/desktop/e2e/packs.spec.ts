// The DM adds a pack from a file while a phone is at the table: the phone gets it.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { campaignWithCharacter, either, expect, openPlayer, openSection, pickPack, test } from './app.ts';

const pack = {
  kind: 'pack',
  format: 2,
  id: 'table',
  version: '1.0.0',
  title: { en: 'Table pack', it: 'Pacchetto del tavolo' },
  authors: ['Sam', 'Alice'],
  url: 'https://example.com/table-pack',
  description: { en: 'What our table made up.', it: 'Le invenzioni del nostro tavolo.' },
  licence: 'private',
  visibility: 'players',
  languages: ['it'],
  requires: [{ id: 'srd52', version: '5.2.1' }],
  entries: {
    'table:species/mothfolk': { kind: 'species', text: { it: { name: 'Falene' } }, data: { speed: 30 }, effects: [{ type: 'carryingCapacity', value: 2 }] },
  },
};

test('packs: the DM adds one from a file, and the phones receive it', async ({ program }) => {
  const { page: dm } = program;
  await campaignWithCharacter(program);
  const file = join(tmpdir(), `twentide-e2e-pack-${process.pid}.twentide.json`);
  writeFileSync(file, JSON.stringify(pack));

  await openSection(dm, either('Players', 'Giocatori'));
  const url = await dm.locator('img.qr').getAttribute('data-url');
  const player = await openPlayer(program, url ?? '');
  await player.getByLabel(/Il tuo nome|Your name/).fill('Alice');
  await player.getByRole('button', { name: /Chiedi di entrare|Ask to join/ }).click();
  await dm.getByRole('button', { name: /Ammetti|Admit/ }).click();
  await expect(player.locator('.shell')).toBeVisible();

  await openSection(dm, /^(Campaign settings|Impostazioni campagna|Campaign|Campagna)/);
  await dm.getByRole('tab', { name: either('Content', 'Contenuti') }).click();
  await pickPack(program, file);
  const confirm = dm.getByRole('alertdialog');
  await expect(confirm).toContainText('Sam, Alice');
  await confirm.locator('summary').click();
  await expect(confirm).toContainText('Falene');
  await program.shot('packs-confirm');
  await dm.getByRole('button', { name: either('Add', 'Aggiungi') }).click();
  await expect(dm.locator('li', { hasText: /Table pack|Pacchetto del tavolo/ })).toBeVisible();
  await program.shot('packs-added');

  // The phone comes back by itself to the reopened table and stores the new pack beside the SRD.
  const stored = () => player.evaluate(() => new Promise<number>((done) => {
    const opening = indexedDB.open('twentide');
    opening.addEventListener('success', () => {
      const keys = opening.result.transaction('kv').objectStore('kv').getAllKeys();
      keys.addEventListener('success', () => done(keys.result.filter((k) => String(k).startsWith('pack:')).length));
    });
  }));
  await expect.poll(stored, { timeout: 30_000 }).toBe(2);
  await openSection(dm, either('Characters', 'Personaggi'));
  await dm.locator('button', { hasText: 'Vex' }).first().click();
  await dm.getByRole('tab', { name: /Dettagli|Details/ }).click();
  await dm.getByLabel(/Giocato da|Played by/).selectOption({ label: 'Alice' });
  await expect(player.locator('.sheet-head')).toContainText('Vex');

  // The same file again is refused.
  await openSection(dm, /^(Campaign settings|Impostazioni campagna|Campaign|Campagna)/);
  await dm.getByRole('tab', { name: either('Content', 'Contenuti') }).click();
  await pickPack(program, file);
  await expect(dm.getByText(/already in the campaign|già nella campagna/)).toBeVisible();

  // Nothing uses it, so it goes.
  await dm.getByRole('button', { name: either('Remove', 'Togli') }).click();
  await program.shot('packs-remove');
  await dm.getByRole('alertdialog').getByRole('button', { name: either('Remove', 'Togli') }).click();
  await expect(dm.locator('li', { hasText: /Table pack|Pacchetto del tavolo/ })).toHaveCount(0);
});

test('packs: what an update of one takes from another is listed for the DM', async ({ program }) => {
  const { page: dm } = program;
  await campaignWithCharacter(program);
  const head = { kind: 'pack', format: 2, licence: 'private', visibility: 'players', languages: ['en'] };
  const trait = (effects: readonly object[]) => ({ kind: 'trait', text: { en: { name: 'Deep lungs' } }, data: {}, effects });
  const tide = (version: string, effects: readonly object[]) => ({ ...head, id: 'tide', version, title: { en: 'Tide' }, entries: { 'tide:trait/lungs': trait(effects) } });
  const diver = {
    ...head, id: 'diver', version: '1.0.0', title: { en: 'Divers' }, requires: [{ id: 'tide', version: '1.0.0' }],
    entries: { 'diver:trait/swim': { ...trait([{ type: 'when', requires: { flag: 'deep' }, effects: [{ type: 'modifier', target: 'speed', value: 10 }] }]), text: { en: { name: 'Fast swimmer' } } } },
  };
  const pick = async (content: object): Promise<void> => {
    const file = join(tmpdir(), `twentide-e2e-skip-${process.pid}.twentide.json`);
    writeFileSync(file, JSON.stringify(content));
    await pickPack(program, file);
  };
  const add = async (content: { readonly version: string, readonly title: { readonly en: string } }): Promise<void> => {
    await pick(content);
    await dm.getByRole('button', { name: either('Add', 'Aggiungi') }).click();
    await expect(dm.locator('li', { hasText: content.title.en }).filter({ hasText: content.version })).toBeVisible();
  };
  await openSection(dm, /^(Campaign settings|Impostazioni campagna|Campaign|Campagna)/);
  await dm.getByRole('tab', { name: either('Content', 'Contenuti') }).click();
  await add(tide('1.0.0', [{ type: 'flag', id: 'deep' }]));
  await pick({ ...diver, entries: { 'diver:trait/swim': trait([{ type: 'conditionImmunity', condition: 'sleepy' }]) } });
  await expect(dm.getByText(/nothing is called condition sleepy/)).toBeVisible();
  await program.shot('packs-mistakes');
  await add(diver);
  await expect(dm.locator('details')).toHaveCount(0);
  await add(tide('1.1.0', []));
  await dm.locator('summary').click();
  await expect(dm.locator('details li')).toContainText('Fast swimmer');
  await program.shot('packs-skipped');
});
