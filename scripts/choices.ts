// Makes every choice a character still has, through the commands the sheet's own dialogs send, so a demo has nothing
// left to choose. Shared by `demo.ts` and `survey.ts`.
import type { Page } from '@playwright/test';
import type { ChoiceSheet } from '../packages/core/src/index.ts';
import type { DeskBridge } from '../packages/desktop/src/bridge.ts';

declare const window: { readonly twentide: DeskBridge };

type Send = (type: string, args: Readonly<Record<string, unknown>>) => Promise<void>;
type Sheets = Record<string, { readonly choices: readonly ChoiceSheet[], readonly abilities: Record<string, { readonly score: number }>, readonly improvements: { readonly available: number, readonly used: number } }>;

const ABILITY_KEYS = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
const MAX_CHOICE_ROUNDS = 40;

/**
 * Makes every choice the character still has: the first options it qualifies for, then each improvement as two points on
 * its best score. A choice can open another (a feat), so it reads the sheet again until nothing is left.
 */
export async function makeChoices(page: Page, send: Send, character: string): Promise<void> {
  const read = (): Promise<{ sheet: Sheets[string], stored: Record<string, unknown> }> => page.evaluate(async (c) => {
    const view = (await window.twentide.snapshot()).view as unknown as { derived: Sheets, state: { characters: Record<string, { choices: Record<string, unknown> }> } };
    return { sheet: view.derived[c] as Sheets[string], stored: view.state.characters[c]?.choices ?? {} };
  }, character);
  for (let round = 0; round < MAX_CHOICE_ROUNDS; round++) {
    const { sheet, stored } = await read();
    const open = sheet.choices.find((c) => c.remaining > 0 && c.options.some((o) => o.met && !c.selected.includes(o.value) && !c.held.includes(o.value)));
    if (open !== undefined) {
      const picks = open.options.filter((o) => o.met && !open.selected.includes(o.value) && !open.held.includes(o.value)).slice(0, open.remaining).map((o) => o.value);
      await send('chooseFeature', { character, key: open.key, value: [...open.selected, ...picks] });
      continue;
    }
    if (sheet.improvements.available > sheet.improvements.used) {
      const best = ABILITY_KEYS.filter((k) => (sheet.abilities[k]?.score ?? 0) < 19).toSorted((a, b) => (sheet.abilities[b]?.score ?? 0) - (sheet.abilities[a]?.score ?? 0))[0] ?? 'con';
      const asi = Array.isArray(stored.asi) ? stored.asi : [];
      await send('chooseFeature', { character, key: 'asi', value: [...asi, [best]] });
      continue;
    }
    return;
  }
  throw new Error(`Choices of ${character} are not settled after ${MAX_CHOICE_ROUNDS} rounds`);
}
