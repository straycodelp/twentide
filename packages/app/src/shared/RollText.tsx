// What to roll at the table for a spell, in words.
import type { Character, DerivedSheet } from '@twentide/core';
import { inLanguage, type Content } from '../content.ts';
import { useI18n, type MessageKey, type Translate } from '../i18n/index.ts';
import { useContent } from './content-context.ts';
import { slugText } from './outcome.ts';
import { spellRoll, type SpellRoll } from './spell-roll.ts';
import { casterOf } from './spell-sources.ts';

export interface SpellNumbers {
  readonly attackBonus: number
  readonly saveDc: number
  readonly modifier: number
}

/** The numbers a spell is cast with: the class's that has it ready, else what gives it; null when neither says. */
export function spellNumbers(sheet: DerivedSheet, spell: string): SpellNumbers | null {
  const cls = casterOf(sheet, spell);
  const casting = sheet.spellcasting.find((c) => c.class === cls) ?? sheet.grantedSpells.find((g) => g.spell === spell)?.casting;
  return casting ? { attackBonus: casting.attackBonus, saveDc: casting.saveDc, modifier: sheet.abilities[casting.ability].modifier } : null;
}

export function rollOf(content: Content, character: Character, sheet: DerivedSheet, spell: string, slot: number): SpellRoll | null {
  const data = content.entry(spell)?.data;
  const level = character.classes.reduce((sum, c) => sum + c.levels, 0);
  return data ? spellRoll(data, { slot, level, modifier: spellNumbers(sheet, spell)?.modifier ?? 0 }) : null;
}

const signed = (n: number): string => (n >= 0 ? `+${n}` : String(n));

/** Dice and what is added to them; one number where nothing is rolled. */
export const diceWords = (dice: string, bonus: number): string =>
  /^\d+$/.test(dice) ? String(Number(dice) + bonus) : `${dice}${bonus === 0 ? '' : signed(bonus)}`;

/** The damage inside a sentence. */
export const damageWords = (t: Translate, dice: string, type: string | null): string =>
  type === null ? dice : t('roll.typed', { dice, type: slugText(t, 'damage', type) });

function sentences(t: Translate, roll: SpellRoll, numbers: SpellNumbers | null): string[] {
  const damage = roll.dice === null ? null : damageWords(t, roll.dice, roll.type);
  switch (roll.kind) {
    case 'attack': {
      const several = roll.times !== undefined;
      return [
        ...(several ? [t('roll.attacks', { n: roll.times })] : []),
        numbers ? t('roll.toHit', { bonus: signed(numbers.attackBonus) }) : t('roll.toHitOwn'),
        ...(damage ? [t(several ? 'roll.eachHit' : 'roll.ifHit', { damage })] : []),
      ];
    }
    case 'save': {
      const ability = t(`abilityName.${roll.ability}` as MessageKey);
      const save = numbers ? t('roll.save', { ability, dc: String(numbers.saveDc) }) : t('roll.saveOwn', { ability });
      return [save, ...(damage ? [t(roll.half ? 'roll.damageHalf' : 'roll.damage', { damage })] : [])];
    }
    case 'heal':
      return [t('roll.heal', { dice: roll.dice ?? '' })];
    default:
      return roll.times === undefined ? [t('roll.damage', { damage: damage ?? '' })] : [t('roll.hits', { n: roll.times, damage: damage ?? '' })];
  }
}

/** Nothing for a spell whose numbers the pack does not give: its text says it. */
export function RollText({ character, sheet, spell, slot }: { readonly character: Character, readonly sheet: DerivedSheet, readonly spell: string, readonly slot: number }) {
  const { t, locale } = useI18n();
  const content = useContent();
  const roll = rollOf(content, character, sheet, spell, slot);
  const higher = slot > (content.spell(spell)?.level ?? slot) ? inLanguage(content.entry(spell)?.text ?? {}, locale, (text) => text['higherLevel']) : undefined;
  if (roll === null && higher === undefined) return null;
  return (
    <div className="flex flex-col gap-1 rounded-md border border-border bg-sunken px-3 py-2">
      {roll && <p className="m-0 text-base leading-relaxed">{sentences(t, roll, spellNumbers(sheet, spell)).join(' ')}</p>}
      {higher && <p className="m-0 text-sm leading-relaxed text-muted-foreground">{higher}</p>}
    </div>
  );
}
