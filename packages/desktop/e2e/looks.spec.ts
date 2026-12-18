// How the screens look: each main screen in light and dark at three widths, never scrolling sideways.
import { campaignWithCharacter, expect, test } from './app.ts';

const WIDTHS = { phone: { width: 390, height: 800 }, tablet: { width: 820, height: 1000 }, desktop: { width: 1280, height: 860 } } as const;
const SCHEMES = ['light', 'dark'] as const;
const SCREENS = [
  ['characters', /Personaggi|Characters/],
  ['sheet', /Personaggi|Characters/, 'Vex'],
  ['inventory', /Personaggi|Characters/, 'Vex', /Inventario|Inventory/],
  ['features', /Personaggi|Characters/, 'Vex', /Privilegi|Features/],
  ['proficiencies', /Personaggi|Characters/, 'Vex', /Competenze|Proficiencies/],
  ['players', /Giocatori|Players/],
  ['requests', /Richieste|Requests/],
  ['history', /Cronologia|History/],
  ['combat', /Combattimento|Combat/],
  ['campaign', /Impostazioni campagna|Campaign settings/],
  ['settings', /Impostazioni app|App settings/],
] as const;

/** The default theme keeps the plain names; the others are walked at the two ends of the widths. */
const THEMES = ['heraldic', 'table', 'chart', 'ember'] as const;

for (const theme of THEMES) {
  test(`looks: every main screen in the ${theme} theme, in light and dark`, async ({ program }) => {
    await campaignWithCharacter(program);
    const { page } = program;
    await page.evaluate((id) => localStorage.setItem('twentide.appearance', JSON.stringify({ theme: id })), theme);
    await page.reload();
    await page.waitForSelector('.shell');
    const widths = Object.entries(WIDTHS).filter(([width]) => theme === 'heraldic' || width !== 'tablet');
    for (const scheme of SCHEMES) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const [width, size] of widths) {
        await page.setViewportSize(size);
        for (const [screen, label, card, tab] of SCREENS) {
          // Through another section first, so that a screen opens as it does for a person arriving.
          await page.locator('.menu-item').last().click();
          await page.locator('.menu-item', { hasText: label }).click();
          if (card) await page.locator('button', { hasText: card }).first().click();
          if (tab) await page.getByRole('tab', { name: tab }).click();
          const overflow = await page.evaluate(() => (document.scrollingElement?.scrollWidth ?? 0) - window.innerWidth);
          expect(overflow, `${screen} at ${width} in ${theme} ${scheme} scrolls sideways`).toBeLessThanOrEqual(0);
          await program.shot(`look-${theme === 'heraldic' ? '' : `${theme}-`}${screen}-${width}-${scheme}`);
        }
      }
    }
  });
}
