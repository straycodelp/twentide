// Experience points: the setting, points given to the party, a level that falls due, and the share of a fight.
import type { Page } from '@playwright/test';
import { campaignWithCharacter, either, expect, openPlayer, openSection, test, deskState, deskSubmit } from './app.ts';

/** On a phone these actions are in a menu. */
async function partyAction(page: Page, name: RegExp): Promise<void> {
  const more = page.getByRole('button', { name: either('More for the characters', 'Altro per i personaggi') });
  if (await more.isVisible()) await more.click();
  await page.getByRole('button', { name }).click();
}

test('experience: the setting, points for the party, the level due, and the sheet', async ({ program }) => {
  await campaignWithCharacter(program);
  const { page } = program;
  await openSection(page, /Campagna|Campaign/);
  await page.getByRole('radio', { name: either('Experience points', 'Punti esperienza') }).click();
  await program.shot('experience-setting');

  await openSection(page, /Personaggi|Characters/);
  await partyAction(page, either('Give experience', 'Dai esperienza'));
  await page.getByRole('dialog').getByLabel(either('Points for everyone', 'Punti per tutti')).fill('350');
  await program.shot('experience-give');
  await page.getByRole('dialog').getByRole('button', { name: /^(Give to|Dai a) 1/ }).click();
  await expect(page.locator('button', { hasText: 'Vex' }).first()).toContainText(/350 (XP|PE)/);
  await expect(page.locator('button', { hasText: 'Vex' }).first()).toContainText(/Level due|Livello dovuto/);
  await program.shot('experience-card');

  await partyAction(page, /Level up those due|Fai salire chi ha il livello dovuto/);
  await program.shot('experience-levels');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // The focus goes back to a button that is still there.
  await expect(page.getByRole('button', { name: /^(More for the characters|Altro per i personaggi|Level up those due|Fai salire chi ha il livello dovuto)$/ })).toBeFocused();

  await page.locator('button', { hasText: 'Vex' }).first().click();
  await expect(page.locator('.sheet-head')).toContainText(/350 (XP|PE)/);
  await page.locator('.sheet-head').getByRole('button', { name: /^(Correct|Correggi) / }).last().click();
  await program.shot('experience-sheet');
});

test('experience: a fight shares the defeated monsters, one taken out included, and one undo takes it all back', async ({ program }) => {
  await campaignWithCharacter(program);
  const { page } = program;
  await openSection(page, /Campagna|Campaign/);
  await page.getByRole('radio', { name: either('Experience points', 'Punti esperienza') }).click();
  await openSection(page, /Battaglia|Combat/);
  await page.getByRole('button', { name: /Inizia il combattimento|Start the fight/ }).click();
  await page.waitForSelector('.fight');
  await page.getByLabel(either('From the manual', 'Dal manuale')).check();
  await page.getByLabel(/Search monsters|Cerca/).first().fill('goblin');
  await page.getByRole('combobox').first().selectOption({ label: 'Goblin Boss' });
  await page.getByRole('button', { name: either('Add the monster', 'Aggiungi il mostro') }).click();
  await expect(page.locator('.fight')).toContainText('Goblin Boss');
  // Two more, down: one is then taken out of the order.
  const combat = (await deskState(page)).combat.id;
  const ids = ['cbt_fallen001', 'cbt_fallen002'];
  await deskSubmit(page, 'addCombatant', { combat, combatants: ids.map((id, i) => ({ kind: 'monster', id, name: `Fallen ${i + 1}`, monster: 'srd52:monster/goblin-warrior', ac: 15, maxHp: 10 })), initiative: null });
  await deskSubmit(page, 'damageTargets', { combat, targets: ids.map((combatant) => ({ target: { combatant }, amount: 10 })) });
  await deskSubmit(page, 'removeCombatant', { combat, combatant: ids[0] });
  await expect(page.locator('.fight')).toContainText('Fallen 2');
  await expect(page.locator('.fight')).not.toContainText('Fallen 1');

  const ending = page.getByRole('dialog');
  const endFight = page.getByRole('button', { name: /End the fight|Termina/ });
  await endFight.click();
  await expect(ending.getByRole('checkbox', { name: /Fallen 1.*(removed|tolto)/ })).toBeChecked();
  await expect(ending.getByRole('checkbox', { name: /Fallen 2/ })).toBeChecked();
  await expect(ending.getByRole('checkbox', { name: /Goblin Boss/ })).not.toBeChecked();
  await expect(ending).toContainText(/worth 100 points|valgono 100 punti/);
  await ending.getByRole('checkbox', { name: /Goblin Boss/ }).check();
  const each = ending.getByLabel(either('Points for each character', 'Punti per ogni personaggio'));
  await expect(each).toHaveValue('300');
  await program.shot('experience-end');
  await each.fill('1.5');
  await expect(ending.getByRole('button', { name: /End the fight|Termina/ })).toBeDisabled();
  await each.fill('120');
  await ending.getByRole('button', { name: /End the fight|Termina/ }).click();
  await expect(page.locator('.fight')).toHaveCount(0);

  await page.getByRole('button', { name: either('Undo', 'Annulla'), exact: true }).last().click();
  await expect(page.locator('.fight')).toContainText('Fallen 2');
  await openSection(page, /Personaggi|Characters/);
  await expect(page.locator('button', { hasText: 'Vex' }).first()).toContainText(/(^|\D)0 (XP|PE)/);
});

test('experience: a player sees the total and the next threshold on their own sheet', async ({ program }) => {
  const { page: dm } = program;
  await campaignWithCharacter(program);
  await openSection(dm, /Campagna|Campaign/);
  await dm.getByRole('radio', { name: either('Experience points', 'Punti esperienza') }).click();
  await openSection(dm, /Giocatori|Players/);
  const url = await dm.locator('img.qr').getAttribute('data-url');
  const player = await openPlayer(program, url ?? '');
  await player.getByLabel(/Il tuo nome|Your name/).fill('Alice');
  await player.getByRole('button', { name: /Chiedi di entrare|Ask to join/ }).click();
  await dm.getByRole('button', { name: /Ammetti|Admit/ }).click();
  await openSection(dm, /Personaggi|Characters/);
  await dm.locator('button', { hasText: 'Vex' }).first().click();
  await dm.getByRole('tab', { name: /Dettagli|Details/ }).click();
  await dm.getByLabel(/Giocato da|Played by/).selectOption({ label: 'Alice' });
  await expect(player.locator('.sheet-head')).toContainText(/0 (XP|PE)/);
  await expect(player.locator('.sheet-head')).toContainText(/next level at 300|prossimo livello a 300/);
  await program.shot('experience-player', player);
});
