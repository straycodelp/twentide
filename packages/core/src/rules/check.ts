// Rules check: derives each changed character before and after; warnings added by the command are broken rules.
import { canonicalJson, type Json } from '../encoding/json.ts';
import { applyEffects } from '../log/effects.ts';
import type { Effect, Reason, RuleId } from '../log/types.ts';
import type { RulesCheck } from '../pipeline/types.ts';
import type { CampaignState, Character, CharacterId } from '../state/types.ts';
import { RulesError, type DerivedSheet, type RulesCharacter, type RulesEngine, type RulesPacks, type RulesWarning } from './types.ts';

/** The engine's warning codes that carry another name in our rules; the others keep theirs. */
const RULE_IDS: Readonly<Record<string, RuleId>> = {
  featPrerequisiteEither: 'featPrerequisite',
  invalidSpell: 'spellNotOnList',
  attunementTooMany: 'attunementLimit',
};
const HARD: ReadonlySet<string> = new Set(['levelTooHigh', 'unknownEntry']);

function toRules(c: Character): RulesCharacter {
  const inventory = Object.values(c.inventory).map((i) => ({ item: i.entry, quantity: i.quantity, equipped: i.equipped, attuned: i.attuned }));
  return { id: c.id, species: c.species, background: c.background, abilities: c.abilities, classes: c.classes, choices: c.choices, inventory };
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

/** The derived sheet of one character, or null when the engine cannot derive it. */
export function sheetOf(engine: RulesEngine, packs: RulesPacks, character: Character): DerivedSheet | null {
  try {
    return engine.derive(toRules(character), packs);
  } catch (error) {
    if (!(error instanceof RulesError)) throw error;
    return null;
  }
}

/**
 * The derived sheets of a state, for the views. A character the engine cannot derive is left out. Characters are
 * immutable, so a sheet is derived again only when its character changed.
 */
export function createSheetDeriver(engine: RulesEngine, packs: RulesPacks): (state: CampaignState) => Readonly<Record<CharacterId, DerivedSheet>> {
  const cache = new WeakMap<Character, DerivedSheet | null>();
  const cached = (c: Character): DerivedSheet | null => {
    if (cache.has(c)) return cache.get(c) ?? null;
    const sheet = sheetOf(engine, packs, c);
    cache.set(c, sheet);
    return sheet;
  };
  return (state) => {
    const out: Record<CharacterId, DerivedSheet> = {};
    for (const [id, c] of Object.entries(state.characters)) {
      const sheet = cached(c);
      if (sheet) out[id] = sheet;
    }
    return out;
  };
}
