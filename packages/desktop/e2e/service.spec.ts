// One browser at two campaigns of one server, each at its own address.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { bundle } from '../../server/scripts/bundle.ts';
import { either, expect, openPlayer, test } from './app.ts';

const here = import.meta.dirname;
const PACK = join(here, '../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json');
const APP = join(here, '../../app/dist');

async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, 'close');
  return port;
}

/** The links to two campaigns of a service, and what stops it. */
async function startService(): Promise<{ readonly links: readonly [string, string], readonly stop: () => Promise<void> }> {
  const root = await mkdtemp(join(tmpdir(), 'twentide-service-e2e-'));
  const [data, worker, run] = ['data', 'worker.mjs', 'run.mjs'].map((name) => join(root, name)) as [string, string, string];
  await mkdir(data);
  await Promise.all([bundle(join(here, 'service/worker.ts'), worker), bundle(join(here, 'service/run.ts'), run)]);
  const port = String(await freePort());
  const child = spawn(process.execPath, [run, data, worker, PACK, APP, port, `http://127.0.0.1:${port}`], { stdio: ['pipe', 'pipe', 'inherit'] });
  const gone = once(child, 'exit');
  const [line] = (await Promise.race([once(child.stdout, 'data'), gone.then(() => Promise.reject(new Error('the service ended')))])) as [Buffer];
  return {
    links: JSON.parse(line.toString()) as [string, string],
    stop: async () => {
      child.stdin.end();
      await gone;
      await rm(root, { recursive: true, force: true });
    },
  };
}

const sheet = (page: Page) => page.locator('.sheet-head');

test('service: one browser plays in two campaigns of one address', async ({ program }) => {
  const { links, stop } = await startService();
  try {
    const keep = await openPlayer(program, links[0]);
    await keep.getByLabel(/Il tuo nome|Your name/).fill('Alice');
    await keep.getByRole('button', { name: /Chiedi di entrare|Ask to join/ }).click();
    await expect(sheet(keep)).toContainText('Alice of The Keep');

    // The name given at the first table is proposed at the second.
    const marsh = await openPlayer(program, links[1]);
    await expect(marsh.getByLabel(/Il tuo nome|Your name/)).toHaveValue('Alice');
    await marsh.getByRole('button', { name: /Chiedi di entrare|Ask to join/ }).click();
    await expect(sheet(marsh)).toContainText('Alice of The Marsh');

    // The first is still at its table, and what happens there stays there.
    const hp = (page: Page) => sheet(page).locator('.explain-button').first();
    const whole = await hp(marsh).innerText();
    await keep.getByRole('button', { name: either('Damage', 'Danno') }).click();
    await keep.getByRole('dialog').getByLabel(either('Amount', 'Quantità')).fill('3');
    await keep.getByRole('dialog').getByRole('button', { name: either('Apply', 'Applica') }).click();
    await expect(hp(keep)).not.toHaveText(whole, { useInnerText: true });
    await expect(hp(marsh)).toHaveText(whole, { useInnerText: true });

    // Loaded again without the link, each page finds its own campaign.
    for (const [page, name] of [[keep, 'The Keep'], [marsh, 'The Marsh']] as const) {
      expect(page.url()).not.toContain('#');
      await page.reload();
      await expect(sheet(page)).toContainText(`Alice of ${name}`);
      await expect(page.locator('.connection')).toHaveCount(0);
    }

    // A second tab of one campaign takes its place, and leaves the other campaign alone.
    const again = await openPlayer(program, keep.url());
    await expect(sheet(again)).toContainText('Alice of The Keep');
    await expect(keep.getByRole('button', { name: either('Continue here', 'Continua qui') })).toBeVisible();
    await expect(sheet(marsh)).toBeVisible();
  } finally {
    await stop();
  }
});
