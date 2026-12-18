// The name and text of an option: from its entry, or for an ability or a size from the app's own words.
import type { ChoiceGrant, ChoiceOption } from '@twentide/core';
import { useI18n, type MessageKey } from '../../i18n/index.ts';
import { useContent } from '../content-context.ts';

export function useOptionText(): (option: Pick<ChoiceOption, 'value' | 'entry'>, grants: ChoiceGrant) => { label: string, desc: string } {
  const { t, locale } = useI18n();
  const { nameOf, descOf } = useContent();
  return ({ value, entry }, grants) => {
    if (entry !== null) return { label: nameOf(entry, locale), desc: descOf(entry, locale) };
    if (grants === 'abilityBonus' || grants === 'spellAbility') return { label: t(`ability.${value}` as MessageKey), desc: '' };
    if (grants === 'size') return { label: t(`size.${value}` as MessageKey), desc: '' };
    return { label: value, desc: '' };
  };
}
