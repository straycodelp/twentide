// Counters spent and given back, and a dying character followed to stable.
import { campaignWithCharacter, either, expect, test } from './app.ts';

test('counters: pips for a few, an amount for a pool', async ({ program }) => {
  await campaignWithCharacter(program, 'Aldo', /Paladin|Paladino/);
  const { page } = program;
  const pool = page.getByRole('group', { name: /Lay on Hands|Imposizione delle Mani/ }).first();
  await pool.scrollIntoViewIfNeeded();

  // Five points at the first level: pips, expended from the first one on.
  await pool.getByRole('button', { name: /(Lay on Hands|Imposizione delle Mani).* 3:/ }).click();
  await expect(pool).toContainText('3/ 5');
  await pool.getByRole('button', { name: /(Lay on Hands|Imposizione delle Mani).* 1:/ }).click();
  await expect(pool).toContainText('0/ 5');

  // Forced to twenty, it becomes an amount.
  await pool.locator('button.explain-button').click();
  const panel = page.getByRole('dialog');
  await panel.getByRole('spinbutton').fill('20');
  await panel.getByRole('button', { name: /^(Correct|Correggi)/ }).click();
  await pool.getByRole('spinbutton').fill('7');
  await pool.getByRole('button', { name: either('Spend', 'Spendi') }).click();
  await expect(pool).toContainText('7/ 20');
  await pool.getByRole('button', { name: either('Give back', 'Recupera') }).click();
  await expect(pool).toContainText('6/ 20');
  await program.shot('counters');
});

test('death saves: down, a roll by hand, a critical hit and stabilizing', async ({ program }) => {
  await campaignWithCharacter(program);
  const { page } = program;
  const damage = async (amount: string, critical: boolean): Promise<void> => {
    await page.getByRole('button', { name: either('Damage', 'Danno') }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('spinbutton').fill(amount);
    if (critical) await dialog.getByRole('checkbox').check();
    await dialog.getByRole('button', { name: either('Apply', 'Applica') }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  };
  const marks = (which: RegExp) => page.getByRole('img', { name: which });

  // Exactly the maximum: down, not dead.
  const hp = await page.locator('button.explain-button', { hasText: /Hit points|Punti ferita/ }).innerText();
  await damage(/\/\s*(\d+)/.exec(hp)?.[1] ?? '', false);
  await page.getByRole('spinbutton', { name: /d20/ }).fill('12');
  await page.getByRole('button', { name: either('Record roll', 'Registra il tiro') }).click();
  await expect(marks(/^(Successes: 1 of 3|Successi: 1 di 3)$/)).toBeVisible();
  await damage('1', true);
  await expect(marks(/^(Failures: 2 of 3|Fallimenti: 2 di 3)$/)).toBeVisible();
  await program.shot('death-saves');
  await page.getByRole('button', { name: either('Stabilize', 'Stabilizza') }).click();
  await expect(page.getByText(either('Stable', 'Stabile'))).toBeVisible();
});
