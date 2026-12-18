// The words for what a correction or a forced value changes, in the history and in the requests.
import type { Content } from '../content.ts';
import type { MessageKey, Translate } from '../i18n/index.ts';
import { isLevelKey, levelValueName } from '../shared/proficiency-level.ts';

type Args = Readonly<Record<string, unknown>>;

const PLAIN_KEYS = {
  ac: 'sheet.ac',
  hpMax: 'sheet.hp',
  speed: 'sheet.speed',
  initiative: 'sheet.initiative',
  proficiency: 'sheet.proficiency',
  passivePerception: 'sheet.passivePerception',
  attunement: 'sheet.attunementTitle',
  pactSlots: 'sheet.pactSlotsTitle',
} as const;

/** A forced number's key, as words: `skill/arcana` is "Arcana", `slots.3` is "Level 3". */
function keyLabel(t: Translate, nameOf: Content['nameOf'], key: string, locale: 'en' | 'it'): string {
  if (Object.hasOwn(PLAIN_KEYS, key)) return t(PLAIN_KEYS[key as keyof typeof PLAIN_KEYS]);
  const dot = key.indexOf('.');
  const [kind, rest] = dot < 0 ? [key, ''] : [key.slice(0, dot), key.slice(dot + 1)];
  const named = rest === 'unarmed' ? t('sheet.unarmed') : nameOf(rest, locale);
  switch (kind) {
    case 'ability':
      return t(`ability.${rest}` as MessageKey);
    case 'save':
      return `${t('sheet.saves')} ${t(`ability.${rest}` as MessageKey)}`;
    case 'slots':
      return `${t('sheet.slots')} ${t('sheet.slotLevel', { level: rest })}`;
    case 'hitDice':
      return `${t('play.hitDice')} ${rest}`;
    case 'spellDc':
      return `${t('sheet.saveDc')} · ${named}`;
    case 'spellAttack':
      return `${t('sheet.spellAttack')} · ${named}`;
    case 'attackBonus':
      return t('sheet.toHitOf', { name: named });
    case 'attackDamage':
      return t('sheet.damageOf', { name: named });
    case 'skillLevel':
      return `${named}: ${t('explain.proficiency')}`;
    default:
      return named;
  }
}

const CORRECT_FIELDS = new Set(['hpRoll', 'subclass', 'bonusMax', 'tempHp', 'deathSaves', 'hitDiceUsed', 'resourceUsed', 'itemQuantity', 'itemCharges', 'inspiration']);

/** The stored value `correct` sets, telling apart those that share a field. */
function fieldLabel(t: Translate, nameOf: Content['nameOf'], field: string, args: Args, locale: 'en' | 'it'): string {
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
