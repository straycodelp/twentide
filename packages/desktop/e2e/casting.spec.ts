// A spell cast from a counter shared by several spells, with a feature used beside it, then the save that keeps it.
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { campaignWithCharacter, either, expect, openPlayer, openSection, test, type Program, deskState, deskSubmit, pickPack, openOverview } from './app.ts';

const trait = (name: string, effects: readonly unknown[], data: Record<string, unknown>) => ({ kind: 'trait', text: { en: { name } }, data, rules: { effects } });

/** Invented: one counter that casts `spells`, and a trait used with a spell that spends from it. */
const packWith = (spells: readonly string[]) => ({
  kind: 'pack', format: 1, id: 'table', version: '1.0.0', title: { en: 'Table pack' }, licence: 'private', visibility: 'players', languages: ['en'],
  engine: { name: 'srd-rules-engine', format: '1' }, requires: [{ id: 'srd52', version: '5.2.1' }],
  entries: {
    'table:species/comet': {
      kind: 'species', text: { en: { name: 'Comet' } }, data: { size: 'medium', speed: 30 },
      rules: { effects: [{ type: 'trait', id: 'table:trait/orbit' }, { type: 'trait', id: 'table:trait/surge' }] },
    },
    'table:trait/orbit': trait('Orbit', [{ type: 'uses', term: 3, recharge: 'long' }], { casts: spells.map((id) => `srd52:spell/${id}`) }),
    'table:trait/surge': trait('Surge', [{ type: 'spends', entry: 'table:trait/orbit', cost: 1 }], { withSpell: true }),
  },
});

/** A campaign with the pack added and Ivo the Comet on the screen. */
async function openComet(program: Program, className?: RegExp, spells: readonly string[] = ['bless']): Promise<void> {
  const { page } = program;
  await campaignWithCharacter(program);
  const file = join(tmpdir(), `twentide-e2e-casting-${process.pid}.twentide.json`);
  writeFileSync(file, JSON.stringify(packWith(spells)));
  await openSection(page, /^(Campaign settings|Impostazioni campagna|Campaign|Campagna)/);
  await page.getByRole('tab', { name: either('Content', 'Contenuti') }).click();
  await pickPack(program, file);
  await page.getByRole('button', { name: either('Add', 'Aggiungi') }).click();
  await expect(page.locator('li', { hasText: 'Table pack' })).toBeVisible();

  await openSection(page, either('Characters', 'Personaggi'));
  await page.getByRole('button', { name: /Nuovo|New/ }).first().click();
  const create = page.getByRole('dialog');
  await create.locator('input').first().fill('Ivo');
  await create.locator('select').filter({ has: page.locator('option[value="table:species/comet"]') }).selectOption('table:species/comet');
  if (className) {
    const select = create.locator('label', { hasText: /^(Classe|Class)/ }).locator('select');
    await select.selectOption(await select.locator('option', { hasText: className }).getAttribute('value'));
  }
  await create.locator('button[type=submit]').click();
  await expect(page.locator('.sheet-head')).toContainText('Ivo');
}

test('casting: a spell two things give has one row, which says where it comes from', async ({ program }) => {
  const { page } = program;
  await openComet(program, /^(Cleric|Chierico)$/);
  await page.getByRole('tab', { name: either('Spells', 'Incantesimi') }).click();
  await page.getByRole('radio', { name: either('Ready', 'Pronti') }).click();
  const bless = page.getByRole('listitem').filter({ hasText: /Bless|Benedizione/ });
  // Not prepared: the counter alone casts it.
  await expect(bless).toHaveCount(1);
  await expect(page.getByText(either('From species and features', 'Da specie e privilegi'))).toBeVisible();

  await page.getByRole('radio', { name: either('Manage', 'Gestisci') }).click();
  const preparation = page.locator('.cast .fold').last();
  if (!(await preparation.getByRole('checkbox').first().isVisible())) await preparation.locator('summary').click();
  await preparation.getByRole('searchbox').fill('Bless');
  await preparation.getByRole('checkbox', { name: either('Bless', 'Benedizione') }).check();
  await preparation.getByRole('button', { name: either('Save', 'Salva') }).click();
  await page.getByRole('radio', { name: either('Ready', 'Pronti') }).click();
  await expect(page.getByRole('list', { name: either('Ready to cast', 'Pronti da lanciare') })).toContainText(/Bless|Benedizione/);
  await expect(bless).toHaveCount(1);
  await expect(page.getByText(either('From species and features', 'Da specie e privilegi'))).toHaveCount(0);

  await bless.getByRole('button', { name: /2 (sources|provenienze)/ }).click();
  const whence = page.getByRole('list', { name: either('Where it comes from', 'Da dove arriva') });
  await expect(whence.getByRole('listitem')).toHaveCount(2);
  await expect(whence).toContainText(/Orbit .*3 (of|utilizzi rimasti su) 3/);
  await program.shot('spell-sources');
});

test('casting: a paladin casts the smite a feature gives, with its free use and then with a slot', async ({ program }) => {
  const { page } = program;
  await campaignWithCharacter(program, 'Aldo', /^(Paladin|Paladino)$/);
  const [character] = Object.keys((await deskState(page)).characters);
  await deskSubmit(page, 'gainLevel', { character, class: 'srd52:class/paladin', hp: 'average' });
  await page.getByRole('tab', { name: either('Spells', 'Incantesimi') }).click();
  await page.getByRole('radio', { name: either('Ready', 'Pronti') }).click();
  const smite = page.getByRole('button', { name: /^(Cast|Lancia) (Divine Smite|Punizione divina)$/i });
  const panel = page.locator('.cast-panel');
  const uses = page.getByRole('group', { name: /^(Paladin.s Smite|Punizione del paladino)$/i }).first();

  await smite.click();
  await program.shot('casting-given');
  await panel.getByRole('radio', { name: /^(A use of|Un utilizzo di)/ }).check();
  await panel.getByRole('button', { name: either('Cast', 'Lancia') }).click();
  // A narrow sheet keeps the counters in a tab of its own.
  await openOverview(page);
  await expect(uses).toContainText('1/ 1');
  await page.getByRole('tab', { name: either('Spells', 'Incantesimi') }).click();
  await page.getByRole('radio', { name: either('Ready', 'Pronti') }).click();
  await smite.click();
  await panel.getByRole('radio', { name: /slot/i }).first().check();
  await panel.getByRole('button', { name: either('Cast', 'Lancia') }).click();
  await openOverview(page);
  await expect(page.getByRole('group', { name: /(Level|Livello) 1: 1 (of|su) 2/ })).toBeVisible();

  // From the feature: its use is picked, and with none left nothing else is spent in its place.
  await page.getByRole('tab', { name: either('Features', 'Privilegi') }).click();
  await expect(page.getByRole('button', { name: /^(Use|Usa) (Paladin.s Smite|Punizione del paladino)$/i })).toHaveCount(0);
  await page.getByRole('button', { name: /^(Cast with|Lancia con) (Paladin.s Smite|Punizione del paladino)$/i }).click();
  await expect(panel.getByRole('radio', { name: /^(A use of|Un utilizzo di)/ })).toBeChecked();
  await expect(panel.getByRole('button', { name: either('Cast', 'Lancia') })).toBeDisabled();
  await program.shot('casting-from-feature');
  await panel.getByRole('radio', { name: /slot/i }).first().check();
  await expect(panel.getByRole('button', { name: either('Cast', 'Lancia') })).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);

  // From what a turn allows: one panel, with nothing over or under it.
  await page.getByRole('tab', { name: either('Actions', 'Azioni') }).click();
  await smite.click();
  await expect(panel).toBeVisible();
  await expect(page.locator('dialog[open]')).toHaveCount(1);
  await program.shot('casting-from-actions');
});

test('casting: a feature whose use casts several spells asks which', async ({ program }) => {
  const { page } = program;
  await openComet(program, undefined, ['bless', 'guiding-bolt']);
  await page.getByRole('tab', { name: either('Features', 'Privilegi') }).click();
  await page.getByRole('button', { name: either('Cast with Orbit', 'Lancia con Orbit') }).click();
  const which = page.getByRole('list', { name: either('Spell to cast', 'Incantesimo da lanciare') });
  await expect(which.getByRole('button')).toHaveCount(2);
  await program.shot('casting-which');
  await which.getByRole('button', { name: /Guiding Bolt|Dardo tracciante/i }).click();
  await page.locator('.cast-panel').getByRole('button', { name: either('Cast', 'Lancia') }).click();
  await expect(page.locator('.cast-panel')).toHaveCount(0);
  await openOverview(page);
  await expect(page.getByRole('group', { name: 'Orbit' }).first()).toContainText('1/ 3');
});

test('casting: a spell proposes its effect and duration; the order says who is dying, and the end of a fight asks for the concentrations', async ({ program }) => {
  const { page } = program;
  await openComet(program);
  await openSection(page, /Battaglia|Combat/);
  await page.getByRole('button', { name: /Inizia il combattimento|Start the fight/ }).click();
  await page.getByRole('button', { name: /Inizia il round 1|Begin round 1/ }).click();

  const openIvo = async (): Promise<void> => {
    await openSection(page, either('Characters', 'Personaggi'));
    await page.locator('button', { hasText: 'Ivo' }).first().click();
    await expect(page.locator('.sheet-head')).toContainText('Ivo');
  };
  await openIvo();
  await page.getByRole('tab', { name: either('Spells', 'Incantesimi') }).click();
  await page.getByRole('button', { name: /^(Cast|Lancia) / }).click();
  const panel = page.locator('.cast-panel');
  await expect(panel.getByLabel(either('Rounds', 'Round'))).toHaveValue('10');
  await program.shot('casting-duration');
  await panel.getByRole('button', { name: either('Cast', 'Lancia') }).click();
  await expect(panel).toHaveCount(0);

  await openSection(page, /Battaglia|Combat/);
  const end = page.getByRole('button', { name: either('End the fight', 'Termina la battaglia') });
  const dialog = page.getByRole('dialog');
  await end.click();
  await expect(dialog.getByRole('checkbox', { name: /Ivo: (Bless|Benedizione)/ })).toBeChecked();
  await program.shot('fight-end-concentration');
  await page.keyboard.press('Enter');
  await expect(page.locator('.fight')).toHaveCount(0);
  await openIvo();
  await expect(page.getByRole('button', { name: either('Make a save', 'Tira il salvezza') })).toHaveCount(0);

  // The end taken back is the fight and the concentration together; at 0 hit points the order says so.
  await page.locator('.toast').getByRole('button', { name: either('Undo', 'Annulla') }).last().click();
  await expect(page.getByRole('button', { name: either('Make a save', 'Tira il salvezza') })).toBeVisible();
  await page.getByRole('button', { name: either('Damage', 'Danno') }).first().click();
  await dialog.getByLabel(either('Amount', 'Quantità')).fill('14');
  await dialog.getByRole('button', { name: either('Apply', 'Applica') }).click();
  await openSection(page, /Battaglia|Combat/);
  await expect(page.locator('.fighter', { hasText: 'Ivo' })).toContainText(/Dying|Morente/);
  await program.shot('fight-dying');
});

test('fight: what was cast before it is confirmed at the first turn, and what is over does not start counting', async ({ program }) => {
  const { page } = program;
  await openComet(program);
  const openIvo = async (): Promise<void> => {
    await openSection(page, either('Characters', 'Personaggi'));
    await page.locator('button', { hasText: 'Ivo' }).first().click();
    await expect(page.locator('.sheet-head')).toContainText('Ivo');
  };
  await openIvo();
  await page.getByRole('tab', { name: either('Spells', 'Incantesimi') }).click();
  await page.getByRole('button', { name: /^(Cast|Lancia) / }).click();
  await page.locator('.cast-panel').getByRole('button', { name: either('Cast', 'Lancia') }).click();
  await expect(page.locator('.cast-panel')).toHaveCount(0);

  await openSection(page, /Battaglia|Combat/);
  await page.getByRole('button', { name: /Inizia il combattimento|Start the fight/ }).click();
  await page.getByRole('button', { name: /Inizia il round 1|Begin round 1/ }).click();
  const dialog = page.getByRole('dialog');
  const bless = dialog.getByRole('checkbox', { name: /(Bless|Benedizione).*Ivo/ });
  await expect(bless).toBeChecked();
  await program.shot('fight-begin-effects');
  await bless.uncheck();
  await dialog.getByRole('button', { name: /Inizia il round 1|Begin round 1/ }).click();
  await expect(page.getByRole('button', { name: either('End my turn', 'Fine del mio turno') }).or(page.locator('.fight-head h2'))).toContainText('1');
  await openIvo();
  await expect(page.getByRole('button', { name: either('Make a save', 'Tira il salvezza') })).toHaveCount(0);
});

test('casting: a shared counter, a feature beside the spell, and the concentration save', async ({ program }) => {
  const { page } = program;
  await openComet(program);

  await page.getByRole('tab', { name: either('Spells', 'Incantesimi') }).click();
  await page.getByRole('button', { name: /^(Cast|Lancia) / }).click();
  const panel = page.locator('.cast-panel');
  await panel.getByRole('checkbox', { name: 'Surge' }).check();
  await program.shot('casting-with-feature');
  await panel.getByRole('button', { name: either('Cast', 'Lancia') }).click();
  await expect(panel).toHaveCount(0);

  // One use paid for the spell and one for the feature.
  await openOverview(page);
  await expect(page.getByRole('group', { name: 'Orbit' }).first()).toContainText('2/ 3');

  const dialog = page.getByRole('dialog');
  const save = page.getByRole('button', { name: either('Make a save', 'Tira il salvezza') });
  await save.click();
  await dialog.getByLabel(/d20 (rolled by hand|tirato a mano)/).fill('20');
  await program.shot('concentration-save');
  await dialog.getByRole('button', { name: /^(Record roll|Registra il tiro)$/ }).click();
  await expect(save).toBeVisible();

  // A hit asks for the save by itself; a low roll ends the spell.
  await page.getByRole('button', { name: either('Damage', 'Danno') }).first().click();
  await dialog.getByLabel(either('Amount', 'Quantità')).fill('2');
  await dialog.getByRole('button', { name: either('Apply', 'Applica') }).click();
  await expect(dialog.getByLabel(either('DC', 'CD'))).toHaveValue('10');
  await dialog.getByLabel(/d20 (rolled by hand|tirato a mano)/).fill('1');
  await dialog.getByRole('button', { name: /^(Record roll|Registra il tiro)$/ }).click();
  await expect(save).toHaveCount(0);

  await page.getByRole('tab', { name: either('Features', 'Privilegi') }).click();
  await page.getByRole('button', { name: either('Grant a feat or feature…', 'Concedi un talento o privilegio…') }).click();
  await dialog.getByRole('searchbox').fill('Alert');
  await dialog.locator('input[type=text]').fill('for the watch');
  await program.shot('grant');
  await dialog.getByRole('button', { name: /^(Grant|Concedi)$/ }).click();
  await expect(page.getByText(/(Granted|Concesso): for the watch/)).toBeVisible();
  await program.shot('granted');
  await page.getByRole('button', { name: either('Take back Alert', 'Ritira Allerta') }).click();
  await expect(page.getByText(/(Granted|Concesso): for the watch/)).toHaveCount(0);

  // On the phone of who plays the character, a hit from the DM names the save and stays until it is closed.
  await openSection(page, /Giocatori|Players/);
  const url = await page.locator('img.qr').getAttribute('data-url');
  const player = await openPlayer(program, url ?? '');
  await player.getByLabel(/Il tuo nome|Your name/).fill('Alice');
  await player.getByRole('button', { name: /Chiedi di entrare|Ask to join/ }).click();
  await page.getByRole('button', { name: /Ammetti|Admit/ }).click();
  await openSection(page, either('Characters', 'Personaggi'));
  await page.locator('button', { hasText: 'Ivo' }).first().click();
  await page.getByRole('tab', { name: /Dettagli|Details/ }).click();
  await page.getByLabel(/Giocato da|Played by/).selectOption({ label: 'Alice' });
  await expect(player.locator('.sheet-head')).toContainText('Ivo');
  await page.getByRole('tab', { name: either('Spells', 'Incantesimi') }).click();
  await page.getByRole('button', { name: /^(Cast|Lancia) / }).click();
  await panel.getByRole('button', { name: either('Cast', 'Lancia') }).click();
  await openOverview(page);
  await expect(save).toBeVisible();
  await page.getByRole('button', { name: either('Damage', 'Danno') }).first().click();
  await dialog.getByLabel(either('Amount', 'Quantità')).fill('1');
  await dialog.getByRole('button', { name: either('Apply', 'Applica') }).click();
  const due = /Ivo.*(DC|CD) 10/;
  await expect(player.locator('.toast', { hasText: due })).toBeVisible();
  await program.shot('player-concentration', player);
  await openSection(player, either('History', 'Cronologia'));
  // With the hit before they had the character.
  await expect(player.locator('.history li', { hasText: due })).toHaveCount(2);
});

test('grant: a player asks for a feat and the DM approves', async ({ program }) => {
  const { page: dm } = program;
  await campaignWithCharacter(program, 'Vex');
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

  await player.getByRole('tab', { name: either('Features', 'Privilegi') }).click();
  await player.getByRole('button', { name: either('Ask for a feat or feature…', 'Chiedi un talento o privilegio…') }).click();
  const dialog = player.getByRole('dialog');
  await dialog.getByRole('searchbox').fill('Alert');
  await dialog.locator('input[type=text]').fill('taught by the druid');
  await program.shot('grant-ask', player);
  await dialog.getByRole('button', { name: either('Ask the DM', 'Chiedi al DM') }).click();

  await openSection(dm, /Richieste|Requests/);
  await expect(dm.getByText(/taught by the druid/)).toBeVisible();
  await program.shot('grant-request');
  await dm.getByRole('button', { name: /^(Approva|Approve)/ }).click();
  await expect(player.getByText(/(Granted|Concesso): taught by the druid/)).toBeVisible();
  await expect(player.getByRole('button', { name: either('Ask to remove Alert', 'Chiedi di ritirare Allerta') })).toBeVisible();
});
