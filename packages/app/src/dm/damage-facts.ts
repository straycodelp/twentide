// What the damage panel reads from the packs and the sheets: the attacks of a monster, and what each target resists.
import { DAMAGE_TYPES, type Combatant, type DamageType, type Defences, type DmView } from '@twentide/core';
import type { Content } from '../content.ts';
import type { MessageKey } from '../i18n/index.ts';
import { listed, numeric, record, word, type Say } from '../shared/entry-facts.ts';
import { damageChips, DEFENCES, records, textOf, writtenProtection } from '../shared/stat-block.ts';

const PETRIFIED = 'srd52:condition/petrified';
/** What a monster uses on its own turn, or has always on. */
const OWN_TURN = ['special', 'actions', 'bonusActions'] as const;

/** One way a monster deals damage. */
export interface Strike {
  readonly key: string
  readonly name: string
  /** Each once, in the order of the text. */
  readonly types: readonly DamageType[]
  /** What to roll, and the save against it. */
  readonly detail: string
}

const isType = (value: unknown): value is DamageType => DAMAGE_TYPES.some((type) => type === value);

/** What is always dealt; what depends on a case only when there is nothing else. */
function typesOf(outcome: Readonly<Record<string, unknown>>): DamageType[] {
  const damage = records(outcome['damage']);
  const always = damage.filter((d) => d['conditional'] === undefined);
  return [...new Set((always.length > 0 ? always : damage).map((d) => d['type']).filter(isType))];
}

export function strikesOf(content: Content, id: string, say: Say): Strike[] {
  const entry = content.entry(id);
  if (entry?.kind !== 'monster') return [];
  return OWN_TURN.flatMap((list) =>
    records(entry.data?.[list]).flatMap((action) =>
      (['attack', 'save'] as const).flatMap((way): Strike[] => {
        const outcome = record(action[way]);
        const types = outcome === null ? [] : typesOf(outcome);
        if (outcome === null || types.length === 0) return [];
        const key = `${list}.${String(action['key'])}`;
        const roll = damageChips(outcome, say).map((chip) => chip.text).join(', ');
        const dc = way === 'save' && say.t('stat.dc', { dc: numeric(outcome['dc']) ?? 0, ability: word(say.t, 'abilityName', outcome['ability']) ?? '' });
        const save = dc && [dc, ...(outcome['half'] === true ? [say.t('stat.half')] : [])].join(', ');
        return [{ key: `${key}.${way}`, name: textOf(entry, say, `${key}.name`) ?? String(action['key']), types, detail: save ? `${roll}. ${save}` : roll }];
      }),
    ),
  );
}

export interface TargetDefences extends Defences {
  /** False when nothing says what it resists: silence would read as "nothing". */
  readonly known: boolean
  /** Those a pack gives in words, for the DM to judge. */
  readonly written: readonly string[]
}

const UNKNOWN: TargetDefences = { known: false, written: [], resistance: [], immunity: [], vulnerability: [] };

function ofMonster(content: Content, id: string | null, say: Say): TargetDefences {
  const entry = id === null ? null : content.entry(id);
  if (entry?.kind !== 'monster') return UNKNOWN;
  const written = DEFENCES.flatMap((pair) => {
    const words = writtenProtection(entry, say, pair);
    return words ? [`${say.t(`stat.${pair[0]}` as MessageKey)}: ${words}`] : [];
  });
  return {
    known: true,
    written,
    resistance: listed(entry.data?.['damageResistances']),
    immunity: listed(entry.data?.['damageImmunities']),
    vulnerability: listed(entry.data?.['damageVulnerabilities']),
  };
}

export function defencesOf(content: Content, view: DmView, combatant: Combatant, say: Say): TargetDefences {
  const isCharacter = combatant.kind === 'character';
  const sheet = isCharacter ? view.derived[combatant.character] : undefined;
  const own = isCharacter ? (sheet ? { known: true, written: [], ...sheet.defenses } : UNKNOWN) : ofMonster(content, combatant.monster, say);
  const conditions = isCharacter ? view.state.characters[combatant.character]?.conditions : combatant.conditions;
  return conditions?.[PETRIFIED] === undefined ? own : { ...own, resistance: DAMAGE_TYPES };
}
