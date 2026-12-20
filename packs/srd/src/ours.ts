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

/** Whether a condition leaves who has it Incapacitated, by its English text. */
const incapacitates = (id: string, draft: Draft): boolean =>
  id === INCAPACITATED || /\bYou have the Incapacitated\b/.test(draft.text['en']?.['desc'] ?? '');

/** What the official PDF says of each monster, by id (`npm run facts:pdf`). */
const FACTS: Readonly<Record<string, MonsterFacts>> = monsterFacts;

/** The entry with what is ours alone. */
export function withOurs(id: string, draft: Draft): Draft {
  if (draft.kind === 'condition') return incapacitates(id, draft) ? { ...draft, data: { ...draft.data, incapacitates: true } } : draft;
  if (draft.kind === 'monster') {
    const counted = withTextCounts(withActivities(draft));
    return { ...counted, data: { ...counted.data, ...FACTS[id] } };
  }
  const inspiration = INSPIRATION[id];
  const use = { ...(inspiration === undefined ? {} : { inspiration }), ...(draft.parent === METAMAGIC ? { withSpell: true } : {}) };
  return Object.keys(use).length === 0 ? draft : { ...draft, use };
}
