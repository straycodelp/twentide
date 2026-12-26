// The DM's screens, walked on the built program.
import { campaignWithCharacter, either, expect, openAdding, openItem, openSection, test } from './app.ts';

test('sheet: a new character opens on its overview', async ({ program }) => {
  await campaignWithCharacter(program);
  const { page } = program;
  await expect(page.locator('.sheet-head')).toContainText('Vex');
  await expect(page.getByRole('tab')).not.toHaveCount(0);
  await program.shot('sheet');
});

test('fight: roll initiative, then pass the turn', async ({ program }) => {
  await campaignWithCharacter(program);
  const { page } = program;
  await page.locator('.menu-item', { hasText: /Battaglia|Combat/ }).click();
  await program.shot('fight-start');
  await page.getByRole('button', { name: /Inizia il combattimento|Start the fight/ }).click();
  await page.waitForSelector('.fight');

  await page.getByRole('button', { name: /Roll initiative for|Tira l’iniziativa di/ }).first().click();
  await openAdding(page);
  await page.getByLabel(/Nome del mostro|Monster’s name/).fill('Goblin');
  await page.getByRole('button', { name: /Aggiungi il mostro|Add the monster/ }).click();
  await expect(page.locator('.fighter')).toHaveCount(2);
  await program.shot('fight-order');

  // The order is settled by dragging a row, or by picking it up from the keyboard.
  const rows = page.locator('.fighter');
  const grip = rows.first().locator('.grip');
  const first = (await rows.first().innerText()).includes('Goblin') ? 'Goblin' : 'Vex';
  // Dragging does not scroll the page: both rows are brought in sight.
  await rows.first().evaluate((row) => row.scrollIntoView({ block: 'center' }));
  const from = (await grip.boundingBox())!;
  const last = (await rows.last().boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, last.y + last.height, { steps: 8 });
  await program.shot('fight-dragging');
  await page.mouse.up();
  await expect(rows.last()).toContainText(first);
  await rows.last().locator('.grip').focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowUp');
  await program.shot('fight-picked');
  await page.keyboard.press('Space');
  await expect(rows.first()).toContainText(first);
  await expect(rows.first().locator('.grip')).toBeFocused();

  // Taking a fighter out is done at once, and offered back.
  await rows.filter({ hasText: 'Goblin' }).getByRole('button', { name: either('Remove Goblin', 'Togli Goblin') }).click();
  await expect(rows).toHaveCount(1);
  await program.shot('fight-removed');
  await page.getByRole('button', { name: either('Undo', 'Annulla') }).click();
  await expect(rows).toHaveCount(2);
  // Ending the fight asks first; Enter confirms, and the notice takes it back.
  await page.getByRole('button', { name: either('End the fight', 'Termina la battaglia') }).click();
  await program.shot('fight-confirm');
  await page.keyboard.press('Enter');
  await expect(rows).toHaveCount(0);
  await page.getByRole('button', { name: either('Undo', 'Annulla') }).click();
  await expect(rows).toHaveCount(2);
  await openAdding(page);
  await page.getByLabel(/Nome del mostro|Monster’s name/).fill('Goblin');
  await page.getByRole('button', { name: /Aggiungi il mostro|Add the monster/ }).click();
  await expect(rows).toHaveCount(3);

  await page.getByRole('button', { name: /Inizia il round 1|Begin round 1/ }).click();
  await expect(page.locator('.fighter.active')).toContainText('Vex');
  await program.shot('fight-turn');
});

test('sheet: damage is said in a notice that takes it back; an effect is added in a dialog', async ({ program }) => {
  await campaignWithCharacter(program);
  const { page } = program;
  const head = page.locator('.sheet-head');
  await head.getByRole('button', { name: either('Damage', 'Danno') }).click();
  await page.getByRole('dialog').getByRole('spinbutton').fill('5');
  await program.shot('sheet-damage');
  await page.getByRole('dialog').getByRole('button', { name: either('Apply', 'Applica') }).click();
  await expect(head).toContainText('8/ 13');
  await program.shot('sheet-toast');
  await page.getByRole('button', { name: either('Undo', 'Annulla') }).click();
  await expect(head).toContainText('13/ 13');

  // The notice counts down, waits while the pointer is on it, then goes.
  await head.getByRole('button', { name: either('Damage', 'Danno') }).click();
  await page.getByRole('dialog').getByRole('spinbutton').fill('2');
  await page.getByRole('dialog').getByRole('button', { name: either('Apply', 'Applica') }).click();
  const toast = page.locator('.toast');
  await toast.hover();
  await page.waitForTimeout(7000);
  await expect(toast).toHaveCount(1);
  await page.mouse.move(0, 0);
  await page.waitForTimeout(2000);
  await page.screenshot({ path: 'packages/desktop/e2e/shots/sheet-toast-countdown.png' });
  await expect(toast).toHaveCount(0, { timeout: 8000 });

  await page.getByRole('heading', { name: either('In effect', 'In corso') }).locator('..').getByRole('button').click();
  await program.shot('sheet-effect-dialog');
});

test('arms: the DM changes a character’s colours, and the change is one command', async ({ program }) => {
  await campaignWithCharacter(program);
  const { page } = program;
  const head = page.locator('.sheet-head');
  await head.getByRole('button', { name: either('Arms', 'Stemma') }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radiogroup', { name: either('Colour', 'Colore') }).getByRole('radio', { name: either('Red', 'Rosso') }).click();
  await dialog.getByRole('radio', { name: either('Saltire', 'Croce di sant’Andrea') }).click();
  await program.shot('arms-picker');
  await dialog.getByRole('button', { name: either('Save', 'Salva') }).click();
  await expect(head.getByRole('img', { name: /^(Red|Rosso) .*(Saltire|Croce)/ })).toBeVisible();
  await program.shot('arms-changed');
});

for (const [name, className, number] of [
  ['monk', /^(Monk|Monaco)$/, /Martial Arts die|Dado di Arti marziali/],
  ['bard', /^(Bard|Bardo)$/, /Bardic die|Dado bardico/],
] as const) {
  test(`class numbers: a ${name}’s die and counter are on the sheet by name`, async ({ program }) => {
    await campaignWithCharacter(program, 'Vex', className);
    const { page } = program;
    await expect(page.locator('.sheet')).toContainText(number);
    await page.getByText(number).scrollIntoViewIfNeeded();
    await program.shot(`numbers-${name}`);
    await page.getByRole('tab', { name: /Privilegi|Features/ }).click();
    await program.shot(`numbers-${name}-features`);
  });
}

test('dialogs and popovers: kept on screen, hold the focus, keep what was typed; every tab is in reach', async ({ program }) => {
  await campaignWithCharacter(program);
  const { page } = program;

  // Every tab of the sheet can be clicked, at the narrowest two columns too.
  for (const tab of await page.getByRole('tab').all()) {
    await tab.scrollIntoViewIfNeeded();
    await expect(tab).toBeInViewport({ ratio: 0.99 });
  }

  // A popover whose button is low on the screen still opens inside it.
  const conditions = page.getByRole('heading', { name: either('Conditions', 'Condizioni') }).locator('..').getByRole('button');
  await conditions.evaluate((el) => el.scrollIntoView({ block: 'end' }));
  await conditions.click();
  await expect(page.getByRole('dialog')).toBeInViewport({ ratio: 1 });
  await program.shot('popover-low');
  await page.keyboard.press('Escape');
  await expect(conditions).toBeFocused();

  // Tab stays inside a dialog.
  await page.locator('.sheet-head').getByRole('button', { name: either('Damage', 'Danno') }).click();
  const dialog = page.getByRole('dialog');
  for (let i = 0; i < 9; i++) await page.keyboard.press('Tab');
  expect(await dialog.evaluate((el) => el.contains(document.activeElement) || document.activeElement === document.body)).toBe(true);
  // A click outside closes an untouched dialog, and leaves one that was typed in.
  await dialog.getByRole('spinbutton').fill('7');
  await page.mouse.click(5, 5);
  await expect(dialog.getByRole('spinbutton')).toHaveValue('7');
  await program.shot('dialog-damage');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('turn: the row is in the colour of who plays', async ({ program }) => {
  await campaignWithCharacter(program);
  const { page } = program;
  await page.locator('.menu-item', { hasText: /Battaglia|Combat/ }).click();
  await page.getByRole('button', { name: /Inizia il combattimento|Start the fight/ }).click();
  await page.getByRole('button', { name: /Roll initiative for|Tira l’iniziativa di/ }).first().click();
  await page.getByRole('button', { name: /Inizia il round 1|Begin round 1/ }).click();
  await expect(page.locator('.fighter.active')).toHaveAttribute('style', /arms-/);
  await program.shot('fight-turn-colour');
});

test('narrow window: every section is within reach, and the line is under the chosen tab', async ({ program }) => {
  await campaignWithCharacter(program);
  const { page } = program;
  for (const width of [360, 420, 600, 820]) {
    await page.setViewportSize({ width, height: 700 });
    for (const label of [/Giocatori|Players/, /Richieste|Requests/, /Battaglia|Combat/, /Personaggi|Characters/, /Incontri|Encounters/, /Cronologia|History/, /Campagna|Campaign/, /Impostazioni app|App/]) {
      await openSection(page, label);
      // Nothing of the bar may sit past the edge of the window.
      await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.menu .menu-item')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1).length), { message: `menu at ${width}` }).toBe(0);
      expect(await page.evaluate(() => (document.scrollingElement?.scrollWidth ?? 0) - (document.scrollingElement?.clientWidth ?? 0)), `${label} at ${width} scrolls sideways`).toBeLessThanOrEqual(0);
    }
    await program.shot(`menu-${width}`);
  }
  await openSection(page, /Personaggi|Characters/);
  await page.locator('button', { hasText: 'Vex' }).first().click();
  const tab = page.getByRole('tab', { name: /Inventario|Inventory/ });
  await tab.click();
  const line = page.locator('[role="tablist"] > span[aria-hidden]');
  await expect(async () => {
    const [a, b] = [await tab.boundingBox(), await line.boundingBox()];
    expect(Math.abs((a?.x ?? 0) - (b?.x ?? 1))).toBeLessThan(1);
    expect(Math.abs((a?.width ?? 0) - (b?.width ?? 1))).toBeLessThan(1);
  }).toPass();
  await program.shot('tabs-line');

  // Taps in a row on a quantity are one command.
  await page.getByRole('button', { name: /Aggiungi un oggetto|Add an item/ }).click();
  await page.getByRole('searchbox', { name: /Cerca oggetti|Search items/ }).fill('arrow');
  await page.getByRole('dialog').locator('li button').first().click();
  await openItem(page.getByRole('listitem').filter({ hasText: /Arrow|Frecc/i }).last());
  const more = page.getByRole('button', { name: /(Aumenta|Increase).*(Quantità|Quantity)/ }).last();
  const count = page.getByRole('group', { name: /Quantità di|Quantity of/ }).last();
  for (let i = 0; i < 3; i++) await more.click();
  await expect(count).toContainText('4');
  await program.shot('inventory-quantity');
  await openSection(page, /Cronologia|History/);
  await expect(page.getByText(/Quantità aumentata|Items added/)).toHaveCount(1);
});


test('settings: the DM lets through dice that differ from the rules', async ({ program }) => {
  const { page } = program;
  await campaignWithCharacter(program);
  await openSection(page, /Campagna|Campaign/);
  const setting = page.locator('.dice-setting');
  const trust = setting.getByRole('radio', { name: either('Yes', 'Sì') });
  await expect(trust).not.toBeChecked();
  await trust.click();
  await expect(trust).toBeChecked();
  await setting.scrollIntoViewIfNeeded();
  await program.shot('settings-dice');
});
