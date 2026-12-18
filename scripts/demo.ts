// Starts the built program on a throwaway data folder holding a made-up campaign, so every screen has something to
// show. It is made again at every run, and no real campaign is touched. `npm run demo -- <file>` adds packs and the
// characters that use them: `{ "packs": ["<pack file>", ...], "heroes": [Hero, ...] }`, each pack after the ones it
// requires, its path relative to that file.
import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import electronPath from 'electron';
import type { DeskBridge } from '../packages/desktop/src/bridge.ts';

declare const window: { readonly twentide: DeskBridge };

type Args = Readonly<Record<string, unknown>>;
type Send = (type: string, args: Args) => Promise<void>;

const DESKTOP = join(import.meta.dirname, '..', 'packages', 'desktop');
const EXTRAS = process.argv[2] ?? '';
const DATA = join(tmpdir(), 'twentide-demo');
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
    if (item && item.status !== 'sent') throw new Error(`${type} was ${item.status}: ${JSON.stringify(item.reasons ?? item.dropped)}`);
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
    prepared: ['healing-word', 'guiding-bolt', 'spiritual-weapon', 'spirit-guardians'],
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

async function makeHero(send: Send, hero: Hero, players: ReadonlyMap<string, string>): Promise<string> {
  const character = id('chr');
  const cls = ref('class', hero.class);
  const [str, dex, con, int, wis, cha] = hero.abilities;
  await send('createCharacter', {
    id: character, name: hero.name, species: ref('species', hero.species), background: ref('background', hero.background),
    abilities: { str, dex, con, int, wis, cha }, class: cls, hp: 'average',
  });
  for (let level = 2; level <= LEVEL; level++) {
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
  return character;
}

interface Extras {
  readonly packs: readonly string[]
  readonly heroes: readonly Hero[]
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
  }, join(EXTRAS, '..', file));
  const picked = await page.evaluate(() => window.twentide.pickPack());
  if (picked?.problem !== null) throw new Error(`${file} cannot be added: ${picked?.problem} ${picked?.detail}`);
  await page.evaluate(() => window.twentide.addPack());
}

/** Adds the extra packs. Returns the characters that use them. */
async function addExtraPacks(app: ElectronApplication, page: Page): Promise<readonly Hero[]> {
  if (!existsSync(EXTRAS)) return [];
  const extras = JSON.parse(await readFile(EXTRAS, 'utf8')) as Extras;
  for (const file of extras.packs) await addPack(app, page, file);
  return extras.heroes;
}

/** A party some way into the day, and a fight with its first turn begun. */
async function makeCampaign(send: Send, extras: readonly Hero[]): Promise<void> {
  const party = [...HEROES, ...extras];
  const players = new Map<string, string>();
  for (const name of party.flatMap((h) => h.player ?? [])) {
    const person = random();
    await send('addMember', { person, name });
    players.set(name, person);
  }
  const heroes: string[] = [];
  for (const hero of party) heroes.push(await makeHero(send, hero, players));
  const [vex, brom, kara, ilse] = heroes;

  await send('applyDamage', { character: vex, amount: 9 });
  await send('spendSlot', { character: vex, level: 1 });
  await send('spendSlot', { character: vex, level: 3 });
  await send('applyDamage', { character: kara, amount: 17 });
  await send('addCondition', { character: kara, condition: ref('condition', 'poisoned') });
  await send('setTempHp', { character: ilse, amount: 8 });
  await send('spendSlot', { character: ilse, level: 3 });
  await send('spendSlot', { character: brom, level: 2 });

  const combat = id('cmb');
  const fighters = heroes.map((character) => ({ kind: 'character', id: id('cbt'), character }));
  const monsters = [['Goblin 1', 'goblin-warrior'], ['Goblin 2', 'goblin-warrior'], ['Goblin Boss', 'goblin-boss']].map(([name, slug]) => ({
    kind: 'monster', id: id('cbt'), name, monster: ref('monster', slug ?? ''), reveal: 'name',
  }));
  const combatants = [...fighters, ...monsters];
  await send('startCombat', { combat, combatants });
  const initiative = [15, 11, 18, 7, 14, 9, 16];
  for (const [i, c] of combatants.entries()) await send('setInitiative', { combat, combatant: c.id, value: initiative[i] ?? 10 });
  await send('nextTurn', { combat, from: null });
}

await rm(DATA, { recursive: true, force: true });
// A free port, so a program already open does not stop the demo.
const env = { ...process.env, TWENTIDE_PORT: '0' } as Record<string, string>;
const app = await electron.launch({ executablePath: electronPath as unknown as string, args: ['.', `--user-data-dir=${DATA}`], cwd: DESKTOP, env,
  // Playwright would otherwise show the light theme and full motion whatever the system says.
  colorScheme: null, reducedMotion: null,
});
try {
  const closed = app.waitForEvent('close', { timeout: 0 });
  const page = await app.firstWindow();
  await page.waitForSelector('form');
  await page.evaluate(() => window.twentide.create({ name: 'Demo: La Rocca', dmName: 'Sam' }));
  const send = sender(page);
  await makeCampaign(send, await addExtraPacks(app, page));
  console.log('The demo is ready. Quit from the tray icon (closing the window only hides it), or press Ctrl+C here.');
  await closed;
} catch (error) {
  await app.close();
  throw error;
}
