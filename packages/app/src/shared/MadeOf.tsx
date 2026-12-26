// The line that says what a number is made of, and the names of its parts.
import type { Character, DerivedSheet, ExplainTarget } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { useContent } from './content-context.ts';
import { beyondAbility, madeOf, partNamer, sumText, type MadePart } from './made-of.ts';

export function usePartName(): (part: MadePart) => string {
  const { t, locale } = useI18n();
  return partNamer(t, useContent().nameOf, locale);
}

/** Under an armor class. */
export function ArmorMadeOf({ character, sheet, className }: { readonly character: Character, readonly sheet: DerivedSheet, readonly className: string }) {
  const { t } = useI18n();
  const { explain } = useContent();
  const name = usePartName();
  if (Object.hasOwn(sheet.overridden, 'ac')) return <span className={className}>{t('explain.forced')}</span>;
  const parts = madeOf(explain(character, { kind: 'ac' }));
  if (parts === null) return null;
  return <span className={className}>{parts.every((p) => p.part === 'base') ? t('party.unarmored') : sumText(parts, name)}</span>;
}

/** Under a skill, where there is more than the ability its row names. */
export function SkillMadeOf({ character, target, className }: { readonly character: Character, readonly target: ExplainTarget, readonly className: string }) {
  const { locale } = useI18n();
  const { explain } = useContent();
  const name = usePartName();
  const parts = madeOf(explain(character, target));
  if (parts === null || !beyondAbility(parts)) return null;
  // The app's own words are common nouns inside a sum; names keep their capital.
  return <span className={className}>{sumText(parts, (p) => (p.ref === null ? name(p).toLocaleLowerCase(locale) : name(p)))}</span>;
}
