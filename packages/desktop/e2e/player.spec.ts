// A player joins from a phone and plays a fight beside the DM.
import { campaignWithCharacter, deskState, deskSubmit, either, expect, openAdding, openPlayer, openSection, openTargets, test } from './app.ts';

test('player: joins, is given a character, and plays their turn', async ({ program }) => {
  const { page: dm } = program;
  await campaignWithCharacter(program);

  // The address in the QR of the Players screen.
  await dm.locator('.menu-item', { hasText: /Giocatori|Players/ }).click();
  const url = await dm.locator('img.qr').getAttribute('data-url');
  expect(url).toMatch(/^http/);

  const player = await openPlayer(program, url ?? '');
  await player.getByLabel(/Il tuo nome|Your name/).fill('Alice');
  await player.getByRole('button', { name: /Chiedi di entrare|Ask to join/ }).click();
  await program.shot('player-waiting', player);

  await dm.getByRole('button', { name: /Ammetti|Admit/ }).click();
  await expect(player.locator('.shell')).toBeVisible();

  // The DM gives Vex to Alice.
  await dm.locator('.menu-item', { hasText: /Personaggi|Characters/ }).click();
  await dm.locator('button', { hasText: 'Vex' }).first().click();
  await dm.getByRole('tab', { name: /Dettagli|Details/ }).click();
  await dm.getByLabel(/Giocato da|Played by/).selectOption({ label: 'Alice' });
  await expect(player.locator('.sheet-head')).toContainText('Vex');
  await program.shot('player-sheet', player);

  // The tabs are in the first screen, and stay in sight further down; a tab opened there starts at its beginning.
  const tabs = player.getByRole('tablist');
  expect((await tabs.boundingBox())?.y).toBeLessThan(500);
  await player.getByRole('tab', { name: either('Abilities and skills', 'Caratteristiche e abilità') }).click();
  await player.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await expect(tabs).toBeInViewport({ ratio: 1 });
  await program.shot('player-sheet-skills', player);
  await player.getByRole('tab', { name: either('Overview', 'Panoramica') }).click();
  await expect(player.getByRole('button', { name: either('Long rest', 'Riposo lungo') })).toBeInViewport({ ratio: 1 });
  await player.evaluate(() => scrollTo(0, 0));

  // A level is asked for while editing.
  const askLevel = player.getByRole('button', { name: either('Ask for a level', 'Chiedi un livello') });
  await expect(askLevel).toHaveCount(0);
  await player.getByRole('button', { name: either('Edit', 'Modifica') }).click();
  await expect(askLevel).toBeVisible();
  await program.shot('player-sheet-edit', player);
  await player.getByRole('button', { name: either('Done', 'Fatto') }).click();

  // Alice takes damage and takes it back from the notice on her phone.
  const hp = player.locator('.sheet-head .explain-button').first();
  const before = await hp.innerText();
  await player.getByRole('button', { name: either('Damage', 'Danno') }).click();
  await player.getByRole('dialog').getByLabel(either('Amount', 'Quantità')).fill('3');
  await player.getByRole('dialog').getByRole('button', { name: either('Apply', 'Applica') }).click();
  await expect(hp).not.toHaveText(before, { useInnerText: true });
  await program.shot('player-undo', player);
  await player.getByRole('button', { name: either('Undo', 'Annulla') }).click();
  await expect(hp).toHaveText(before, { useInnerText: true });

  // A fight: Alice rolls her own initiative, the DM begins round 1.
  await dm.locator('.menu-item', { hasText: /Battaglia|Combat/ }).click();
  await dm.getByRole('button', { name: /Inizia il combattimento|Start the fight/ }).click();
  await player.locator('.menu-item', { hasText: /Battaglia|Combat/ }).click();
  await player.getByLabel(/Iniziativa|Initiative/).fill('18');
  await player.getByLabel(/Iniziativa|Initiative/).press('Enter');
  await expect(dm.getByLabel(/Initiative of|Iniziativa di/).first()).toHaveValue('18');

  await dm.getByRole('button', { name: /Inizia il round 1|Begin round 1/ }).click();
  await expect(player.locator('.your-turn')).toContainText('Vex');
  await program.shot('player-your-turn', player);

  // Ending the turn wraps into round 2, since Vex is alone.
  await player.getByRole('button', { name: /Fine del mio turno|End my turn/ }).first().click();
  await expect(dm.locator('.fight-head')).toContainText(/Round 2/);

  // A second player on a phone of their own, so that the first has a party to look at.
  await dm.locator('.menu-item', { hasText: /Giocatori|Players/ }).click();
  const other = await openPlayer(program, url ?? '', 'second');
  await other.getByLabel(/Il tuo nome|Your name/).fill('Bruno');
  await other.getByRole('button', { name: /Chiedi di entrare|Ask to join/ }).click();
  await dm.getByRole('button', { name: /Ammetti|Admit/ }).click();
  await dm.locator('.menu-item', { hasText: /Personaggi|Characters/ }).click();
  await dm.getByRole('button', { name: /Nuovo|New/ }).first().click();
  await dm.getByRole('dialog').locator('input').first().fill('Brin');
  await dm.getByRole('dialog').locator('button[type=submit]').click();
  await dm.getByRole('tab', { name: /Dettagli|Details/ }).click();
  await dm.getByLabel(/Giocato da|Played by/).selectOption({ label: 'Bruno' });
  await openSection(player, /^(The party|Il gruppo|Party|Gruppo)/);
  await expect(player.getByRole('heading', { name: 'Brin' })).toBeVisible();
  await program.shot('player-party', player);

  // In the order everyone's numbers, as far as each may see them.
  await openSection(dm, /Battaglia|Combat/);
  await openAdding(dm);
  await dm.getByLabel(either('A character', 'Un personaggio')).selectOption({ label: 'Brin' });
  await dm.getByRole('button', { name: either('Add', 'Aggiungi') }).click();
  // Bless on both: the player reads it on their own character and on the other one.
  const ids = Object.keys((await deskState(dm)).characters);
  await deskSubmit(dm, 'addEffect', { targets: Object.fromEntries(ids.map((id, i) => [id, `eff_${String(i).repeat(22)}`])), effect: { source: { kind: 'entry', entry: 'srd52:spell/bless' }, cause: null, concentration: false, duration: null, lasts: 'removed' }, combat: null });
  await openSection(player, /Battaglia|Combat/);
  for (const [page, who] of [[dm, 'dm'], [player, 'player']] as const) {
    const numbers = /(AC|CA) \d+.*\d+\/\d+ (HP|PF).*(Bless|Benedizione)/;
    // On their own turn the player's row is opened, and says the hit points first.
    const own = who === 'dm' ? numbers : /\d+\/\d+ (HP|PF).*\d+(AC|CA).*(Bless|Benedizione)/;
    await expect(page.locator('.fighter', { hasText: 'Vex' })).toContainText(own);
    await expect(page.locator('.fighter', { hasText: 'Brin' })).toContainText(who === 'dm' ? numbers : /(AC|CA) \d+.*\d+\/\d+ (HP|PF)/);
    await program.shot(`order-numbers-${who}`, page);
  }

  // A player's rows show signs: a tap anywhere on the row, here at its far end, says them in full.
  const row = player.locator('.fighter', { hasText: 'Brin' });
  const states = row.getByRole('button', { name: /^Brin: (Bless|Benedizione)$/ });
  const { x, y, width, height } = (await row.boundingBox())!;
  await player.mouse.click(x + width - 8, y + height / 2);
  await expect(player.getByRole('dialog')).toContainText(/Bless|Benedizione/);
  await player.keyboard.press('Escape');
  await expect(player.getByRole('dialog')).toHaveCount(0);
  await expect(states).toBeFocused();
});

test('player: sees the band of a monster and when it is down', async ({ program }) => {
  const { page: dm } = program;
  await campaignWithCharacter(program);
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

  await dm.locator('.menu-item', { hasText: /Battaglia|Combat/ }).click();
  await dm.getByRole('button', { name: /Inizia il combattimento|Start the fight/ }).click();
  await dm.waitForSelector('.fight');
  await openAdding(dm);
  await dm.getByLabel(/Nome del mostro|Name of the monster/).fill('Goblin');
  await dm.getByLabel(/^(Armor class|Classe armatura)$/).fill('15');
  await dm.getByLabel(/^(Hit points|Punti ferita)$/).fill('10');
  await dm.getByRole('button', { name: /^(Increase|Aumenta)/ }).first().click();
  await dm.getByLabel(/Players see|I giocatori vedono/).selectOption('band');
  await dm.getByRole('button', { name: either('Add monster or NPC', 'Aggiungi mostro o PNG') }).click();
  await expect(dm.locator('.fighter', { hasText: /Goblin [12]/ })).toHaveCount(2);

  await player.locator('.menu-item', { hasText: /Battaglia|Combat/ }).click();
  const goblin = (n: number) => player.locator('.fighter', { hasText: `Goblin ${n}` });
  await expect(goblin(1)).toContainText(/Unhurt|Illes/);

  // Six of ten leaves it hurt; the rest takes it down. Players never read the numbers.
  for (const [amount, band] of [['4', /Hurt|Ferit/], ['6', /Down|A 0 punti ferita/]] as const) {
    await dm.getByRole('checkbox', { name: /Goblin 1/ }).check();
    await openTargets(dm);
    await dm.getByLabel(/^(The same for all|Uguale per tutti)$/).fill(amount);
    await dm.getByRole('button', { name: either('Damage', 'Danno') }).click();
    await expect(goblin(1)).toContainText(band);
    await expect(goblin(1)).not.toContainText(/\d+\/10/);
  }
  await expect(goblin(2)).toContainText(/Unhurt|Illes/);
  await program.shot('player-monsters', player);

  // The history tells what happened to it, without its hit points.
  await openSection(player, either('History', 'Cronologia'));
  await expect(player.locator('.history li', { hasText: 'Goblin 1: 6' })).toHaveCount(1);
  await expect(player.locator('.history li', { hasText: 'Goblin 1: 4' })).toContainText('Sam');
  await program.shot('player-history', player);
  await player.getByRole('button', { name: either('Show older', 'Mostra le precedenti') }).click();
  await expect(player.getByRole('button', { name: either('Show older', 'Mostra le precedenti') })).toHaveCount(0);
});

test('looks: the first screens, a new character and a sheet being edited', async ({ program }) => {
  const { page: dm } = program;
  await dm.waitForSelector('form');
  await program.shot('gate-new-campaign');
  await campaignWithCharacter(program);

  // The sheet just made is open: back to the cards.
  await dm.locator('.page').getByRole('button', { name: either('Characters', 'Personaggi') }).click();
  await dm.getByRole('button', { name: /Nuovo|New/ }).first().click();
  await dm.getByRole('dialog').locator('input').first().fill('Brin');
  await program.shot('new-character');
  await dm.getByRole('dialog').locator('button[type=submit]').click();
  await dm.getByRole('button', { name: either('Edit', 'Modifica') }).click();
  await program.shot('sheet-edit');

  await dm.locator('.menu-item', { hasText: /Giocatori|Players/ }).click();
  const player = await openPlayer(program, (await dm.locator('img.qr').getAttribute('data-url')) ?? '');
  await player.getByLabel(/Il tuo nome|Your name/).fill('Alice');
  await program.shot('gate-join', player);
});
