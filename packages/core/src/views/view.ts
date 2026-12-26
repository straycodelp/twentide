// View function. Player views are built from allowlists only.
import { commandKey } from '../log/command.ts';
import type { Command } from '../log/types.ts';
import { cellFor, requestsFor } from '../permissions/matrix.ts';
import type { DerivedSheet } from '../rules/types.ts';
import type { ActiveEffect, CampaignState, Category, Character, CharacterId, Combat, Combatant, CreatureRef, ItemInstance, PermissionRow, PersonId, Scope, Stash, Visibility } from '../state/types.ts';
import { notesOf } from '../state/journal.ts';
import { isNpc, isNpcId, revealOf } from '../state/reveal.ts';
import { keyId } from '../trust/keys.ts';
import { seenItems } from './seen.ts';
import type { Band, CharacterInFight, CharacterSummary, CombatView, HistoryEntry, Life, MonsterView, PendingView, PlayerView, RecentHistory, View, ViewContext, Viewer } from './types.ts';

const CATEGORIES: readonly Category[] = ['play', 'inventory', 'acquire', 'override', 'spells', 'build', 'advance', 'text', 'combat', 'world', 'homebrew'];
const SCOPES: readonly Scope[] = ['mine', 'others', 'table'];

/** The visibility setting that applies now. */
export const visibilityNow = (state: CampaignState, viewer: Viewer): Visibility['during'] =>
  viewer.session === 'open' ? state.campaign.settings.visibility.during : state.campaign.settings.visibility.outside;

/** The person who signed `command`, as the state knows them; null for a device the state does not list. */
export function authorPerson(state: CampaignState, command: Pick<Command, 'id'>): PersonId | null {
  const id = keyId(command.id.dev);
  if (id === null || !Object.hasOwn(state.devices, id)) return null;
  return state.devices[id]?.person ?? null;
}

function ownRow(state: CampaignState, person: PersonId): PermissionRow {
  const { table, players } = state.permissions;
  const override = Object.hasOwn(players, person) ? players[person] : undefined;
  return Object.fromEntries(
    CATEGORIES.map((c) => [
      c,
      {
        ...Object.fromEntries(SCOPES.map((s) => [s, cellFor(override, table, c, s)])),
        // Unset means on, so the row says only where a player may not ask.
        ...(requestsFor(override, table, c) === 'off' && { requests: 'off' }),
      },
    ]),
  ) as PermissionRow;
}

/** The combatants a player may see: all but the hidden ones. */
function shownCombatants({ combat, characters }: Pick<CampaignState, 'combat' | 'characters'>): ReadonlySet<string> {
  if (!combat) return new Set();
  return new Set(
    combat.order.filter((id) => {
      const c = combat.combatants[id];
      return c !== undefined && revealOf(characters, c) !== 'hidden';
    }),
  );
}

type Listed<T> = Readonly<Record<keyof T, true>>;

/** What a player receives of their own character, item and effect: a new field has to be listed here to compile. */
const OWN_CHARACTER: Listed<Character> = {
  id: true, owner: true, npc: true, rev: true, archived: true, name: true, species: true, background: true, abilities: true, classes: true, choices: true, granted: true,
  spells: true, text: true, arms: true, hp: true, deathSaves: true, hitDice: true, exhaustion: true, conditions: true, slots: true,
  resources: true, concentration: true, inspiration: true, experience: true, experienceLent: true, forms: true, inventory: true, coins: true, effects: true, overrides: true,
};
const OWN_ITEM: Listed<ItemInstance> = { entry: true, shownAs: true, quantity: true, charges: true, used: true, equipped: true, attuned: true, lasts: true };
const OWN_EFFECT: Listed<ActiveEffect> = {
  source: true, cause: true, addedBy: true, group: true, concentration: true, duration: true, ends: true, lasts: true, given: true,
};

const only = <T extends object>(value: T, listed: Listed<T>): T =>
  Object.fromEntries(Object.entries(value).filter(([field]) => Object.hasOwn(listed, field))) as T;

/** Items as a player receives them: one not identified is what it looks like. */
const playerItems = (inventory: Character['inventory']): Character['inventory'] =>
  Object.fromEntries(Object.entries(seenItems(inventory)).map(([id, item]) => [id, only(item, OWN_ITEM)]));

const stashView = ({ inventory, coins: { cp, sp, ep, gp, pp } }: Stash): Stash => ({ inventory: playerItems(inventory), coins: { cp, sp, ep, gp, pp } });

/**
 * An own character as stored, except that an unidentified item shows what it looks like, and a condition's
 * source is removed when it is a combatant the player does not see.
 */
function ownCharacter(c: Character, shown: ReadonlySet<string>, characters: CampaignState['characters']): Character {
  const unknown = (cause: CreatureRef): boolean => ('combatant' in cause ? !shown.has(cause.combatant) : isNpcId(characters, cause.character));
  const inventory = playerItems(c.inventory);
  const conditions = Object.fromEntries(
    Object.entries(c.conditions).map(([id, cond]) => [id, cond.source === undefined || shown.has(cond.source) ? cond : {}]),
  );
  // Who is hidden is neither the cause of an effect nor the turn it ends on; an `npc` is never the cause, in a fight or out of it.
  const effects = Object.fromEntries(
    Object.entries(c.effects).map(([id, e]) => {
      const cause = e.cause && unknown(e.cause) ? null : e.cause;
      const ends = e.ends && e.ends.turn !== null && !shown.has(e.ends.turn) ? { ...e.ends, turn: null } : e.ends;
      return [id, { ...only(e, OWN_EFFECT), cause, ends }];
    }),
  );
  return { ...only(c, OWN_CHARACTER), inventory, conditions, effects };
}

function summary(c: Character, sheet: DerivedSheet | undefined, level: 'summary' | 'summary+resources'): CharacterSummary {
  const base: CharacterSummary = {
    id: c.id,
    name: c.name,
    owner: c.owner,
    species: c.species,
    classes: c.classes.map((x) => ({ class: x.class, levels: x.levels })),
    arms: c.arms,
    conditions: Object.keys(c.conditions),
    concentration: c.concentration?.spell ?? null,
    effects: Object.values(c.effects).map((e) => (e.source.kind === 'custom' ? { entry: null, name: e.source.name } : { entry: e.source.entry, name: null })),
  };
  if (!sheet) return base;
  const max = sheet.hitPoints.max + c.hp.bonusMax;
  const life = lifeOf(c, max);
  const withSheet = { ...base, hp: { current: Math.max(0, max - c.hp.damage), max, temp: c.hp.temp }, ...(life && { life }), ac: sheet.armorClass };
  if (level !== 'summary+resources') return withSheet;
  const slots = Object.fromEntries(
    sheet.spellSlots.flatMap((count, i) => (count > 0 ? [[String(i + 1), { used: c.slots.used[String(i + 1)] ?? 0, max: count }]] : [])),
  );
  return { ...withSheet, slots };
}

/** The entries of `me` and their characters, without what happened to the others. */
function ownHistory(entries: RecentHistory, me: PlayerView['me']): RecentHistory {
  const mine = new Set<unknown>(me.characters);
  const nameless = ({ turn, ...e }: HistoryEntry): HistoryEntry => {
    const character = turn?.of?.character;
    return { ...e, ...(turn && { turn: character === undefined || mine.has(character) ? turn : { ...turn, of: { character } } }) };
  };
  return Object.fromEntries(
    Object.entries(entries).flatMap(([key, e]): [string, HistoryEntry][] => {
      if (e.author === me.person || e.author === 'table') return [[key, nameless(e)]];
      if (!Object.values(e.summary).some((value) => mine.has(value))) return [];
      const { targets, ...kept } = e;
      const own = targets?.filter((t) => 'character' in t.target && mine.has(t.target.character)) ?? [];
      const summary = Object.fromEntries(Object.entries(e.summary).filter(([, value]) => mine.has(value)));
      return [[key, { ...nameless(kept), summary, ...(own.length > 0 ? { targets: own } : {}) }]];
    }),
  );
}

/**
 * A stored player view reduced to what the "outside a session" setting allows of the other characters: what a
 * client applies itself when it could not hear the session close.
 */
export function outsideView(v: PlayerView): PlayerView {
  const level = v.campaign.settings.visibility.outside;
  const mine = new Set(v.me.characters);
  const characters = Object.fromEntries(
    Object.entries(v.characters).flatMap(([id, c]): [string, Character | CharacterSummary][] => {
      if (mine.has(id as CharacterId)) return [[id, c]];
      if (level === 'none') return [];
      const { slots: _slots, ...kept } = c as CharacterSummary;
      return [[id, kept]];
    }),
  );
  return { ...v, characters, history: level === 'none' ? ownHistory(v.history, v.me) : v.history };
}

const SAVES = 3;

/** Whether a character whose maximum is `max` is dying, stable or dead; undefined when it is up. */
export function lifeOf({ hp, deathSaves }: Pick<Character, 'hp' | 'deathSaves'>, max: number): Life | undefined {
  if (deathSaves.failures >= SAVES) return 'dead';
  if (hp.damage < max) return undefined;
  return deathSaves.successes >= SAVES ? 'stable' : 'dying';
}

/** The band of hit points `left` of `max`. */
export function bandOf(left: number, max: number): Band {
  if (left <= 0) return 'down';
  if (left >= max) return 'unhurt';
  return 2 * left > max ? 'hurt' : 'bloodied';
}

function monsterView(c: Extract<Combatant, { kind: 'monster' }>): MonsterView {
  const left = c.maxHp === null ? null : Math.max(0, c.maxHp - c.damage);
  const named: MonsterView = { kind: 'monster', name: c.name, initiative: c.initiative, down: left === 0, conditions: Object.keys(c.conditions) };
  if (c.reveal === 'name' || c.maxHp === null || left === null) return named;
  const banded = { ...named, band: bandOf(left, c.maxHp) };
  if (c.reveal !== 'full') return banded;
  return { ...banded, hp: { current: left, max: c.maxHp }, ...(c.monster === null ? {} : { entry: c.monster }) };
}

/** A character nobody plays is the DM's, and no player receives it: in a fight its name is said, and of an `npc` what a monster shows. */
function fighterView({ kind, character: id, initiative, reveal }: Extract<Combatant, { kind: 'character' }>, characters: CampaignState['characters'], derived: ViewContext['derived']): CharacterInFight {
  const c = Object.hasOwn(characters, id) ? characters[id] : undefined;
  const fighter: CharacterInFight = { kind, character: id, initiative };
  if (c?.owner !== null) return fighter;
  if (!isNpc(c)) return { ...fighter, name: c.name };
  const sheet = Object.hasOwn(derived, id) ? derived[id] : undefined;
  const max = sheet ? sheet.hitPoints.max + c.hp.bonusMax : null;
  const band = max === null ? undefined : bandOf(max - c.hp.damage, max);
  return { ...fighter, name: c.name, down: band === 'down', conditions: Object.keys(c.conditions), ...(band !== undefined && reveal !== 'name' && { band }) };
}

/** Combat as a player sees it: the hidden absent, the others by their reveal. */
function combatView(combat: Combat, characters: CampaignState['characters'], derived: ViewContext['derived']): CombatView {
  const visible = shownCombatants({ combat, characters });
  const shown = combat.order.filter((id) => visible.has(id));
  const combatants = Object.fromEntries(
    shown.flatMap((id) => {
      const c = combat.combatants[id];
      return c ? [[id, c.kind === 'character' ? fighterView(c, characters, derived) : monsterView(c)] as const] : [];
    }),
  );
  const turn = combat.turn === null ? null : shown.includes(combat.turn) ? combat.turn : 'hidden';
  return { id: combat.id, round: combat.round, turn, order: shown, combatants, timers: combat.timers };
}

function pendingView(state: CampaignState, key: string): PendingView | null {
  const p = state.pending[key];
  if (!p) return null;
  return {
    command: key,
    type: p.command.type,
    args: p.command.args,
    author: authorPerson(state, p.command),
    why: p.why,
    ...(p.exceptions ? { exceptions: p.exceptions } : {}),
    at: p.at,
  };
}

/** Whether a player sees `c` as one of the party: another player's character. One nobody plays is the DM's. */
export const inParty = (c: Character, viewer: Viewer): boolean => c.owner !== null && c.owner !== viewer.person;

/** What `viewer` may see of the other characters now. */
function others(state: CampaignState, viewer: Viewer, ctx: ViewContext): Record<string, CharacterSummary> {
  const level = visibilityNow(state, viewer);
  if (level === 'none') return {};
  return Object.fromEntries(
    Object.values(state.characters)
      .filter((c) => !c.archived && inParty(c, viewer))
      .map((c) => [c.id, summary(c, Object.hasOwn(ctx.derived, c.id) ? ctx.derived[c.id] : undefined, level)]),
  );
}

function playerView(state: CampaignState, viewer: Viewer, ctx: ViewContext): PlayerView {
  const mine = Object.values(state.characters).filter((c) => c.owner === viewer.person && !c.archived);
  const pending = Object.keys(state.pending)
    .filter((key) => {
      const p = state.pending[key];
      return p !== undefined && authorPerson(state, p.command) === viewer.person && commandKey(p.command) === key;
    })
    .flatMap((key) => {
      const p = pendingView(state, key);
      return p ? [[key, p] as const] : [];
    });
  const member = Object.hasOwn(state.members, viewer.person) ? state.members[viewer.person] : undefined;
  const { campaign } = state;
  return {
    kind: 'player',
    at: ctx.at,
    time: ctx.time,
    campaign: {
      id: campaign.id,
      name: campaign.name,
      settings: {
        permissions: ownRow(state, viewer.person),
        houseRules: Object.keys(campaign.houseRules).toSorted(),
        visibility: campaign.settings.visibility,
        conflictWinner: campaign.settings.conflictWinner,
        ...(campaign.settings.advancement && { advancement: campaign.settings.advancement }),
      },
      packs: Object.fromEntries(Object.entries(campaign.packs).filter(([id]) => ctx.playerPacks.has(id))),
      roomSecret: campaign.roomSecret,
    },
    me: { person: viewer.person, role: member?.role ?? 'player', characters: mine.map((c) => c.id) },
    members: Object.fromEntries(Object.entries(state.members).map(([id, m]) => [id, { name: m.name, role: m.role }])),
    characters: { ...others(state, viewer, ctx), ...Object.fromEntries(mine.map((c) => [c.id, ownCharacter(c, shownCombatants(state), state.characters)])) },
    stash: stashView(state.stash),
    journal: Object.fromEntries(notesOf(state).flatMap(({ id, title, date, text, revealed }) => (revealed ? [[id, { title, date, text }]] : []))),
    combat: state.combat ? combatView(state.combat, state.characters, ctx.derived) : null,
    pending: Object.fromEntries(pending),
    history: ctx.history ?? {},
  };
}

/** The view of `viewer`. */
export function view(state: CampaignState, viewer: Viewer, ctx: ViewContext): View {
  if (viewer.isDm) return { kind: 'dm', at: ctx.at, time: ctx.time, state, derived: ctx.derived };
  return playerView(state, viewer, ctx);
}
