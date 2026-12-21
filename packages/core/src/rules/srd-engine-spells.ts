// The spells that species, feats and features give, with the entries that give them.
import type { DerivedSheet as EngineSheet, Effect as EngineEffect, PackIndex } from 'srd-rules-engine';
import type { GrantedSpellSheet } from './types.ts';

/** Whether one of `effects` gives the spell to a character of this level. */
const gives = (effects: readonly EngineEffect[], spell: string, level: number): boolean =>
  effects.some((e) => (e.type === 'when' ? gives(e.effects, spell, level) : e.type === 'grantSpell' && e.spell === spell && (e.minLevel ?? 0) <= level));

/** The entries the character holds that give the spell, and those whose choice picked it. */
function giversOf(sheet: EngineSheet, index: PackIndex, spell: string): string[] {
  const held = [...sheet.held].filter((id) => gives(index.get(id)?.effects ?? [], spell, sheet.level));
  const chosen = sheet.choices.filter((c) => c.grants === 'spell' && c.selected.includes(spell)).map((c) => c.source);
  return [...new Set([...held, ...chosen])];
}

export function grantedOf(sheet: EngineSheet, index: PackIndex): GrantedSpellSheet[] {
  return [...new Set(sheet.grantedSpells)].map((spell) => {
    const casting = sheet.grantedCasting.find((c) => c.spell === spell);
    return {
      spell,
      from: giversOf(sheet, index, spell),
      atWill: sheet.atWillSpells.includes(spell),
      casting: casting ? { ability: casting.ability, saveDc: casting.saveDc, attackBonus: casting.attackBonus } : null,
    };
  });
}
