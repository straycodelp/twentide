// The sheet to play from: what a turn allows, by action, bonus action and reaction, with what to remember beside the rolls.
import { campaignWithCharacter, either, expect, test } from './app.ts';

test('actions: a feature is found under what it takes, used there, and a condition is told beside the rolls', async ({ program }) => {
  await campaignWithCharacter(program, 'Bruna', /Barbarian|Barbaro/);
  const { page } = program;
  await page.getByRole('tab', { name: either('Actions', 'Azioni') }).click();
  const group = (name: RegExp) => page.locator('[role=tabpanel] section').filter({ has: page.getByRole('heading', { name }) });
  await expect(group(either('Action', 'Azione'))).toContainText(/Unarmed|senz.armi/i);

  // Rage is a bonus action; its text has a bold title, not two stars.
  const bonus = group(either('Bonus action', 'Azione bonus'));
  await bonus.getByRole('button', { name: /^(Rage|Ira)/ }).click();
  await expect(bonus.locator('strong').first()).toBeVisible();
  await expect(bonus).not.toContainText('**');

  // What Rage says of Strength is told only while it is on.
  const checks = page.getByRole('list', { name: either('To remember for ability checks', 'Da ricordare per le prove di caratteristica') });
  const abilities = page.getByRole('tab', { name: /^(Abilities|Caratteristiche)/ });
  await abilities.click();
  await expect(checks).toHaveCount(0);
  await page.getByRole('tab', { name: either('Actions', 'Azioni') }).click();
  await bonus.getByRole('button', { name: /^(Use Rage|Usa Ira)/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: either('Use', 'Usa') }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await abilities.click();
  await expect(checks).toContainText(/Strength|Forza/);
  await program.shot('actions-reminders');
  await page.getByRole('tab', { name: either('Actions', 'Azioni') }).click();
  await program.shot('actions');
});
