// The program around an update: closed from outside before its files are replaced, and a campaign that does not open.
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import electronPath from 'electron';
import { SOURCE_URL } from '../../server/src/bridge.ts';
import { expect, launch, openSection, test } from './app.ts';

const DESKTOP = join(import.meta.dirname, '..');

/** Rewrites the record of the campaign in a closed program's database; returns what it was. */
function writeRecord(data: string, change: (record: string) => string): string {
  const database = new DatabaseSync(join(data, 'campaigns', 'campaign.db'));
  try {
    const before = (database.prepare("SELECT value FROM kv WHERE key = 'campaign'").get() as { value: string }).value;
    database.prepare("UPDATE kv SET value = ? WHERE key = 'campaign'").run(change(before));
    return before;
  } finally {
    database.close();
  }
}

test('lifecycle: the program says its version, closes on --quit and offers to try again a campaign that did not open', async () => {
  test.setTimeout(120_000);
  const data = await mkdtemp(join(tmpdir(), 'twentide-e2e-'));
  const { version } = JSON.parse(await readFile(join(DESKTOP, 'package.json'), 'utf8')) as { version: string };
  let app = await launch(data);
  try {
    let page = await app.firstWindow();
    await page.waitForSelector('form');
    const inputs = page.locator('form input');
    await inputs.nth(0).fill('La Rocca');
    await inputs.nth(1).fill('Sam');
    await page.locator('button[type=submit]').click();
    await openSection(page, /Impostazioni app|App settings/);
    await expect(page.getByText(new RegExp(`(Version|Versione) ${version.replaceAll('.', '\\.')}`))).toBeVisible();

    // The source opens in the browser, no other address does, and the licence is read here.
    await app.evaluate(({ shell }) => {
      const opened: string[] = [];
      Object.assign(globalThis, { opened });
      shell.openExternal = async (url) => void opened.push(url);
    });
    await page.getByRole('link', { name: /Codice sorgente|Source code/ }).click();
    await page.evaluate(() => void window.open('https://example.com/'));
    await expect.poll(() => app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened)).toEqual([SOURCE_URL]);
    expect(app.windows()).toHaveLength(1);
    await page.screenshot({ path: join(import.meta.dirname, 'shots', 'lifecycle-credits.png') });
    await page.getByRole('button', { name: /Testo della licenza|Text of the licence/ }).click();
    await expect(page.getByRole('dialog')).toContainText('GNU AFFERO GENERAL PUBLIC LICENSE');
    await page.screenshot({ path: join(import.meta.dirname, 'shots', 'lifecycle-licence.png') });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    const closed = app.waitForEvent('close');
    await promisify(execFile)(electronPath as unknown as string, ['.', '--quit', `--user-data-dir=${data}`], { cwd: DESKTOP });
    await closed;

    const record = writeRecord(data, (value) => JSON.stringify({ ...JSON.parse(value) as object, keys: undefined }));
    app = await launch(data);
    page = await app.firstWindow();
    await expect(page.getByRole('heading', { name: /La campagna non si è aperta|The campaign did not open/ })).toBeVisible();
    await expect(page.getByText(join(data, 'campaigns'))).toBeVisible();
    await page.screenshot({ path: join(import.meta.dirname, 'shots', 'lifecycle-failed.png') });

    // What stood in the way is gone: the same campaign opens, without starting the program again.
    await app.evaluate((_electron, [path, value]) => {
      const { DatabaseSync: Database } = process.getBuiltinModule('node:sqlite');
      const database = new Database(path ?? '');
      database.prepare("UPDATE kv SET value = ? WHERE key = 'campaign'").run(value ?? '');
      database.close();
    }, [join(data, 'campaigns', 'campaign.db'), record]);
    await page.getByRole('button', { name: /Riprova|Try again/ }).click();
    await expect(page.locator('.shell')).toContainText('La Rocca');
  } finally {
    await app.close();
    await rm(data, { recursive: true, force: true, maxRetries: 5 });
  }
});
