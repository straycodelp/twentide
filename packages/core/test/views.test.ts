// The views: what a player receives never holds another player's private data, the world, or
// anything the DM hid; patches rebuild the next view; the DM sees everything.
import { describe, expect, it } from 'vitest';
import {
  bandOf,
  applyFact,
  applyViewPatch,
  canonicalJson,
  createDice,
  diffViews,
  emptyState,
  history,
  historyPage,
  recentHistory,
  keyId,
  filterReasons,
  resultFor,
  signingKeyFromSeed,
  toBase64Url,
  view,
  type CampaignState,
  type Category,
  type Character,
  type Combat,
  type Command,
  type Dice,
  type DerivedSheet,
  type Effect,
  type Fact,
  type Json,
  type PlayerView,
  type View,
  type ViewContext,
  type Viewer,
} from '../src/index.ts';
import { nonceOf } from './nonce.ts';
import { ALICE, HERO, withHero } from './session.ts';
import { logOf } from './facts.ts';

const SECRET = 'SECRET';
const devicePub = (n: number): string => toBase64Url(signingKeyFromSeed(new Uint8Array(32).fill(n)).publicKey);
const DEVICES = { p1: devicePub(41), p2: devicePub(42), p3: devicePub(43), dm: devicePub(44) } as const;

const sheet = (max: number): DerivedSheet => ({
  level: 1,
  proficiencyBonus: 2,
  hitPoints: { max, hitDice: { d6: 1 } },
  abilities: { str: { score: 10, modifier: 0 }, dex: { score: 10, modifier: 0 }, con: { score: 10, modifier: 0 }, int: { score: 10, modifier: 0 }, wis: { score: 10, modifier: 0 }, cha: { score: 10, modifier: 0 } },
  abilityModifiers: { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 },
  saves: { str: { bonus: 0, proficient: false }, dex: { bonus: 0, proficient: false }, con: { bonus: 0, proficient: false }, int: { bonus: 0, proficient: false }, wis: { bonus: 0, proficient: false }, cha: { bonus: 0, proficient: false } },
  skills: [],
  passivePerception: 10,
  initiative: 0,
  initiativeRolls: [],
  speed: 30,
  movement: {},
  senses: {},
  size: 'medium',
  proficiencies: { armor: [], weapon: [], tool: [], language: [] },
  armorClass: 13,
  attacks: [],
  attacksPerAction: 1,
  attunement: { used: 0, max: 3 },
  features: [],
  traits: [],
  feats: [],
  facts: [],
  critRange: 20,
  featureValues: {},
  spends: {},
  grantedSpells: [],
  conditionImmunities: [],
  spellSlots: [2, 0, 0, 0, 0, 0, 0, 0, 0],
  pactSlots: null,
  shortRestSlots: 'none',
  resources: [],
  spellcasting: [],
  defenses: { resistance: [], immunity: [], vulnerability: [] },
  choices: [],
  improvements: { available: 0, used: 0, feats: [] },
  subclassDue: [],
  overridden: {},
  warnings: [],
});

/** A character whose private fields carry `secret`; what a summary may show carries plain values. */
function character(id: string, owner: string | null, secret: string): Character {
  return {
    id,
    owner,
    npc: false,
    rev: {},
    name: `name-${id}`,
    species: 'srd52:species/human',
    background: `srd52:background/${secret}`,
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    classes: [{ class: 'srd52:class/wizard', subclass: null, levels: 1, hpRolls: [6] }],
    choices: { [`x/${secret}`]: [secret] },
    granted: { [`srd52:feat/${secret}`]: { note: secret } },
    spells: { 'srd52:class/wizard': { cantrips: {}, known: { [secret]: {} }, prepared: {} } },
    arms: { colour: 'blue', second: 'white', pattern: 'bend' },
    text: { backstory: secret, notes: secret, appearance: secret },
    hp: { damage: 0, temp: 0, bonusMax: 0 },
    deathSaves: { successes: 0, failures: 0 },
    hitDice: { used: { [secret]: 1 } },
    exhaustion: 0,
    conditions: { 'srd52:condition/prone': { source: `cmb_${SECRET}hidden` } },
    slots: { used: {}, pactUsed: 0 },
    resources: { [secret]: { used: 1 } },
    concentration: null,
    inspiration: 0, experience: 0, experienceLent: {},
    forms: { active: null },
    inventory: { [`itm_${secret}`]: { entry: `srd52:item/${secret}`, shownAs: null, quantity: 1, charges: 0, used: 0, equipped: false, attuned: false } },
    coins: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
    effects: {
      eff_bless001: {
        source: { kind: 'custom', name: 'Blessing', note: secret, changes: [] },
        cause: { combatant: `cmb_${SECRET}hidden` },
        addedBy: 'dm',
        group: 'eff_bless001',
        concentration: null,
        duration: { rounds: 10, at: 'start' },
        ends: { combat: 'fight1', round: 11, turn: `cmb_${SECRET}hidden`, at: 'start' },
        lasts: 'longRest',
      },
    },
    overrides: {},
  };
}

const combat = (): Combat => ({
  id: 'fight1',
  round: 1,
  turn: `cmb_${SECRET}hidden`,
  order: ['cmb_a', `cmb_${SECRET}hidden`, 'cmb_b', 'cmb_c', 'cmb_d', 'cmb_e'],
  combatants: {
    cmb_a: { kind: 'monster', monster: 'srd52:monster/goblin', name: 'Goblin', initiative: 12, ac: 15, maxHp: 7, damage: 3, conditions: { 'srd52:condition/prone': {} }, reveal: 'name' },
    [`cmb_${SECRET}hidden`]: { kind: 'monster', monster: `srd52:monster/${SECRET}h`, name: SECRET, initiative: 15, ac: 12, maxHp: 30, damage: 0, conditions: { [`srd52:condition/${SECRET}`]: {} }, reveal: 'hidden' },
    cmb_b: { kind: 'monster', monster: 'srd52:monster/orc', name: 'Orc', initiative: 9, ac: 13, maxHp: 15, damage: 10, conditions: {}, reveal: 'band' },
    cmb_c: { kind: 'monster', monster: 'srd52:monster/wolf', name: 'Wolf', initiative: 8, ac: 12, maxHp: 11, damage: 2, conditions: {}, reveal: 'full' },
    cmb_d: { kind: 'monster', monster: null, name: 'Rat', initiative: 3, ac: 10, maxHp: 2, damage: 2, conditions: {}, reveal: 'name' },
    cmb_e: { kind: 'monster', monster: null, name: 'Shade', initiative: 2, ac: null, maxHp: null, damage: 40, conditions: {}, reveal: 'band' },
  },
  timers: {},
});

/** A campaign: p1 is the viewer; p2's and p3's private data, the world and the DM's secrets carry SECRET. */
function campaign(): CampaignState {
  const base = emptyState('cmp_v');
  return {
    ...base,
    campaign: { ...base.campaign, name: 'Keep', packs: { srd52: 'h1', [`dm${SECRET}`]: 'h2' }, roomSecret: 'room' },
    members: { p1: { name: 'Alice', role: 'player' }, p2: { name: 'Bob', role: 'player' }, p3: { name: 'Cleo', role: 'player' }, dm: { name: 'Sam', role: 'dm' } },
    devices: {
      [keyId(DEVICES.p1) as string]: { person: 'p1' },
      [keyId(DEVICES.p2) as string]: { person: 'p2' },
      [keyId(DEVICES.p3) as string]: { person: 'p3' },
    },
    permissions: { table: {}, players: { p2: { text: { mine: 'no' } } } },
    characters: {
      chr_mine: character('chr_mine', 'p1', 'own'),
      chr_bob: character('chr_bob', 'p2', SECRET),
      chr_cleo: character('chr_cleo', 'p3', SECRET),
      chr_free: character('chr_free', null, SECRET),
    },
    world: { notes: { [SECRET]: SECRET } },
    combat: combat(),
  };
}

const ctx = (at: number): ViewContext => ({
  at: { epoch: 'E1', seq: at },
  time: at,
  derived: { chr_mine: sheet(20), chr_bob: sheet(30), chr_cleo: sheet(12), chr_free: sheet(8) },
  playerPacks: new Set(['srd52']),
});
const PLAYER: Viewer = { person: 'p1', isDm: false, session: 'open' };
const playerView = (state: CampaignState, at = 1, viewer = PLAYER) => view(state, viewer, ctx(at)) as PlayerView;

describe("a player's view", () => {
  it('holds their own character whole, and the others as summaries', () => {
    const v = playerView(campaign());
    expect(v.characters['chr_mine']).toMatchObject({ text: { notes: 'own' }, abilities: { str: 10 } });
    expect(v.characters['chr_bob']).toEqual({
      id: 'chr_bob',
      name: 'name-chr_bob',
      owner: 'p2',
      species: 'srd52:species/human',
      classes: [{ class: 'srd52:class/wizard', levels: 1 }],
      arms: { colour: 'blue', second: 'white', pattern: 'bend' },
      conditions: ['srd52:condition/prone'],
      concentration: null,
      effects: [{ entry: null, name: 'Blessing' }],
      hp: { current: 30, max: 30, temp: 0 },
      ac: 13,
    });
    // A hidden monster is neither the cause of an effect on one's own character nor the turn it ends on.
    expect(v.characters['chr_mine']).toMatchObject({ effects: { eff_bless001: { cause: null, ends: { round: 11, turn: null } } } });
    expect(v.me).toEqual({ person: 'p1', role: 'player', characters: ['chr_mine'] });
  });

  it('follows the visibility setting: slots with summary+resources, nothing with none, and none outside a session by default', () => {
    const state = campaign();
    const resources = { ...state, campaign: { ...state.campaign, settings: { ...state.campaign.settings, visibility: { during: 'summary+resources' as const, outside: 'none' as const } } } };
    expect(playerView(resources).characters['chr_bob']).toMatchObject({ slots: { '1': { used: 0, max: 2 } } });
    const none = { ...state, campaign: { ...state.campaign, settings: { ...state.campaign.settings, visibility: { during: 'none' as const, outside: 'none' as const } } } };
    expect(Object.keys(playerView(none).characters)).toEqual(['chr_mine']);
    expect(Object.keys(playerView(state, 1, { ...PLAYER, session: 'closed' }).characters)).toEqual(['chr_mine']);
  });

  it('bands hit points as the rules count Bloodied: at half or less', () => {
    const bands = [20, 19, 11, 10, 1, 0].map((left) => bandOf(left, 20));
    expect(bands).toEqual(['unhurt', 'hurt', 'hurt', 'bloodied', 'bloodied', 'down']);
    expect([bandOf(4, 7), bandOf(3, 7)]).toEqual(['hurt', 'bloodied']);
  });

  it('shows monsters by their reveal; a hidden one and its id never appear', () => {
    const v = playerView(campaign());
    expect(json(v)).not.toContain('goblin');
    expect(v.combat).toEqual({
      id: 'fight1',
      round: 1,
      turn: 'hidden',
      order: ['cmb_a', 'cmb_b', 'cmb_c', 'cmb_d', 'cmb_e'],
      combatants: {
        cmb_a: { kind: 'monster', name: 'Goblin', initiative: 12, down: false, conditions: ['srd52:condition/prone'] },
        cmb_b: { kind: 'monster', name: 'Orc', initiative: 9, down: false, conditions: [], band: 'bloodied' },
        cmb_c: { kind: 'monster', name: 'Wolf', initiative: 8, down: false, conditions: [], band: 'hurt', hp: { current: 9, max: 11 }, entry: 'srd52:monster/wolf' },
        // Down is seen from `name` up; a band needs the hit points.
        cmb_d: { kind: 'monster', name: 'Rat', initiative: 3, down: true, conditions: [] },
        cmb_e: { kind: 'monster', name: 'Shade', initiative: 2, down: false, conditions: [] },
      },
      timers: {},
    });
    expect(v.characters['chr_mine']).toMatchObject({ conditions: { 'srd52:condition/prone': {} } });
  });

  it('names in a fight a character nobody plays, and sends nothing else of it', () => {
    const state = campaign();
    const fighter = (id: string) => ({ kind: 'character' as const, character: id, initiative: 10 });
    const fight = { ...combat(), order: ['cmb_free', 'cmb_bob'], turn: 'cmb_free', combatants: { cmb_free: { ...fighter('chr_free'), reveal: 'name' as const }, cmb_bob: { ...fighter('chr_bob'), reveal: 'name' as const } } };
    const none = { ...state.campaign.settings, visibility: { during: 'none' as const, outside: 'none' as const } };
    for (const settings of [state.campaign.settings, none]) {
      const v = playerView({ ...state, campaign: { ...state.campaign, settings }, combat: fight });
      expect(v.combat?.combatants).toEqual({
        cmb_free: { ...fighter('chr_free'), name: 'name-chr_free' },
        // Another player's character is read from the party, as the visibility setting allows.
        cmb_bob: fighter('chr_bob'),
      });
      expect(Object.keys(v.characters)).not.toContain('chr_free');
      expect(json(v)).not.toContain(SECRET);
    }
  });

  it('carries their own effective row of the matrix, the house rules and the player-visible packs only', () => {
    const v = playerView(campaign());
    expect(v.campaign.settings.permissions).toMatchObject({ advance: { mine: 'approval', others: 'no', table: 'no' } });
    expect(v.campaign.packs).toEqual({ srd52: 'h1' });
  });

  it('a field nobody listed for players stays at the table', () => {
    const s = withHero();
    const hero = s.state.characters[HERO] as Character;
    const hidden = { dmOnly: SECRET };
    const item = { entry: 'srd52:item/shield', shownAs: null, quantity: 1, charges: 0, used: 0, equipped: false, attuned: false, ...hidden };
    const state = { ...s.state, characters: { [HERO]: { ...hero, ...hidden, inventory: { itm_1: item } } } } as CampaignState;
    expect(JSON.stringify(view(state, { person: ALICE, isDm: false, session: 'open' }, { at: null, time: 0, derived: {}, playerPacks: new Set() }))).not.toContain(SECRET);
  });

  it('shows an unidentified item as what it looks like', () => {
    const state = campaign();
    const mine = state.characters['chr_mine'] as Character;
    const cursed = { ...mine, inventory: { itm_1: { entry: 'srd52:item/cursed-sword', shownAs: 'srd52:item/longsword', quantity: 1, charges: 0, used: 0, equipped: false, attuned: false } } };
    const v = playerView({ ...state, characters: { ...state.characters, chr_mine: cursed } });
    expect((v.characters['chr_mine'] as Character).inventory).toEqual({
      itm_1: { entry: 'srd52:item/longsword', shownAs: null, quantity: 1, charges: 0, used: 0, equipped: false, attuned: false },
    });
  });

  it('the DM receives the whole state and every derived sheet', () => {
    const state = campaign();
    expect(view(state, { person: 'dm', isDm: true, session: 'open' }, ctx(1))).toMatchObject({ kind: 'dm', state });
  });
});

// The property test: random facts change a campaign; everything one player is sent along the way is checked.

const TYPES: Readonly<Record<string, Category | 'campaign'>> = { hit: 'play', note: 'text', world: 'world', reveal: 'combat', settings: 'campaign' };
const categoryOf = (type: string): Category | 'campaign' | undefined => TYPES[type];

const pick = <T,>(dice: Dice, items: readonly T[]): T => items[dice.roll(items.length) - 1] as T;

/** One random change, with the effects a handler would have written against `state`. */
function randomEffects(state: CampaignState, dice: Dice): { type: string, effects: Effect[] } {
  const chr = pick(dice, Object.keys(state.characters));
  const target = state.characters[chr] as Character;
  switch (dice.roll(6)) {
    case 1:
      return { type: 'hit', effects: [{ op: 'add', path: ['characters', chr, 'hp', 'damage'], by: dice.roll(5) }] };
    case 2: {
      const value = target.owner === 'p1' ? `own${dice.roll(99)}` : `${SECRET}${dice.roll(99)}`;
      return { type: 'note', effects: [{ op: 'set', path: ['characters', chr, 'text', 'notes'], value, prev: target.text.notes }] };
    }
    case 3: {
      const key = `${SECRET}${dice.roll(1000)}`;
      return { type: 'world', effects: [{ op: 'put', path: ['world', key], value: SECRET, prev: null }] };
    }
    case 4: {
      const id = pick(dice, ['cmb_a', 'cmb_b', 'cmb_c']);
      const now = state.combat?.combatants[id];
      if (!now || now.kind !== 'monster') return { type: 'hit', effects: [] };
      const next = { ...now, reveal: pick(dice, ['name', 'band', 'full'] as const) };
      return { type: 'reveal', effects: [{ op: 'set', path: ['combat', 'combatants', id], value: next as unknown as Json, prev: now as unknown as Json }] };
    }
    case 5: {
      const visibility = state.campaign.settings.visibility;
      const next = { ...visibility, during: pick(dice, ['none', 'summary', 'summary+resources'] as const) };
      return { type: 'settings', effects: [{ op: 'set', path: ['campaign', 'settings', 'visibility'], value: next as unknown as Json, prev: visibility as unknown as Json }] };
    }
    default:
      return { type: 'hit', effects: [{ op: 'add', path: ['characters', chr, 'slots', 'used', '1'], by: 1 }] };
  }
}

const command = (dev: string, n: number, type: string, args: Record<string, unknown>): Command =>
  ({ v: 1, id: { dev, nonce: nonceOf(n) }, campaign: 'cmp_v', type, args, base: { epoch: 'E1', seq: 1 }, at: 'x', sig: 's' }) as Command;

/** A random fact: accepted with effects, or rejected or pending with reasons, some of them built from secrets. */
function randomFact(state: CampaignState, dice: Dice, seq: number): Fact {
  const who = pick(dice, ['p1', 'p2', 'p3', 'dm'] as const);
  const { type, effects } = randomEffects(state, dice);
  const args = who === 'p1' ? { amount: dice.roll(9) } : { amount: dice.roll(9), note: SECRET };
  const outcome = dice.roll(4);
  const base = { epoch: 'E1', seq, prev: 'p', sv: 1, time: seq, kind: 'command' as const, command: command(DEVICES[who], seq, type, args), sig: 's' };
  if (outcome === 1) return { ...base, status: 'rejected', effects: [], reasons: [{ code: 'immune', params: { monster: SECRET } }] } as Fact;
  if (outcome === 2) return { ...base, status: 'pending', effects: [], reasons: [{ code: 'permission' }] } as Fact;
  return { ...base, status: 'accepted', effects } as Fact;
}

const json = (value: unknown): string => canonicalJson(value as Json);

describe('nothing a player receives holds what they may not see (property)', () => {
  it.each(Array.from({ length: 20 }, (_, i) => i + 1))('random campaign %i: views, patches, history, results, close', async (seed) => {
    const dice = createDice(new Uint8Array(32).fill(seed));
    let state = campaign();
    const facts: Fact[] = [];
    const sent: unknown[] = [];
    let previous: View = playerView(state);
    sent.push(previous);
    for (let seq = 1; seq <= 60; seq++) {
      const fact = randomFact(state, dice, seq);
      state = applyFact(state, fact);
      facts.push(fact);
      const next = playerView(state, seq);
      const ops = diffViews(previous, next);
      if (ops) {
        expect(applyViewPatch(previous, ops)).toEqual(next);
        sent.push(ops);
      } else sent.push(next);
      sent.push(history(state, [fact], PLAYER, { categoryOf }), recentHistory(state, facts, PLAYER, { categoryOf }), await historyPage(state, logOf(facts), { before: null, at: null }, PLAYER, { categoryOf }));
      if (fact.command?.id.dev === DEVICES.p1) sent.push(resultFor(fact, PLAYER));
      previous = next;
    }
    // The session closes: the outside-session view, as a patch and whole, and the history as filtered now.
    const closed: Viewer = { ...PLAYER, session: 'closed' };
    const outside = playerView(state, 61, closed);
    sent.push(diffViews(previous, outside) ?? outside, outside, history(state, facts, closed, { categoryOf }));

    expect(json(sent)).not.toContain(SECRET);
    expect(json(outside)).not.toContain('chr_bob');
  });

  it('the stream does carry what the player may see, so the test above is not empty', () => {
    const dice = createDice(new Uint8Array(32).fill(1));
    let state = campaign();
    const facts: Fact[] = [];
    for (let seq = 1; seq <= 60; seq++) {
      const fact = randomFact(state, dice, seq);
      state = applyFact(state, fact);
      facts.push(fact);
    }
    const entries = history(state, facts, PLAYER, { categoryOf });
    expect(entries.some((e) => e.author === 'p1')).toBe(true);
    expect(entries.some((e) => e.author !== 'p1')).toBe(true);
    const own = facts.find((f) => f.command?.id.dev === DEVICES.p1 && f.status === 'rejected');
    expect(own && resultFor(own, PLAYER)?.reasons).toEqual([{ code: 'notPossible' }]);
  });
});

describe('reasons a player reads', () => {
  it('keeps the dead and the missing combatant with the target they name', () => {
    const reasons = [{ code: 'dead', params: { character: 'c1' } }, { code: 'noCombatant', params: { combatant: 'm1' } }];
    expect(filterReasons(reasons, PLAYER)).toEqual(reasons);
  });
});

describe('history and results for the DM', () => {
  it('the DM sees every fact and every reason', () => {
    const fact = randomFact(campaign(), createDice(new Uint8Array(32).fill(3)), 1);
    const dm: Viewer = { person: 'dm', isDm: true, session: 'open' };
    expect(history(campaign(), [fact], dm, { categoryOf })).toHaveLength(1);
    const rejected = { ...fact, status: 'rejected', effects: [], reasons: [{ code: 'immune', params: { monster: 'x' } }] } as Fact;
    expect(resultFor(rejected, dm)?.reasons).toEqual([{ code: 'immune', params: { monster: 'x' } }]);
  });
});

describe('diffs', () => {
  it('nothing changed gives no operations; a large change gives a full view', () => {
    const state = campaign();
    expect(diffViews(playerView(state), playerView(state))).toEqual([]);
    const bare = { ...state, characters: {}, combat: null };
    expect(diffViews(playerView(bare), playerView(state))).toBeNull();
  });
});
