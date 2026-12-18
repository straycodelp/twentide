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

test('looks: every main screen, in light and dark, at three widths', async ({ program }) => {
  await campaignWithCharacter(program);
  const { page } = program;
  for (const scheme of SCHEMES) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const [width, size] of Object.entries(WIDTHS)) {
      await page.setViewportSize(size);
      for (const [screen, label, card, tab] of SCREENS) {
        // Through another section first, so that a screen opens as it does for a person arriving.
        await page.locator('.menu-item').last().click();
        await page.locator('.menu-item', { hasText: label }).click();
        if (card) await page.locator('button', { hasText: card }).first().click();
        if (tab) await page.getByRole('tab', { name: tab }).click();
        const overflow = await page.evaluate(() => (document.scrollingElement?.scrollWidth ?? 0) - window.innerWidth);
        expect(overflow, `${screen} at ${width} in ${scheme} scrolls sideways`).toBeLessThanOrEqual(0);
        await program.shot(`look-${screen}-${width}-${scheme}`);
      }
    }
  }
});
