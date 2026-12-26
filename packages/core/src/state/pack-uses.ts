// Where a campaign's state refers to the content of one pack, so that it is not removed from under it.
import { encountersOf } from './encounters.ts';
import type { CampaignState, Character, Combatant } from './types.ts';

export interface PackUse {
  readonly kind: 'character' | 'combat' | 'encounter' | 'stash' | 'request'
  /** The character's, monster's or encounter's name; for a request, the command's type; empty for the stash. */
  readonly name: string
  readonly ids: readonly string[]
}

const CONTENT_IDS = /[a-z0-9]+(?:-[a-z0-9]+)*:[a-z]+\/[a-z0-9]+(?:-+[a-z0-9]+)*/g;

/** Every content id in the keys and strings of `value`. */
function idsIn(value: unknown): string[] {
  if (typeof value === 'string') return value.match(CONTENT_IDS) ?? [];
  if (Array.isArray(value)) return value.flatMap(idsIn);
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, held]) => [...idsIn(key), ...idsIn(held)]);
}

/**
 * The ids a character uses. Free text is not content. Counters, and the choices of an entry the character may no longer
 * hold, do nothing without their entry, which is counted where it is held.
 */
export function contentIdsOf(character: Omit<Character, 'owner' | 'npc' | 'rev' | 'archived'> & Partial<Pick<Character, 'rev'>>): string[] {
  const { rev: _rev, text: _text, name: _name, resources: _resources, choices, ...held } = character;
  return [...idsIn(held), ...idsIn(Object.values(choices))];
}

const ofCombatant = (c: Combatant): string[] => (c.kind === 'monster' ? idsIn([c.monster, c.conditions]) : []);

/**
 * What refers to an entry of the pack `packId`. `resolve` follows aliases, so that an id of another pack leading into
 * this one counts too.
 */
export function packUses(state: CampaignState, packId: string, resolve: (id: string) => string | null = (id) => id): PackUse[] {
  const prefix = `${packId}:`;
  const use = (kind: PackUse['kind'], name: string, found: readonly string[]): PackUse[] => {
    const ids = [...new Set(found.filter((id) => id.startsWith(prefix) || (resolve(id)?.startsWith(prefix) ?? false)))];
    return ids.length === 0 ? [] : [{ kind, name, ids }];
  };
  return [
    ...Object.values(state.characters).flatMap((c) => use('character', c.name, contentIdsOf(c))),
    ...Object.values(state.combat?.combatants ?? {}).flatMap((c) => (c.kind === 'monster' ? use('combat', c.name, ofCombatant(c)) : [])),
    ...encountersOf(state).flatMap((e) => use('encounter', e.name, idsIn(e.monsters.map((m) => m.monster)))),
    ...use('stash', '', idsIn(state.stash.inventory)),
    ...Object.values(state.pending).flatMap((p) => use('request', p.command.type, idsIn(p.command.args))),
  ];
}
