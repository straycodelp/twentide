// A made-up campaign for a program that is only shown. The data is entered with
// the program's own commands, through the same bridge the DM's window uses.
import type { Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import type { Encounter, EncounterMonster } from '../packages/core/src/index.ts';
import type { DeskBridge } from '../packages/desktop/src/bridge.ts';
import { makeChoices } from './choices.ts';

declare const window: { readonly twentide: DeskBridge };

type Args = Readonly<Record<string, unknown>>;
export type Send = (type: string, args: Args) => Promise<void>;

const ANSWER_MS = 10_000;
const LEVEL = 5;

const random = (): string => randomBytes(16).toString('base64url');
const id = (prefix: string): string => `${prefix}_${random()}`;
/** An SRD entry by its slug, or another pack's by its whole id. */
const ref = (kind: string, slug: string): string => (slug.includes(':') ? slug : `srd52:${kind}/${slug}`);

/** Sends one command and waits for the table's answer: a demo that half works would mislead. */
export const sender = (page: Page): Send => async (type, args) => {
  const key = await page.evaluate(([t, a]) => window.twentide.submit(t, a), [type, args] as const);
  const until = Date.now() + ANSWER_MS;
  while (Date.now() < until) {
    const item = await page.evaluate(async (k) => (await window.twentide.snapshot()).outbox.find((i) => i.command === k), key);
    if (item?.status === 'accepted') return;
    if (item && item.status !== 'sent') throw new Error(`${type} ${JSON.stringify(args)} was ${item.status}: ${JSON.stringify(item.reasons ?? item.dropped)}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`${type} was not answered`);
};

interface Hero {
  readonly name: string
  readonly species: string
  readonly background: string
  readonly class: string
  readonly subclass: string
  readonly abilities: readonly [number, number, number, number, number, number]
  /** Who plays it; null for nobody yet. */
  readonly player: string | null
  readonly items: readonly string[]
  readonly cantrips: readonly string[]
  readonly known: readonly string[]
  readonly prepared: readonly string[]
}

const HEROES: readonly Hero[] = [
  {
    name: 'Vex', species: 'elf', background: 'sage', class: 'wizard', subclass: 'evoker', abilities: [8, 14, 14, 17, 12, 10], player: 'Giulia',
    items: ['quarterstaff', 'potion-of-healing'],
    cantrips: ['fire-bolt', 'mage-hand', 'light'],
    known: ['magic-missile', 'shield', 'mage-armor', 'detect-magic', 'misty-step', 'fireball', 'counterspell'],
    prepared: ['magic-missile', 'shield', 'misty-step', 'fireball', 'counterspell'],
  },
  {
    name: 'Brom', species: 'dwarf', background: 'acolyte', class: 'cleric', subclass: 'life-domain', abilities: [14, 10, 15, 8, 17, 12], player: 'Marco',
    items: ['mace', 'shield', 'chain-mail'],
    cantrips: ['sacred-flame', 'guidance'],
    known: [],
    prepared: ['bless', 'healing-word', 'guiding-bolt', 'spiritual-weapon', 'spirit-guardians'],
  },
  {
    name: 'Kara', species: 'human', background: 'soldier', class: 'fighter', subclass: 'champion', abilities: [17, 14, 16, 10, 12, 8], player: 'Sara',
    items: ['greatsword', 'longbow', 'chain-mail', 'potion-of-healing'],
    cantrips: [], known: [], prepared: [],
  },
  {
    name: 'Ilse', species: 'tiefling', background: 'criminal', class: 'warlock', subclass: 'fiend-patron', abilities: [8, 14, 14, 10, 12, 17], player: null,
    items: ['dagger', 'leather-armor'],
    cantrips: ['eldritch-blast', 'mage-hand'],
    known: [],
    prepared: ['hex', 'hold-person', 'misty-step', 'counterspell'],
  },
];

async function makeHero(page: Page, send: Send, hero: Hero, players: ReadonlyMap<string, string>, top: number): Promise<string> {
  const character = id('chr');
  const cls = ref('class', hero.class);
  const [str, dex, con, int, wis, cha] = hero.abilities;
  await send('createCharacter', {
    id: character, name: hero.name, species: ref('species', hero.species), background: ref('background', hero.background),
    abilities: { str, dex, con, int, wis, cha }, class: cls, hp: 'average',
  });
  for (let level = 2; level <= top; level++) {
    await send('gainLevel', { character, class: cls, hp: 'average', ...(level === 3 && { subclass: ref('subclass', hero.subclass) }) });
  }
  const person = hero.player === null ? undefined : players.get(hero.player);
  if (person) await send('assignCharacter', { character, person });
  for (const item of hero.items) {
    const instance = id('itm');
    await send('addItem', { character, id: instance, item: ref('item', item), quantity: item === 'potion-of-healing' ? 2 : 1 });
    if (item !== 'potion-of-healing') await send('equip', { character, instance });
  }
  for (const [list, spells] of [['cantrips', hero.cantrips], ['known', hero.known]] as const) {
    for (const spell of spells) await send('learnSpell', { character, class: cls, spell: ref('spell', spell), list });
  }
  if (hero.prepared.length > 0) await send('prepareSpells', { character, class: cls, add: hero.prepared.map((s) => ref('spell', s)), remove: [] });
  await makeChoices(page, send, character);
  return character;
}

type Names = Readonly<Record<string, string>>;

export interface Extras {
  readonly packs: readonly string[]
  readonly heroes: readonly Hero[]
  /** Who plays a character of the party that would have nobody, by the character's name. */
  readonly played?: Readonly<Record<string, string>>
  /** Encounters and monsters in the language of the table, by the name they have here. */
  readonly called?: Names
  /** The characters of the file alone, with the encounters ready and no fight started. */
  readonly only?: boolean
  /** The level every character reaches; 5 when absent. */
  readonly level?: number
  /** An encounter to start with the characters, by its key in ENCOUNTERS. */
  readonly fight?: keyof typeof ENCOUNTERS
}

/** The armor class and hit points of the SRD's monsters, which the program enters when a DM picks one. */
const NUMBERS: Readonly<Record<string, { readonly ac: number, readonly maxHp: number }>> = {
  'bugbear-stalker': { ac: 15, maxHp: 65 },
  'cultist': { ac: 12, maxHp: 9 },
  'cultist-fanatic': { ac: 13, maxHp: 44 },
  'dire-wolf': { ac: 14, maxHp: 22 },
  'ghoul': { ac: 12, maxHp: 22 },
  'goblin-boss': { ac: 17, maxHp: 21 },
  'goblin-warrior': { ac: 15, maxHp: 10 },
  'kobold-warrior': { ac: 14, maxHp: 7 },
  'skeleton': { ac: 14, maxHp: 13 },
  'wight': { ac: 14, maxHp: 82 },
  'wolf': { ac: 12, maxHp: 11 },
  'young-green-dragon': { ac: 18, maxHp: 136 },
};

const monster = (name: string, slug: string | null, count = 1, reveal: EncounterMonster['reveal'] = 'name'): EncounterMonster => ({
  name, monster: slug === null ? null : ref('monster', slug), count, reveal, ...((slug !== null && NUMBERS[slug]) || { ac: null, maxHp: null }),
});

type Prepared = Omit<Encounter, 'id' | 'characters' | 'concluded'>;

/** The first is fought and concluded, the second is the fight now on, the others wait. */
const ENCOUNTERS = {
  wolves: { name: 'Wolves on the Road', monsters: [monster('Wolf', 'wolf', 3), monster('Dire Wolf', 'dire-wolf')] },
  mill: { name: 'Ambush at the Mill', monsters: [monster('Goblin', 'goblin-warrior', 3), monster('Goblin Boss', 'goblin-boss'), monster('Bugbear', 'bugbear-stalker', 1, 'hidden')] },
  crypt: { name: 'The Drowned Crypt', monsters: [monster('Skeleton', 'skeleton', 4), monster('Ghoul', 'ghoul', 2), monster('Wight', 'wight', 1, 'hidden')] },
  // One monster no pack holds, as a DM writes it by hand.
  cult: { name: 'The Cult’s Ritual', monsters: [monster('Cultist', 'cultist', 6), monster('Fanatic', 'cultist-fanatic'), monster('The Veiled One', null, 1, 'hidden')] },
  dragon: { name: 'The Green Dragon’s Lair', monsters: [monster('Kobold', 'kobold-warrior', 5), monster('Young Green Dragon', 'young-green-dragon', 1, 'hidden')] },
} satisfies Readonly<Record<string, Prepared>>;

/** By the name in the fight; who is not here has the last one. */
const INITIATIVE: Readonly<Record<string, number>> = {
  Vex: 15, Brom: 11, Kara: 18, Ilse: 7, 'Goblin 1': 14, 'Goblin 2': 9, 'Goblin 3': 4, 'Goblin Boss': 16, Bugbear: 13,
};
const OTHER_INITIATIVE = 10;

interface Opened {
  readonly combat: string
  /** The combatants as the turns go. */
  readonly order: readonly string[]
}

/** Launches an encounter, enters every initiative and opens round 1. */
async function openFight(send: Send, encounter: string, { monsters }: Prepared, names: ReadonlyMap<string, string>, called: Names = {}): Promise<Opened> {
  const combat = id('cmb');
  const heroes = [...names].map(([character, name]) => ({ name, entrant: { kind: 'character', id: id('cbt'), character } }));
  const foes = monsters.flatMap((m) => Array.from({ length: m.count }, (_, i) => {
    const name = m.count > 1 ? `${m.name} ${i + 1}` : m.name;
    const shown = [called[m.name] ?? m.name, ...(m.count > 1 ? [i + 1] : [])].join(' ');
    return { name, entrant: { kind: 'monster', id: id('cbt'), name: shown, monster: m.monster, ac: m.ac, maxHp: m.maxHp, reveal: m.reveal } };
  }));
  const fighters = [...heroes, ...foes];
  await send('startCombat', { combat, encounter, combatants: fighters.map((f) => f.entrant) });
  const rolled = fighters.map((f) => ({ id: f.entrant.id, value: INITIATIVE[f.name] ?? OTHER_INITIATIVE }));
  for (const { id: combatant, value } of rolled) await send('setInitiative', { combat, combatant, value });
  await send('nextTurn', { combat, from: null });
  // A tie stays in the order of entry, as at the table.
  return { combat, order: rolled.toSorted((a, b) => b.value - a.value).map((c) => c.id) };
}

/** Passes `turns` turns from the first of round 1. */
async function passTurns(send: Send, { combat, order }: Opened, turns: number): Promise<void> {
  for (let i = 0; i < turns; i++) await send('nextTurn', { combat, from: order[i % order.length] });
}

/** Encounters in every state, and a fight in its second round with a spell that is running out. */
async function makeFights(send: Send, names: ReadonlyMap<string, string>, [vex, brom, kara]: readonly string[], called: Names): Promise<void> {
  const prepare = async (encounter: Prepared): Promise<string> => {
    const key = id('enc');
    const monsters = encounter.monsters.map((m) => ({ ...m, name: called[m.name] ?? m.name }));
    await send('prepareEncounter', { encounter: key, name: called[encounter.name] ?? encounter.name, monsters });
    return key;
  };
  const wolvesId = await prepare(ENCOUNTERS.wolves);
  const millId = await prepare(ENCOUNTERS.mill);
  for (const waiting of [ENCOUNTERS.crypt, ENCOUNTERS.cult, ENCOUNTERS.dragon]) await prepare(waiting);

  const wolves = await openFight(send, wolvesId, ENCOUNTERS.wolves, names, called);
  await passTurns(send, wolves, wolves.order.length);
  await send('endCombat', { combat: wolves.combat });

  const mill = await openFight(send, millId, ENCOUNTERS.mill, names, called);
  await send('castSpell', {
    character: brom, spell: ref('spell', 'bless'), class: ref('class', 'cleric'), pay: { slot: 1 }, concentration: id('con'), coins: null, combat: mill.combat,
    effect: { targets: Object.fromEntries([vex, brom, kara].map((c) => [c, id('eff')])), duration: { rounds: 10, at: 'end' }, lasts: 'removed' },
  });
  await passTurns(send, mill, mill.order.length + 2);
}

/** A party some way into the day, with its encounters and a fight on. */
export async function makeCampaign(page: Page, send: Send, { heroes: extras, only, level = LEVEL, fight, played = {}, called = {} }: Extras): Promise<void> {
  const party = only === true ? extras : [...HEROES.map((h) => ({ ...h, player: h.player ?? played[h.name] ?? null })), ...extras];
  const players = new Map<string, string>();
  for (const name of party.flatMap((h) => h.player ?? [])) {
    const person = random();
    await send('addMember', { person, name });
    players.set(name, person);
  }
  const heroes: string[] = [];
  for (const hero of party) heroes.push(await makeHero(page, send, hero, players, level));
  if (only === true) {
    const keys = new Map<string, string>();
    for (const [name, encounter] of Object.entries(ENCOUNTERS)) {
      const key = id('enc');
      await send('prepareEncounter', { encounter: key, name: encounter.name, monsters: encounter.monsters });
      keys.set(name, key);
    }
    const chosen = fight === undefined ? undefined : keys.get(fight);
    if (fight !== undefined && chosen !== undefined) {
      await openFight(send, chosen, ENCOUNTERS[fight], new Map(heroes.map((character, i) => [character, party[i]?.name ?? ''])));
    }
    return;
  }
  const [vex, brom, kara, ilse] = heroes;

  await send('applyDamage', { character: vex, amount: 9 });
  await send('spendSlot', { character: vex, level: 1 });
  await send('spendSlot', { character: vex, level: 3 });
  await send('applyDamage', { character: kara, amount: 17 });
  await send('addCondition', { character: kara, condition: ref('condition', 'poisoned') });
  await send('setTempHp', { character: ilse, amount: 8 });
  await send('spendSlot', { character: ilse, level: 3 });
  await send('spendSlot', { character: brom, level: 2 });

  await makeFights(send, new Map(heroes.map((character, i) => [character, party[i]?.name ?? ''])), heroes, called);
}
