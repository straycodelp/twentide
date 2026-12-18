// A forced number's key and values as words, for the history and the sheet's warnings.
import type { Content } from '../content.ts';
import type { MessageKey, Translate } from '../i18n/index.ts';
import { isLevelKey, levelValueName } from './proficiency-level.ts';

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
export function keyLabel(t: Translate, nameOf: Content['nameOf'], key: string, locale: 'en' | 'it'): string {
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

type Params = Readonly<Record<string, string | number>>;

/** What `warn.overrideStale` says, from the key and the computed values the engine reports. */
export function staleParams(t: Translate, nameOf: Content['nameOf'], params: Params, locale: 'en' | 'it'): Params {
  const key = String(params['key']);
  const value = (v: string | number | undefined) => (isLevelKey(key) ? levelValueName(t, Number(v)) : String(v));
  return { key: keyLabel(t, nameOf, key, locale), was: value(params['was']), now: value(params['now']) };
}
