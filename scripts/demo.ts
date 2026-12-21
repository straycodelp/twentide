// Starts the built program on a throwaway data folder holding a made-up campaign, so every screen has something to
// show. The data is entered with the program's own commands, through the same bridge the DM's window uses, and is
// made again at every run. No real campaign is touched. `npm run demo -- <file>` adds packs and the
// characters that use them: `{ "packs": ["<pack file>", ...], "heroes": [Hero, ...] }`, each pack after the ones it
// requires, its path relative to that file.
import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import electronPath from 'electron';
import type { Encounter, EncounterMonster } from '../packages/core/src/index.ts';
import type { DeskBridge } from '../packages/desktop/src/bridge.ts';
import { makeChoices } from './choices.ts';

declare const window: { readonly twentide: DeskBridge };

type Args = Readonly<Record<string, unknown>>;
type Send = (type: string, args: Args) => Promise<void>;

const DESKTOP = join(import.meta.dirname, '..', 'packages', 'desktop');
const EXTRAS_FILE = process.argv[2];
const ANSWER_MS = 10_000;
const LEVEL = 5;

const random = (): string => randomBytes(16).toString('base64url');
const id = (prefix: string): string => `${prefix}_${random()}`;
/** An SRD entry by its slug, or another pack's by its whole id. */
const ref = (kind: string, slug: string): string => (slug.includes(':') ? slug : `srd52:${kind}/${slug}`);

/** Sends one command and waits for the table's answer: a demo that half works would mislead. */
const sender = (page: Page): Send => async (type, args) => {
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

interface Extras {
  readonly packs: readonly string[]
  readonly heroes: readonly Hero[]
  /** The characters of the file alone, with the encounters ready and no fight started. */
  readonly only?: boolean
  /** The level every character reaches; 5 when absent. */
  readonly level?: number
  /** An encounter to start with the characters, by its key in ENCOUNTERS. */
  readonly fight?: keyof typeof ENCOUNTERS
}

/** Adds one pack file as the DM does, answering the file dialog with it. */
async function addPack(app: ElectronApplication, page: Page, file: string): Promise<void> {
  // Once: the dialog is the DM's own afterwards.
  await app.evaluate(({ dialog }, path) => {
    const real = dialog.showOpenDialog;
    dialog.showOpenDialog = (async () => {
      dialog.showOpenDialog = real;
      return { canceled: false, filePaths: [path] };
    }) as typeof real;
  }, file);
  const picked = await page.evaluate(() => window.twentide.pickPack());
  if (picked?.problem !== null) throw new Error(`${file} cannot be added: ${picked?.problem} ${picked?.detail}`);
  await page.evaluate(() => window.twentide.addPack());
}

/** Adds the packs of the file given on the command line. Returns the characters that use them. */
async function addExtras(app: ElectronApplication, page: Page): Promise<Extras> {
  if (EXTRAS_FILE === undefined) return { packs: [], heroes: [] };
  const list = resolve(EXTRAS_FILE);
  const extras = JSON.parse(await readFile(list, 'utf8')) as Extras;
  for (const file of extras.packs) await addPack(app, page, join(dirname(list), file));
  return extras;
}

const monster = (name: string, slug: string | null, count = 1, reveal: EncounterMonster['reveal'] = 'name'): EncounterMonster => ({
  name, monster: slug === null ? null : ref('monster', slug), count, reveal,
});

type Prepared = Omit<Encounter, 'id' | 'concluded'>;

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
async function openFight(send: Send, encounter: string, { monsters }: Prepared, names: ReadonlyMap<string, string>): Promise<Opened> {
  const combat = id('cmb');
  const heroes = [...names].map(([character, name]) => ({ name, entrant: { kind: 'character', id: id('cbt'), character } }));
  const foes = monsters.flatMap((m) => Array.from({ length: m.count }, (_, i) => {
    const name = m.count > 1 ? `${m.name} ${i + 1}` : m.name;
    return { name, entrant: { kind: 'monster', id: id('cbt'), name, monster: m.monster, reveal: m.reveal } };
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
async function makeFights(send: Send, names: ReadonlyMap<string, string>, [vex, brom, kara]: readonly string[]): Promise<void> {
  const prepare = async (encounter: Prepared): Promise<string> => {
    const key = id('enc');
    await send('prepareEncounter', { encounter: key, name: encounter.name, monsters: encounter.monsters });
    return key;
  };
  const wolvesId = await prepare(ENCOUNTERS.wolves);
  const millId = await prepare(ENCOUNTERS.mill);
  for (const waiting of [ENCOUNTERS.crypt, ENCOUNTERS.cult, ENCOUNTERS.dragon]) await prepare(waiting);

  const wolves = await openFight(send, wolvesId, ENCOUNTERS.wolves, names);
  await passTurns(send, wolves, wolves.order.length);
  await send('endCombat', { combat: wolves.combat });

  const mill = await openFight(send, millId, ENCOUNTERS.mill, names);
  await send('castSpell', {
    character: brom, spell: ref('spell', 'bless'), class: ref('class', 'cleric'), pay: { slot: 1 }, concentration: id('con'), coins: null, combat: mill.combat,
    effect: { targets: Object.fromEntries([vex, brom, kara].map((c) => [c, id('eff')])), duration: { rounds: 10, at: 'end' }, lasts: 'removed' },
  });
  await passTurns(send, mill, mill.order.length + 2);
}

/** A party some way into the day, with its encounters and a fight on. */
async function makeCampaign(page: Page, send: Send, { heroes: extras, only, level = LEVEL, fight }: Extras): Promise<void> {
  const party = only === true ? extras : [...HEROES, ...extras];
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

  await makeFights(send, new Map(heroes.map((character, i) => [character, party[i]?.name ?? ''])), heroes);
}

// A folder of its own, so several demos can be open together.
const data = await mkdtemp(join(tmpdir(), 'twentide-demo-'));
// A free port, so a program already open does not stop the demo.
const env = { ...process.env, TWENTIDE_PORT: '0' } as Record<string, string>;
const app = await electron.launch({ executablePath: electronPath as unknown as string, args: ['.', `--user-data-dir=${data}`], cwd: DESKTOP, env,
  // Playwright would otherwise show the light theme and full motion whatever the system says.
  colorScheme: null, reducedMotion: null,
});
try {
  const closed = app.waitForEvent('close', { timeout: 0 });
  const page = await app.firstWindow();
  await page.waitForSelector('form');
  await page.evaluate(() => window.twentide.create({ name: 'Demo: La Rocca', dmName: 'Sam' }));
  const send = sender(page);
  await makeCampaign(page, send, await addExtras(app, page));
  console.log('The demo is ready. Quit from the tray icon (closing the window only hides it), or press Ctrl+C here.');
  await closed;
  await rm(data, { recursive: true, force: true, maxRetries: 5 });
} catch (error) {
  await app.close();
  throw error;
}
