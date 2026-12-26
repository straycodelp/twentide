// The words for what a correction or a forced value changes, in the history and in the requests.
import type { Content } from '../content.ts';
import type { MessageKey, Translate } from '../i18n/index.ts';
import { keyLabel } from './key-label.ts';
import { isLevelKey, levelValueName } from './proficiency-level.ts';

type Args = Readonly<Record<string, unknown>>;

const CORRECT_FIELDS = new Set(['hpRoll', 'subclass', 'bonusMax', 'tempHp', 'deathSaves', 'hitDiceUsed', 'resourceUsed', 'itemQuantity', 'itemCharges', 'inspiration', 'experience']);

/** The stored value `correct` sets, telling apart those that share a field. */
export function fieldLabel(t: Translate, nameOf: Content['nameOf'], field: string, args: Args, locale: 'en' | 'it'): string {
  if (field === 'deathSaves') return t(args['which'] === 'failures' ? 'play.deathFailures' : 'play.deathSuccesses');
  const label = t(`correct.field.${field}` as MessageKey);
  return typeof args['resource'] === 'string' ? `${label}: ${nameOf(args['resource'], locale)}` : label;
}

/** The new value, after the old one where the command carries it. */
function changeText(t: Translate, nameOf: Content['nameOf'], args: Args, locale: 'en' | 'it'): string | undefined {
  if (typeof args['from'] === 'number' && typeof args['to'] === 'number') return t('history.fromTo', { from: args['from'], to: args['to'] });
  if (typeof args['value'] === 'number') {
    const level = typeof args['key'] === 'string' && isLevelKey(args['key']);
    return t('history.setTo', { value: level ? levelValueName(t, args['value']) : args['value'] });
  }
  if (args['value'] === null && typeof args['key'] === 'string') return t('history.computedAgain');
  if (args['field'] !== 'subclass') return undefined;
  return typeof args['subclass'] === 'string' ? nameOf(args['subclass'], locale) : t('common.none');
}

/** What a correction or a forced value changes, from and to, and the note that says why. */
export function correctionText(t: Translate, nameOf: Content['nameOf'], args: Args, locale: 'en' | 'it'): string[] {
  const note = typeof args['note'] === 'string' && args['note'] !== '' ? t('history.note', { note: args['note'] }) : undefined;
  const field =
    typeof args['field'] === 'string' && CORRECT_FIELDS.has(args['field'])
      ? fieldLabel(t, nameOf, args['field'], args, locale)
      : typeof args['key'] === 'string'
        ? keyLabel(t, nameOf, args['key'], locale)
        : undefined;
  return [field, changeText(t, nameOf, args, locale), note].filter((x): x is string => x !== undefined);
}
