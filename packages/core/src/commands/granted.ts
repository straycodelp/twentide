// What the DM grants a character outside its species, background, classes and improvements: a feat, a feature or a trait
// that counts as the character's own, choices and uses included, until it is taken back.
import * as v from 'valibot';
import type { Handler } from '../pipeline/types.ts';
import { sheetOf } from '../rules/check.ts';
import { keysFor } from '../rules/stored-ids.ts';
import type { RulesEngine, RulesPacks } from '../rules/types.ts';
import { correctionNote } from './active.ts';
import { characterId, contentId, parseArgs } from './args.ts';
import { knownTo, type PlayerPacks } from './character.ts';
import { done, drop, own, put, refuse } from './effects.ts';
import { holdsEntry } from './modes.ts';

/** The kinds of entry a character can be granted. */
export const GRANTED_KINDS = ['feat', 'feature', 'trait'] as const;

const grantSchema = v.strictObject({ character: characterId, entry: contentId, note: correctionNote });
const revokeSchema = v.strictObject({ character: characterId, entry: contentId });

export function grantedHandlers(engine: RulesEngine, packs: RulesPacks, players?: PlayerPacks): Readonly<Record<string, Handler>> {
  const resolve = (id: string): string | null => packs.resolve(id);

  const grantEntry: Handler['resolve'] = (state, args, _dice, by) => {
    const a = parseArgs(grantSchema, args);
    const known = knownTo(packs, players, by);
    const entry = GRANTED_KINDS.map((kind) => known(a.entry, kind)).find((id) => id !== null);
    if (entry === undefined) return refuse('unknownContent');
    const c = own(state.characters, a.character);
    if (!c) return refuse('noCharacter');
    const sheet = sheetOf(engine, packs, c);
    if (!sheet) return refuse('badCharacter');
    if (keysFor(c.granted, entry, resolve).length > 0 || holdsEntry(sheet, entry)) return refuse('alreadyHeld');
    return done(put(['characters', c.id, 'granted', entry], a.note === undefined ? {} : { note: a.note }, undefined));
  };

  const revokeEntry: Handler['resolve'] = (state, args) => {
    const a = parseArgs(revokeSchema, args);
    const c = own(state.characters, a.character);
    if (!c) return refuse('noCharacter');
    const keys = keysFor(c.granted, a.entry, resolve);
    return keys.length === 0 ? refuse('notGranted') : done(...keys.map((key) => drop(['characters', c.id, 'granted', key], c.granted[key])));
  };

  return {
    grantEntry: { category: 'override', version: 1, resolve: grantEntry },
    revokeEntry: { category: 'override', version: 1, resolve: revokeEntry },
  };
}
