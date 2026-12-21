// The spells of a wizard: learning, preparing, and casting from the sheet.
import { campaignWithCharacter, either, expect, openPlayer, test } from './app.ts';

test('spells: a wizard learns, prepares and casts', async ({ program }) => {
  const { page } = program;
  await campaignWithCharacter(program, 'Vex', /^(Wizard|Mago)$/);
  await page.getByRole('tab', { name: either('Spells', 'Incantesimi') }).click();
  await program.shot('spells-empty');

  // Nothing is held yet, so cantrips and spellbook start open. Each learns from a dialog.
  const folds = page.locator('.cast .fold');
  const dialog = page.getByRole('dialog');
  for (const [index, count] of [[0, /1 (of|su) 3/], [1, /1 (of|su) 6/]] as const) {
    await folds.nth(index).getByRole('button', { name: either('Learn a spell', 'Impara un incantesimo') }).click();
    await dialog.getByRole('button', { name: either('Learn', 'Impara') }).click();
    await expect(folds.nth(index).locator('summary')).toContainText(count);
  }

  // One day's preparation is one command.
  await folds.nth(2).locator('summary').click();
  await folds.nth(2).locator('input[type=checkbox]').first().check();
  await program.shot('spells-preparing');
  await folds.nth(2).getByRole('button', { name: either('Save', 'Salva') }).click();
  await expect(folds.nth(2).locator('summary')).toContainText(/1 (of|su) 4/);

  // Forgetting is done at once, and offered back.
  await folds.nth(0).getByRole('button', { name: either('Forget', 'Dimentica') }).click();
  await expect(folds.nth(0).locator('summary')).toContainText(/0 (of|su) 3/);
  await page.getByRole('button', { name: either('Undo', 'Annulla') }).click();
  await expect(folds.nth(0).locator('summary')).toContainText(/1 (of|su) 3/);

  // The cantrip is ready, and so is the prepared spell: cast it with a slot.
  await page.getByRole('radio', { name: either('Ready', 'Pronti') }).click();
  const ready = page.getByRole('list', { name: either('Ready to cast', 'Pronti da lanciare') });
  await program.shot('spells-ready');
  // Sorted by level: the cantrip first, then the prepared spell.
  await ready.getByRole('button', { name: /^(Cast|Lancia) / }).last().click();
  await page.locator('.cast-panel').scrollIntoViewIfNeeded();
  await program.shot('spells-casting');
  await page.locator('.cast-panel').getByRole('button', { name: either('Cast', 'Lancia') }).click();
  await expect(page.locator('.cast-panel')).toHaveCount(0);

  // The slot is spent: the slots, beside the header, show one of two left.
  await expect(page.getByRole('group', { name: /(Level|Livello) 1: 1 (of|su) 2/ })).toBeVisible();
  await program.shot('spells-cast');
});

test('spells: a player on a phone sees the spellbook without sideways scrolling', async ({ program }) => {
  const { page: dm } = program;
  await campaignWithCharacter(program, 'Vex', /^(Wizard|Mago)$/);
  await dm.locator('.menu-item', { hasText: /Giocatori|Players/ }).click();
  const url = await dm.locator('img.qr').getAttribute('data-url');
  const player = await openPlayer(program, url ?? '');
  await player.getByLabel(/Il tuo nome|Your name/).fill('Alice');
  await player.getByRole('button', { name: /Chiedi di entrare|Ask to join/ }).click();
  await dm.getByRole('button', { name: /Ammetti|Admit/ }).click();
  await dm.locator('.menu-item', { hasText: /Personaggi|Characters/ }).click();
  await dm.locator('button', { hasText: 'Vex' }).first().click();
  await dm.getByRole('tab', { name: /Dettagli|Details/ }).click();
  await dm.getByLabel(/Giocato da|Played by/).selectOption({ label: 'Alice' });
  await expect(player.locator('.sheet-head')).toContainText('Vex');

  await player.getByRole('tab', { name: either('Spells', 'Incantesimi') }).click();
  await player.locator('.cast .fold').nth(1).getByRole('button', { name: either('Learn a spell', 'Impara un incantesimo') }).click();
  await player.getByRole('dialog').getByRole('button', { name: either('Learn', 'Impara') }).click();
  await expect(player.locator('.cast .fold').nth(1).locator('summary')).toContainText(/1 (of|su) 6/);
  await program.shot('spells-phone', player);
  const sideways = await player.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(sideways, 'the phone scrolls sideways').toBe(false);
});

test('slots: the clicked one and those after it are spent, and given back the same way', async ({ program }) => {
  const { page } = program;
  await campaignWithCharacter(program, 'Vex', /^(Wizard|Mago)$/);
  const row = page.getByRole('group', { name: /(Level|Livello) 1: \d (of|su) 2/ });
  await row.getByRole('button').nth(0).click();
  await expect(row).toHaveAccessibleName(/0 (of|su) 2/);
  await row.getByRole('button').nth(0).click();
  await expect(row).toHaveAccessibleName(/1 (of|su) 2/);
  await row.getByRole('button').nth(1).click();
  await expect(row).toHaveAccessibleName(/2 (of|su) 2/);
  await row.getByRole('button').nth(1).click();
  await expect(row).toHaveAccessibleName(/1 (of|su) 2/);
  await program.shot('slots-one-spent');
});

test('spells: what the character has from a feat is not offered again, and a search says why', async ({ program }) => {
  const { page } = program;
  await campaignWithCharacter(program, 'Sef', /^(Cleric|Chierico)$/);
  await page.evaluate(async () => {
    const { twentide } = window as unknown as { twentide: { submit: (type: string, args: unknown) => Promise<unknown>, snapshot: () => Promise<{ view: { state: { characters: Record<string, unknown> } } }> } };
    const [character] = Object.keys((await twentide.snapshot()).view.state.characters);
    const feat = 'srd52:feat/magic-initiate-cleric';
    await twentide.submit('setBackground', { character, background: 'srd52:background/acolyte' });
    await twentide.submit('chooseFeature', { character, key: `${feat}/cantrips`, value: ['srd52:spell/sacred-flame'] });
    await twentide.submit('chooseFeature', { character, key: `${feat}/level-1-spell`, value: ['srd52:spell/bless'] });
  });
  await page.getByRole('tab', { name: either('Spells', 'Incantesimi') }).click();
  await page.getByRole('radio', { name: either('Manage', 'Gestisci') }).click();

  const folds = page.locator('.cast .fold');
  const dialog = page.getByRole('dialog');
  const why = /(already has|ha già): /;
  await folds.nth(0).getByRole('button', { name: either('Learn a spell', 'Impara un incantesimo') }).click();
  await expect(dialog.getByRole('option', { name: /Sacred Flame|Fiamma Sacra/i })).toHaveCount(0);
  await expect(dialog.getByRole('option', { name: /Guidance|Guida/i })).toHaveCount(1);
  await expect(dialog.getByText(why)).toHaveCount(0);
  await dialog.getByRole('searchbox').fill(await page.evaluate(() => (document.documentElement.lang === 'it' ? 'fiamma' : 'flame')));
  await expect(dialog.getByText(why)).toContainText(/Sacred Flame|Fiamma Sacra/i);
  await program.shot('spells-held');
  await dialog.getByRole('button', { name: either('Close', 'Chiudi') }).click();

  const prepare = folds.nth(1);
  await prepare.locator('summary').click();
  await prepare.getByRole('searchbox').fill(await page.evaluate(() => (document.documentElement.lang === 'it' ? 'benedizione' : 'bless')));
  await expect(prepare.getByText(why)).toBeVisible();
  await expect(prepare.getByRole('checkbox', { name: either('Bless', 'Benedizione') })).toHaveCount(0);
});
