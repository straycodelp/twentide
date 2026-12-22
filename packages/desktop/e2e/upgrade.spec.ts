// An update as a DM does it: an earlier program creates a campaign and a phone joins it, then this one opens the same
// data folder. Run by `npm run upgrade -- <commit>`, which builds the earlier program.
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Page } from '@playwright/test';
import type { DeskBridge } from '../src/bridge.ts';
import { expect, launch, openPlayer, openSection, test } from './app.ts';

declare const window: { readonly twentide: DeskBridge };

const OLD = process.env['TWENTIDE_OLD'];
const DEVICE = 'persist:alice';
const CHARACTER = 'chr_upgrade-test-00000000';
const DAMAGE = 3;

/** The same port for both programs: a phone keeps what it knows by the table's address. */
async function freePort(): Promise<string> {
  const server = createServer();
  await new Promise<void>((done) => void server.listen(0, () => done()));
  const { port } = server.address() as AddressInfo;
  await new Promise((done) => void server.close(done));
  return String(port);
}

/** The format of the last fact stored by a closed program. */
function savedAt(data: string): number {
  const database = new DatabaseSync(join(data, 'campaigns', 'campaign.db'), { readOnly: true });
  try {
    return (JSON.parse((database.prepare('SELECT body FROM facts ORDER BY id DESC LIMIT 1').get() as { body: string }).body) as { sv: number }).sv;
  } finally {
    database.close();
  }
}

async function send(dm: Page, type: string, args: Record<string, unknown>): Promise<void> {
  const key = await dm.evaluate(([t, a]) => window.twentide.submit(t as string, a as Record<string, unknown>), [type, args] as const);
  await expect.poll(() => dm.evaluate(async (k) => (await window.twentide.snapshot()).outbox.find((i) => i.command === k)?.status, key)).toBe('accepted');
}

const characterOf = (dm: Page): Promise<{ name: string, hp: unknown } | null> =>
  dm.evaluate(async (id) => {
    const view = (await window.twentide.snapshot()).view;
    const character = view?.kind === 'dm' ? view.state.characters[id] : undefined;
    return character ? { name: character.name, hp: (character as unknown as { hp: unknown }).hp } : null;
  }, CHARACTER);

test('upgrade: a campaign of an earlier program opens in this one, with its character, its undo and its phone', async () => {
  test.skip(!OLD, 'run with `npm run upgrade -- <commit>`');
  test.setTimeout(180_000);
  const data = await mkdtemp(join(tmpdir(), 'twentide-upgrade-'));
  const port = await freePort();
  let app = await launch(data, port, join(OLD ?? '', 'packages', 'desktop'));
  try {
    let dm = await app.firstWindow();
    await dm.waitForSelector('form');
    await dm.evaluate(() => window.twentide.create({ name: 'La Rocca', dmName: 'Sam' }));
    await openSection(dm, /Giocatori|Players/);
    let phone = await openPlayer({ app }, (await dm.locator('img.qr').getAttribute('data-url')) ?? '', DEVICE);
    await phone.getByLabel(/Il tuo nome|Your name/).fill('Alice');
    await phone.getByRole('button', { name: /Chiedi di entrare|Ask to join/ }).click();
    await dm.getByRole('button', { name: /Ammetti|Admit/ }).click();
    await expect(phone.locator('.shell')).toBeVisible();

    await send(dm, 'createCharacter', {
      id: CHARACTER, name: 'Vex', species: 'srd52:species/human', background: 'srd52:background/soldier',
      abilities: { str: 15, dex: 13, con: 14, int: 10, wis: 12, cha: 8 }, class: 'srd52:class/fighter', hp: 'average',
    });
    const alice = await dm.evaluate(async () => {
      const view = (await window.twentide.snapshot()).view;
      return view?.kind === 'dm' ? Object.entries(view.state.members).find(([, m]) => (m as { name: string }).name === 'Alice')?.[0] : undefined;
    });
    await send(dm, 'assignCharacter', { character: CHARACTER, person: alice });
    await send(dm, 'applyDamage', { character: CHARACTER, amount: DAMAGE });
    await expect(phone.getByText('Vex').first()).toBeVisible();
    const before = await characterOf(dm);
    await app.close();
    const oldFormat = savedAt(data);

    app = await launch(data, port);
    dm = await app.firstWindow();
    await expect(dm.locator('.shell')).toBeVisible();
    await expect.poll(() => characterOf(dm)).toEqual(before);

    // The phone knows the table: it opens the new build and is in, with nobody to admit it.
    await openSection(dm, /Giocatori|Players/);
    phone = await openPlayer({ app }, (await dm.locator('img.qr').getAttribute('data-url')) ?? '', DEVICE);
    await expect(phone.getByText('Vex').first()).toBeVisible();
    await expect(dm.getByRole('button', { name: /Ammetti|Admit/ })).toHaveCount(0);

    // What was done before the update can still be undone.
    const damage = await dm.evaluate(async () => (await window.twentide.history()).findLast((e) => e.type === 'applyDamage')?.command);
    await send(dm, 'undo', { command: damage });
    await expect.poll(() => characterOf(dm)).not.toEqual(before);
    await app.close();

    const newFormat = savedAt(data);
    const copies = (await readdir(join(data, 'campaigns'))).filter((name) => name.startsWith('before-update_'));
    console.log(`format ${oldFormat} -> ${newFormat}, copies before the update: ${copies.length}`);
    expect(copies).toHaveLength(newFormat > oldFormat ? 1 : 0);
  } finally {
    await app.close().catch(() => {});
    await rm(data, { recursive: true, force: true, maxRetries: 5 });
  }
});
