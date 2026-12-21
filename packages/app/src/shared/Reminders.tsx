// What to remember when rolling: exhaustion, the conditions, and what the character's entries say of the roll.
import type { Character, DerivedSheet } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import type { Content } from '../content.ts';
import { useContent } from './content-context.ts';
import type { Roll } from './reminders.ts';

/** What each level of exhaustion takes from a d20 roll. */
const EXHAUSTION_PENALTY = 2;

/** The entries that speak now: what must be used first counts only while it is in effect. */
function speaking(content: Content, character: Character, sheet: DerivedSheet): string[] {
  const active = Object.values(character.effects).flatMap(({ source }) => (source.kind === 'custom' ? [] : [content.rules.resolve(source.entry) ?? source.entry]));
  const used = new Set(active.flatMap((id) => [id, content.rules.optionOf(id) ?? id]));
  const held = [...sheet.features, ...sheet.traits, ...sheet.feats].filter((id) => used.has(id) || content.activations(id).length === 0);
  return [...new Set([...Object.keys(character.conditions), ...held])];
}

export function Reminders({ character, sheet, roll }: { readonly character: Character, readonly sheet: DerivedSheet, readonly roll: Roll }) {
  const { t, locale } = useI18n();
  const content = useContent();
  const lines = speaking(content, character, sheet).flatMap((id) => content.reminders(id, locale, roll).map((text) => ({ id, text })));
  if (lines.length === 0 && character.exhaustion === 0) return null;
  return (
    <ul className="m-0 mb-3 flex list-none flex-col gap-1 rounded-md border border-border bg-sunken px-3 py-2 text-sm leading-relaxed text-muted-foreground" aria-label={t(`remind.${roll}`)}>
      {character.exhaustion > 0 && <li>{t('remind.exhaustion', { level: character.exhaustion, n: EXHAUSTION_PENALTY * character.exhaustion })}</li>}
      {lines.map(({ id, text }) => (
        <li key={`${id}-${text}`}>
          <strong className="font-semibold text-foreground">{content.nameOf(id, locale)}</strong>: {text}
        </li>
      ))}
    </ul>
  );
}
