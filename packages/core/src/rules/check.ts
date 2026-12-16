// Rules check: derives each changed character before and after; warnings added by the command are broken rules.
import { canonicalJson, type Json } from '../encoding/json.ts';
import { applyEffects } from '../log/effects.ts';
import type { Effect, Reason, RuleId } from '../log/types.ts';
import type { RulesCheck } from '../pipeline/types.ts';
import type { CampaignState, Character } from '../state/types.ts';
import { RulesError, type RulesCharacter, type RulesEngine, type RulesPacks, type RulesWarning } from './types.ts';

/** The engine's warning codes that carry another name in our rules; the others keep theirs. */
const RULE_IDS: Readonly<Record<string, RuleId>> = {
  featPrerequisiteEither: 'featPrerequisite',
  invalidSpell: 'spellNotOnList',
  attunementTooMany: 'attunementLimit',
};
const HARD: ReadonlySet<string> = new Set(['levelTooHigh', 'unknownEntry']);

function toRules(c: Character): RulesCharacter {
  return { id: c.id, species: c.species, background: c.background, abilities: c.abilities, classes: c.classes, choices: c.choices };
}

const signature = (w: RulesWarning): string => canonicalJson(w as unknown as Json);

/** The warnings of `after` that `before` did not already have, counting repeats. */
function added(before: readonly RulesWarning[], after: readonly RulesWarning[]): RulesWarning[] {
  const seen = new Map<string, number>();
  for (const w of before) seen.set(signature(w), (seen.get(signature(w)) ?? 0) + 1);
  return after.filter((w) => {
    const left = seen.get(signature(w)) ?? 0;
    seen.set(signature(w), left - 1);
    return left <= 0;
  });
}

function changed(effects: readonly Effect[]): Set<string> {
  return new Set(effects.flatMap((e) => (e.path[0] === 'characters' && e.path[1] !== undefined ? [e.path[1]] : [])));
}

export function createRulesCheck(engine: RulesEngine, packs: RulesPacks): RulesCheck {
  const warnings = (c: Character | undefined): readonly RulesWarning[] => (c ? engine.derive(toRules(c), packs).warnings : []);
  return (state, _command, effects) => {
    const ids = changed(effects);
    if (ids.size === 0) return { hard: [], broken: [] };
    const next = applyEffects(state as unknown as Record<string, unknown>, effects) as unknown as CampaignState;
    const hard: Reason[] = [];
    const broken = new Set<RuleId>();
    for (const id of ids) {
      try {
        const before = Object.hasOwn(state.characters, id) ? state.characters[id] : undefined;
        const after = Object.hasOwn(next.characters, id) ? next.characters[id] : undefined;
        for (const w of added(warnings(before), warnings(after))) {
          if (HARD.has(w.code)) hard.push({ code: w.code, params: w.params });
          else broken.add(RULE_IDS[w.code] ?? w.code);
        }
      } catch (error) {
        if (!(error instanceof RulesError)) throw error;
        hard.push({ code: error.code === 'unknown-content' ? 'unknownContent' : 'badCharacter' });
      }
    }
    return { hard, broken: [...broken] };
  };
}
