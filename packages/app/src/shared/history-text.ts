// What a line of the history or a request is about, in words, for the DM and for the players.
import { keyId, noteOf, type CampaignState, type HistoryEntry, type HistoryTarget } from '@twentide/core';
import type { Content } from '../content.ts';
import type { Translate } from '../i18n/index.ts';
import { correctionText } from './correction-text.ts';
import { commandLabel } from './outcome.ts';

/** The creatures a screen knows: the DM's whole state, or a player's view. */
export interface Known {
  readonly characters: Readonly<Record<string, { readonly name: string, readonly inventory?: Readonly<Record<string, { readonly entry: string }>> }>>
  readonly stash?: { readonly inventory: Readonly<Record<string, { readonly entry: string }>> }
  /** The DM's alone. */
  readonly members?: CampaignState['members']
  readonly devices?: CampaignState['devices']
  readonly world?: CampaignState['world']
  readonly combat: { readonly combatants: Readonly<Record<string, { readonly kind: 'character', readonly character: string, readonly name?: string } | { readonly kind: 'monster', readonly name: string }>> } | null
}

const COIN_KEYS = { pp: 'coin.pp', gp: 'coin.gp', ep: 'coin.ep', sp: 'coin.sp', cp: 'coin.cp' } as const;

const STASH = 'stash';

/** Who holds items: a character by id, or the party's stash. */
const itemsOf = (known: Known, holder: unknown): Readonly<Record<string, { readonly entry: string }>> | undefined =>
  holder === STASH ? known.stash?.inventory : typeof holder === 'string' ? known.characters[holder]?.inventory : undefined;

/** The item a command names: a new entry, or an instance somebody holds. One that was given is found where it went, or where it still is. */
function itemOf(content: Content, known: Known, args: Readonly<Record<string, unknown>>, locale: 'en' | 'it'): string | undefined {
  if (typeof args['item'] === 'string') return content.nameOf(args['item'], locale);
  const at = (holder: unknown, id: unknown): string | undefined => (typeof id === 'string' ? itemsOf(known, holder)?.[id]?.entry : undefined);
  const entry = at(args['stash'] === undefined ? args['character'] : STASH, args['instance']) ?? at(args['to'], args['id']) ?? at(args['from'], args['instance']);
  return entry === undefined ? undefined : content.nameOf(entry, locale);
}

function coinsOf(t: Translate, coins: unknown): string | undefined {
  if (typeof coins !== 'object' || coins === null) return undefined;
  const parts = Object.entries(coins).flatMap(([coin, n]) => (typeof n === 'number' && Object.hasOwn(COIN_KEYS, coin) ? [`${n} ${t(COIN_KEYS[coin as keyof typeof COIN_KEYS])}`] : []));
  return parts.length > 0 ? parts.join(' ') : undefined;
}

/** What a feature makes, each with how many. */
function madeOf(content: Content, items: unknown, locale: 'en' | 'it'): string | undefined {
  if (typeof items !== 'object' || items === null) return undefined;
  const parts = Object.values(items).flatMap((made: unknown) => {
    const { item, quantity } = (made ?? {}) as Record<string, unknown>;
    if (typeof item !== 'string') return [];
    return [`${content.nameOf(item, locale)}${typeof quantity === 'number' && quantity > 1 ? ` ×${quantity}` : ''}`];
  });
  return parts.length > 0 ? parts.join(', ') : undefined;
}

/** The player a command is about, by themselves or by their device; undefined for one no longer in the campaign. */
function memberOf({ members = {}, devices = {} }: Known, { person, device }: Readonly<Record<string, unknown>>): string | undefined {
  const id = typeof person === 'string' ? person : typeof device === 'string' ? devices[keyId(device) ?? '']?.person : undefined;
  return id === undefined || !Object.hasOwn(members, id) ? undefined : members[id]?.name;
}

/** The character and what else a command names, as words. */
export function about(t: Translate, content: Content, known: Known, args: Readonly<Record<string, unknown>>, locale: 'en' | 'it'): string {
  // An import carries the whole character, under no id of this campaign.
  const carried = args['character'] as { readonly name?: unknown } | string | null | undefined;
  const character = typeof carried === 'string' ? characterName(known, carried) : typeof carried?.name === 'string' ? carried.name : undefined;
  const item = itemOf(content, known, args, locale);
  const holder = (id: unknown): string => (id === STASH ? t('stash.name') : (known.characters[String(id)]?.name ?? '?'));
  const hands = typeof args['from'] === 'string' && typeof args['to'] === 'string' ? `${holder(args['from'])} → ${holder(args['to'])}` : undefined;
  const stash = args['stash'] === undefined ? undefined : t('stash.name');
  const quantity = typeof args['quantity'] === 'number' && args['quantity'] > 1 ? `×${args['quantity']}` : undefined;
  const coins = coinsOf(t, args['coins']);
  const cls = typeof args['class'] === 'string' ? content.nameOf(args['class'], locale) : undefined;
  // A correction names its subclass among the changes; a choice names it here.
  const subclass = typeof args['subclass'] === 'string' && args['field'] === undefined ? content.nameOf(args['subclass'], locale) : undefined;
  const name = typeof args['name'] === 'string' ? args['name'] : undefined;
  // An entry of the journal by its title, as written or as it is now.
  const note = typeof args['title'] === 'string' ? args['title'] : typeof args['id'] === 'string' && known.world ? noteOf({ world: known.world }, args['id'])?.title : undefined;
  const used = ['spell', 'feature', 'option'].flatMap((k) => (typeof args[k] === 'string' ? [content.nameOf(args[k], locale)] : []));
  const condition = typeof args['condition'] === 'string' ? content.nameOf(args['condition'], locale) : undefined;
  const entry = typeof args['entry'] === 'string' ? content.nameOf(args['entry'], locale) : undefined;
  const level = typeof args['level'] === 'number' ? t('sheet.slotLevel', { level: String(args['level']) }) : undefined;
  const numbers = ['amount', 'die', 'roll'].flatMap((k) => (typeof args[k] === 'number' || typeof args[k] === 'string' ? [String(args[k])] : []));
  const via = args['via'] === 'account' ? t('history.byAccount') : undefined;
  return [character ?? name, name === undefined ? memberOf(known, args) : undefined, via, note, stash, hands, cls, subclass, entry, ...used, condition, level, item, quantity, madeOf(content, args['items'], locale), coins, ...numbers, ...correctionText(t, content.nameOf, args, locale)].filter(Boolean).join(' · ');
}

/** The targets of a command on several creatures, each with its amount; one gone from the fight is a question mark. */
function targetsText(known: Known, targets: readonly HistoryTarget[] | undefined): string | undefined {
  if (targets === undefined) return undefined;
  return targets
    .map(({ target, amount, name: named }) => {
      const name = 'character' in target ? characterName(known, target.character) : (combatantName(known, target.combatant) ?? named);
      return `${name ?? '?'}: ${amount}`;
    })
    .join(', ');
}

/** One nobody plays reaches a player in the fight alone. */
function characterName(known: Known, id: string): string | undefined {
  const inFight = Object.values(known.combat?.combatants ?? {}).find((c) => c.kind === 'character' && c.character === id);
  return known.characters[id]?.name ?? inFight?.name;
}

function combatantName(known: Known, combatant: string): string | undefined {
  const c = known.combat !== null && Object.hasOwn(known.combat.combatants, combatant) ? known.combat.combatants[combatant] : undefined;
  return c?.kind === 'character' ? (known.characters[c.character]?.name ?? c.name) : c?.name;
}

/** The creatures a group's event names: `character`, `character2`, `combatant`... */
function creatures(known: Known, summary: HistoryEntry['summary']): string | undefined {
  const names = Object.entries(summary).flatMap(([key, id]) => {
    if (/^character\d+$/.test(key)) return [characterName(known, String(id)) ?? '?'];
    return /^combatant\d*$/.test(key) ? [combatantName(known, String(id)) ?? (typeof summary['named'] === 'string' ? summary['named'] : '?')] : [];
  });
  return names.length > 0 ? names.join(', ') : undefined;
}

/** What an entry is about: the command it decided or undid, what it names, its targets and the saves it asks for. */
export function entryText(t: Translate, content: Content, known: Known, e: HistoryEntry, locale: 'en' | 'it'): string {
  const of = typeof e.summary['of'] === 'string' ? commandLabel(t, e.summary['of']) : undefined;
  const targets = targetsText(known, e.targets);
  // The targets already name the creatures, each with its amount.
  const { character: touched, ...rest } = e.summary;
  const caster = typeof e.summary['caster'] === 'string' ? known.characters[e.summary['caster']]?.name : undefined;
  // What reached a character from somebody else: first who did it, where it is told, and whom it reached at the end.
  const reached = targets === undefined && typeof touched === 'string' && typeof e.summary['entry'] === 'string' && (caster !== undefined || e.type === 'castSpell') ? characterName(known, touched) : undefined;
  if (reached !== undefined) return [caster, about(t, content, known, rest, locale), creatures(known, e.summary), t('history.on', { name: reached })].filter(Boolean).join(' · ');
  const named = targets === undefined ? (e.type === 'setInitiative' ? [creatures(known, e.summary), about(t, content, known, e.summary, locale)] : [about(t, content, known, e.summary, locale), creatures(known, e.summary)]) : [about(t, content, known, rest, locale)];
  const saves = e.saves?.map((s) => t('fight.concentrationDue', { name: known.characters[s.character]?.name ?? '?', dc: s.dc }));
  return [of, ...named, targets, ...(saves ?? [])].filter(Boolean).join(' · ');
}
