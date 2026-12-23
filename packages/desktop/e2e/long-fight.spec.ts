// A fight longer than the screen: what is used at every turn stays in sight.
import type { Locator } from '@playwright/test';
import { campaignWithCharacter, either, expect, goblinFight, openSection, openTargets, test } from './app.ts';

const FIGHTERS = 9;
/** A row on one line, with some room for the theme's type; on two it is over 100. */
const ONE_LINE = 80;

/** Whether nothing covers the middle of `part`, which is on screen. */
const uncovered = (part: Locator): Promise<boolean> =>
  part.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
  });

test('fight: with a long order the next turn, and whose turn it is, stay in sight', async ({ program }) => {
  await campaignWithCharacter(program);
  const { page } = program;
  await goblinFight(page, FIGHTERS);
  await openSection(page, either('Combat', 'Battaglia'));
  const rows = page.locator('.fighter');
  await expect(rows).toHaveCount(FIGHTERS);

  if ((page.viewportSize()?.width ?? 0) >= 1280) {
    for (const row of await rows.all()) expect((await row.boundingBox())?.height).toBeLessThan(ONE_LINE);
  }

  const next = page.getByRole('button', { name: either('Next turn', 'Turno successivo') });
  const head = page.locator('.fight-head');
  for (let turn = 2; turn <= FIGHTERS; turn++) {
    await next.click();
    await expect(head).toContainText(`Goblin ${turn}`);
    await expect.poll(() => uncovered(page.locator('.fighter.active')), `Goblin ${turn} is in sight`).toBe(true);
    expect(await uncovered(next)).toBe(true);
  }
  await program.shot('fight-long-last');
  // A new round begins at the top.
  await next.click();
  await expect(head).toContainText(/Round\s*2/);
  await expect.poll(() => uncovered(page.locator('.fighter.active'))).toBe(true);
  await program.shot('fight-long');
});

test('fight: the amounts for those ticked are at hand wherever the page is, and close once given', async ({ program }) => {
  await campaignWithCharacter(program);
  const { page } = program;
  await goblinFight(page, FIGHTERS);
  await openSection(page, either('Combat', 'Battaglia'));
  await page.getByRole('checkbox', { name: /Goblin 1$/ }).check();
  await page.getByRole('checkbox', { name: /Goblin 2$/ }).check();
  if ((page.viewportSize()?.width ?? 0) < 1280) expect(await uncovered(page.locator('.fight-foot button'))).toBe(true);
  await program.shot('fight-targets-picked');
  await openTargets(page);
  await page.getByLabel(either('The same for all', 'Uguale per tutti')).fill('5');
  await program.shot('fight-targets');
  await page.getByRole('button', { name: either('Damage', 'Danno') }).click();
  await expect(page.getByLabel(either('The same for all', 'Uguale per tutti'))).toHaveCount(0);
  await expect(page.locator('.fight-foot')).toHaveCount(0);
  // Ticking again shows the button, not the dialog of before.
  await page.getByRole('checkbox', { name: /Goblin 1$/ }).check();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
});

test('fight: with the largest text every row is still on one line on a desktop', async ({ program }) => {
  await campaignWithCharacter(program);
  const { page } = program;
  await goblinFight(page, FIGHTERS);
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.evaluate(() => localStorage.setItem('twentide.appearance', JSON.stringify({ size: 'larger' })));
  await page.reload();
  await openSection(page, either('Combat', 'Battaglia'));
  const rows = page.locator('.fighter');
  await expect(rows).toHaveCount(FIGHTERS);
  // The text is a quarter larger, and so is the line.
  for (const row of await rows.all()) await expect.poll(async () => (await row.boundingBox())?.height).toBeLessThan(ONE_LINE * 1.25);
  await program.shot('fight-larger');
});
