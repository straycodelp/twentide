// What we say of SRD entries that the vendor's data do not: our play reads it, the engine does not.
import { withActivities } from './activities.ts';
import type { Draft } from './from-engine.ts';
import { withTextCounts } from './multiattack.ts';
import type { MonsterFacts } from './monster-facts.ts';
import monsterFacts from './monster-facts.json' with { type: 'json' };

const METAMAGIC = 'srd52:feature/sorcerer-metamagic';
const INCAPACITATED = 'srd52:condition/incapacitated';
/** `longRest`: a long rest gives it. `turnStart`: the character gives it to themselves at the start of a turn in a fight. */
const INSPIRATION: Readonly<Record<string, 'longRest' | 'turnStart'>> = {
  'srd52:trait/resourceful': 'longRest',
  'srd52:feature/champion-heroic-warrior': 'turnStart',
};

/** The spell that each use of an entry's counter casts without a slot, by the entry's own text. */
const CASTS: Readonly<Record<string, string>> = {
  'srd52:feature/draconic-sorcery-dragon-companion': 'srd52:spell/summon-dragon',
  'srd52:feature/paladin-faithful-steed': 'srd52:spell/find-steed',
  'srd52:feature/paladin-paladins-smite': 'srd52:spell/divine-smite',
  'srd52:feature/ranger-favored-enemy': 'srd52:spell/hunters-mark',
  'srd52:feature/warlock-contact-patron': 'srd52:spell/contact-other-plane',
  'srd52:trait/gnomish-lineage-forest-gnome': 'srd52:spell/speak-with-animals',
};

/** The attacks of a spell that makes several, each with its own roll, or the times its damage strikes, by its text. */
const ATTACKS: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  'srd52:spell/eldritch-blast': { attacksAtCharacterLevel: { 1: 1, 5: 2, 11: 3, 17: 4 } },
  'srd52:spell/scorching-ray': { attacksAtSlotLevel: { 2: 3, 3: 4, 4: 5, 5: 6, 6: 7, 7: 8, 8: 9, 9: 10 } },
  // Its text alone gives the damage, and it asks for no roll.
  'srd52:spell/magic-missile': { hitsAtSlotLevel: { 1: 3, 2: 4, 3: 5, 4: 6, 5: 7, 6: 8, 7: 9, 8: 10, 9: 11 }, damage: [{ damageType: { index: 'force' }, damageAtSlotLevel: { 1: '1d4+1' } }] },
};

/** The entry with the spell its uses cast. */
function withCasts(id: string, draft: Draft): Draft {
  const spell = CASTS[id];
  if (spell === undefined) return draft;
  const effects = (draft.effects ?? []).map((e) => ((e as { readonly type?: string }).type === 'uses' ? { ...(e as object), casts: [spell] } : e));
  return { ...draft, effects };
}

/** Whether a condition leaves who has it Incapacitated, by its English text. */
const incapacitates = (id: string, draft: Draft): boolean =>
  id === INCAPACITATED || /\bYou have the Incapacitated\b/.test(draft.text['en']?.['desc'] ?? '');

/** What the official PDF says of each monster, by id (`npm run facts:pdf`). */
const FACTS: Readonly<Record<string, MonsterFacts>> = monsterFacts;

/** The entry with what is ours alone. */
export function withOurs(id: string, draft: Draft): Draft {
  if (draft.kind === 'condition') return incapacitates(id, draft) ? { ...draft, data: { ...draft.data, incapacitates: true } } : draft;
  if (draft.kind === 'spell') return id in ATTACKS ? { ...draft, data: { ...draft.data, ...ATTACKS[id] } } : draft;
  if (draft.kind === 'monster') {
    const counted = withTextCounts(withActivities(draft));
    return { ...counted, data: { ...counted.data, ...FACTS[id] } };
  }
  const inspiration = INSPIRATION[id];
  const use = { ...(inspiration === undefined ? {} : { inspiration }), ...(draft.parent === METAMAGIC ? { withSpell: true } : {}) };
  const cast = withCasts(id, draft);
  return Object.keys(use).length === 0 ? cast : { ...cast, use };
}
