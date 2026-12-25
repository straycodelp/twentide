// How the screens look: each main screen in light and dark at three widths, never scrolling sideways.
import type { Page } from '@playwright/test';
import { campaignWithCharacter, expect, goblinFight, openSection, test } from './app.ts';

const WIDTHS = { phone: { width: 390, height: 800 }, tablet: { width: 820, height: 1000 }, desktop: { width: 1280, height: 860 } } as const;
const SCHEMES = ['light', 'dark'] as const;
const SCREENS = [
  ['characters', /Personaggi|Characters/],
  ['sheet', /Personaggi|Characters/, 'Vex'],
  ['actions', /Personaggi|Characters/, 'Vex', /Azioni|Actions/],
  ['inventory', /Personaggi|Characters/, 'Vex', /Inventario|Inventory/],
  ['features', /Personaggi|Characters/, 'Vex', /Privilegi|Features/],
  ['proficiencies', /Personaggi|Characters/, 'Vex', /Competenze|Proficiencies/],
  ['players', /Giocatori|Players/],
  ['requests', /Richieste|Requests/],
  ['history', /Cronologia|History/],
  ['combat', /Battaglia|Combat/],
  ['encounters', /Incontri|Encounters/],
  ['campaign', /Campagna|Campaign/],
  ['settings', /Impostazioni app|App/],
] as const;

/** The default theme keeps the plain names; the others are walked at the two ends of the widths. */
// Two are walked: the default and the one that differs most from it. `ALL_THEMES=1` walks every theme.
const THEMES = process.env['ALL_THEMES'] ? (['tide', 'heraldic', 'table', 'ember', 'harbour'] as const) : (['tide', 'heraldic'] as const);

/** The pointer stays where it clicked: parked in a corner, no control is shot in its hover state. */
const parkPointer = (page: Page) => page.mouse.move(0, 0);

for (const theme of THEMES) {
  test(`looks: every main screen in the ${theme} theme, in light and dark`, async ({ program }) => {
    await campaignWithCharacter(program);
    const { page } = program;
    // A fight as long as a real one; the screen before it is in dm.spec.ts.
    await goblinFight(page, 9);
    await page.evaluate((id) => localStorage.setItem('twentide.appearance', JSON.stringify({ theme: id })), theme);
    await page.reload();
    await page.waitForSelector('.shell');
    const widths = Object.entries(WIDTHS).filter(([width]) => theme === 'tide' || width !== 'tablet');
    for (const scheme of SCHEMES) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const [width, size] of widths) {
        await page.setViewportSize(size);
        for (const [screen, label, card, tab] of SCREENS) {
          // Through another section first, so that a screen opens as it does for a person arriving.
          await openSection(page, /Cronologia|History/);
          await openSection(page, label);
          if (card) await page.locator('button', { hasText: card }).first().click();
          if (tab) await page.getByRole('tab', { name: tab }).click();
          const overflow = await page.evaluate(() => (document.scrollingElement?.scrollWidth ?? 0) - window.innerWidth);
          expect(overflow, `${screen} at ${width} in ${theme} ${scheme} scrolls sideways`).toBeLessThanOrEqual(0);
          await parkPointer(page);
          await program.shot(`look-${theme === 'tide' ? '' : `${theme}-`}${screen}-${width}-${scheme}`);
        }
      }
    }
  });
}

/** For each edge of the sheet's tabs: whether a tab is cut there, and whether the row says it goes on. */
const tabEdges = (page: Page) =>
  page.getByRole('tablist').evaluate((row) => {
    const box = row.getBoundingClientRect();
    const tabs = [...row.querySelectorAll('[role="tab"]')].map((tab) => tab.getBoundingClientRect());
    return {
      cut: [(tabs[0]?.left ?? 0) < box.left - 1, (tabs.at(-1)?.right ?? 0) > box.right + 1],
      marked: [row.hasAttribute('data-more-start'), row.hasAttribute('data-more-end')],
      faded: getComputedStyle(row).maskImage !== 'none',
    };
  });

for (const theme of THEMES) {
  test(`looks: the sheet's tabs fade only where the row goes on, in the ${theme} theme`, async ({ program }) => {
    await campaignWithCharacter(program);
    const { page } = program;
    // A fight as long as a real one; the screen before it is in dm.spec.ts.
    await goblinFight(page, 9);
    await page.evaluate((id) => localStorage.setItem('twentide.appearance', JSON.stringify({ theme: id })), theme);
    await page.reload();
    await page.waitForSelector('.shell');
    for (const width of [390, 768, 1280]) {
      await page.setViewportSize({ width, height: 860 });
      await openSection(page, /Cronologia|History/);
      await openSection(page, /Personaggi|Characters/);
      await page.locator('button', { hasText: 'Vex' }).first().click();
      const tabs = page.getByRole('tab');
      for (const tab of [tabs.first(), tabs.last()]) {
        await tab.click();
        await expect(async () => {
          const { cut, marked, faded } = await tabEdges(page);
          expect(marked, `marks at ${width}`).toEqual(cut);
          expect(faded, `fade at ${width}`).toBe(cut.includes(true));
        }).toPass();
      }
      await parkPointer(page);
      await program.shot(`tabs-${theme}-${width}`);
    }
  });
}

test('looks: a tap on the last tab in full view brings the next one in', async ({ program }) => {
  await campaignWithCharacter(program);
  const { page } = program;
  await page.setViewportSize({ width: 390, height: 800 });
  await openSection(page, /Cronologia|History/);
  await openSection(page, /Personaggi|Characters/);
  await page.locator('button', { hasText: 'Vex' }).first().click();
  const inView = () =>
    page.getByRole('tablist').evaluate((row) => {
      const box = row.getBoundingClientRect();
      return [...row.querySelectorAll('[role="tab"]')].map((tab) => tab.getBoundingClientRect()).map((r) => r.left >= box.left - 1 && r.right <= box.right + 1);
    });
  const last = (await inView()).lastIndexOf(true);
  expect(last, 'the row is wider than a phone').toBeLessThan((await page.getByRole('tab').count()) - 1);
  await page.getByRole('tab').nth(last).click();
  await expect.poll(async () => (await inView())[last + 1], { message: 'the next tab is in view' }).toBe(true);
});
