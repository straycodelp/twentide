// From a monster's attack to the damage: its types, what each target resists, and the amount the DM gives.
import { randomBytes } from 'node:crypto';
import { campaignWithCharacter, deskState, deskSubmit, either, expect, openSection, openTargets, test } from './app.ts';

const id = (prefix: string): string => `${prefix}_${randomBytes(16).toString('base64url')}`;
const monster = (key: string, name: string, slug: string | null, maxHp: number) => ({ kind: 'monster', id: key, name, monster: slug && `srd52:monster/${slug}`, ac: 15, maxHp, reveal: 'name' });

test('damage: the attack of the monster gives the types, and each target takes what it does not resist', async ({ program }) => {
  await campaignWithCharacter(program);
  const { page } = program;
  const [brom, combat, dragon, dwarf, bones, shade] = [id('chr'), id('cmb'), id('cbt'), id('cbt'), id('cbt'), id('cbt')] as const;
  await deskSubmit(page, 'createCharacter', { id: brom, name: 'Brom', species: 'srd52:species/dwarf', background: 'srd52:background/acolyte', abilities: { str: 14, dex: 10, con: 15, int: 8, wis: 17, cha: 12 }, class: 'srd52:class/cleric', hp: 'average' });
  await deskSubmit(page, 'startCombat', { combat, combatants: [monster(dragon, 'Drago', 'young-green-dragon', 136), { kind: 'character', id: dwarf, character: brom }, monster(bones, 'Ossa', 'skeleton', 60), monster(shade, 'Ombra', null, 60)] });
  for (const [i, combatant] of [dragon, dwarf, bones, shade].entries()) await deskSubmit(page, 'setInitiative', { combat, combatant, value: 20 - i });
  await deskSubmit(page, 'nextTurn', { combat, from: null });
  await openSection(page, either('Combat', 'Battaglia'));

  const tick = (name: string) => page.getByRole('checkbox', { name: new RegExp(`${name}$`) }).check();
  const of = (name: string) => page.getByLabel(new RegExp(`^(Amount for|Quantità per) ${name}$`));
  const common = page.getByLabel(either('The same for all', 'Uguale per tutti'));
  const damage = page.getByRole('button', { name: either('Damage', 'Danno') });
  const close = async (): Promise<void> => {
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog[open]')).toHaveCount(0);
  };
  const hurt = async (key: string): Promise<number> => (await deskState(page)).combat.combatants[key].damage;

  // Two types in one hit: only the poison is halved for a dwarf, and nothing is known of a monster typed by hand.
  for (const name of ['Brom', 'Ossa', 'Ombra']) await tick(name);
  await openTargets(page);
  await page.getByRole('button', { name: either('Rend', 'Squarcio') }).click();
  await common.fill('11');
  await page.getByLabel(/^(Amount of damage|Quantità di danno) 2$/).fill('7');
  await expect(of('Brom')).toHaveAttribute('placeholder', '14');
  await expect(of('Ossa')).toHaveAttribute('placeholder', '11');
  await expect(of('Ombra')).toHaveAttribute('placeholder', '18');
  await expect(page.getByText(either('Defenses not known', 'Difese non note'))).toHaveCount(1);
  await expect(page.getByRole('button', { name: either('Heal', 'Cura') })).toBeDisabled();
  await program.shot('damage-types-hit');
  // What the DM types wins.
  await of('Ombra').fill('5');
  await damage.click();
  await expect.poll(() => hurt(bones)).toBe(11);
  expect(await hurt(shade)).toBe(5);

  // The same attack is ready for the next hit; pressed again, it goes.
  await tick('Ossa');
  await openTargets(page);
  const rend = page.getByRole('button', { name: either('Rend', 'Squarcio') });
  await expect(rend).toHaveAttribute('aria-pressed', 'true');
  await expect(common).toHaveValue('');
  await rend.click();
  await expect(page.getByLabel(either('Type of damage', 'Tipo di danno'))).toHaveValue('');

  // A save that halves comes before the resistance.
  await close();
  await tick('Brom');
  await openTargets(page);
  await page.getByRole('button', { name: either('Poison Breath', 'Soffio di veleno') }).click();
  await common.fill('42');
  await page.getByRole('button', { name: /^(Half for|Metà per) Brom$/ }).click();
  await expect(of('Brom')).toHaveAttribute('placeholder', '10');
  await expect(of('Ossa')).toHaveAttribute('placeholder', '0');

  // On a character's turn there is no attack to pick: the type comes from the list.
  await close();
  await deskSubmit(page, 'nextTurn', { combat, from: dragon });
  await openTargets(page);
  await expect(rend).toHaveCount(0);
  await expect(common).toHaveValue('');
  await common.fill('7');
  await page.getByLabel(either('Type of damage', 'Tipo di danno')).selectOption('bludgeoning');
  await expect(of('Ossa')).toHaveAttribute('placeholder', '14');
  // A second type is offered once the first is said.
  const more = page.getByRole('button', { name: either('Add a type of damage', 'Aggiungi un tipo di danno') });
  await more.click();
  await expect(more).toHaveCount(0);
  await page.getByLabel(/^(Amount of damage|Quantità di danno) 2$/).fill('3');
  await expect(of('Ossa')).toHaveAttribute('placeholder', '17');
  await program.shot('damage-types-vulnerable');
});
