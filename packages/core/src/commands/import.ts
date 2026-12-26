// Importing a character from a file: a character of this campaign, under a new id, as it left the other one.
import * as v from 'valibot';
import type { Handler } from '../pipeline/types.ts';
import type { RulesPacks } from '../rules/types.ts';
import { contentIdsOf } from '../state/pack-uses.ts';
import type { Character } from '../state/types.ts';
import { characterId, parseArgs } from './args.ts';
import { readCarried, renamed, type CarriedCharacter } from './carried.ts';
import { knownTo, type PlayerPacks } from './character.ts';
import { done, own, put, refuse } from './effects.ts';
import { GRANTED_KINDS } from './granted.ts';

const importSchema = v.strictObject({ id: characterId, sv: v.pipe(v.number(), v.integer(), v.minValue(1)), character: v.record(v.string(), v.unknown()) });

/** The ids `character` uses that `has` does not find, each once. */
export const missingContent = (character: CarriedCharacter, has: (id: string) => boolean): string[] =>
  [...new Set(contentIdsOf(character))].filter((id) => !has(id)).toSorted();

/** Every id in a place that takes one kind of entry, with that kind. */
function placed(c: CarriedCharacter): (readonly [id: string, kind: string])[] {
  return [
    [c.species, 'species'],
    ...(c.background === null ? [] : [[c.background, 'background'] as const]),
    ...c.classes.flatMap((cl) => [[cl.class, 'class'] as const, ...(cl.subclass === null ? [] : [[cl.subclass, 'subclass'] as const])]),
    ...Object.entries(c.spells).flatMap(([cls, s]) => [[cls, 'class'] as const, ...[s.cantrips, s.known, s.prepared].flatMap((list) => Object.keys(list).map((id) => [id, 'spell'] as const))]),
    ...Object.values(c.inventory).flatMap((i) => [[i.entry, 'item'] as const, ...(i.shownAs === null ? [] : [[i.shownAs, 'item'] as const])]),
    ...Object.keys(c.conditions).map((id) => [id, 'condition'] as const),
  ];
}

function importCharacter(packs: RulesPacks, players: PlayerPacks): Handler['resolve'] {
  return (state, args, _dice, by) => {
    const a = parseArgs(importSchema, args);
    if (own(state.characters, a.id)) return refuse('exists');
    const read = readCarried(a.character, a.sv);
    if (!read) return refuse('badFile');
    const seen = (id: string): boolean => {
      const live = packs.resolve(id);
      return live !== null && (by.isDm || !players || players.has(live.slice(0, live.indexOf(':'))));
    };
    const missing = missingContent(read, seen);
    if (missing.length > 0) return refuse('missingContent', { ids: missing.join(', ') });
    const known = knownTo(packs, players, by);
    if (placed(read).some(([id, kind]) => known(id, kind) === null)) return refuse('badFile');
    if (Object.keys(read.granted).some((id) => GRANTED_KINDS.every((kind) => known(id, kind) === null))) return refuse('badFile');
    if (read.classes.some((cl) => cl.hpRolls.some((roll) => roll > (packs.hitDie(cl.class) ?? 0)))) return refuse('invalidHp');
    const character: Character = { ...renamed(read, a.id, by.person), owner: by.isDm ? null : by.person, npc: false, rev: {} };
    return done(put(['characters', a.id], character, undefined));
  };
}

export const importHandlers = (packs: RulesPacks, players?: PlayerPacks): Readonly<Record<string, Handler>> => ({
  importCharacter: { category: 'build', version: 1, resolve: importCharacter(packs, players) },
});
