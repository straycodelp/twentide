import type { MessageKey, Translate } from '../i18n/index.ts';
import { en } from '../i18n/en.ts';

const has = (key: string): key is MessageKey => Object.hasOwn(en, key);

export function commandLabel(t: Translate, type: string): string {
  const key = `command.${type}`;
  return has(key) ? t(key) : t('command.other', { type });
}

/** The text of `prefix.slug`, or the slug itself when no locale has that key (a homebrew damage type). */
export function slugText(t: Translate, prefix: string, slug: string): string {
  const key = `${prefix}.${slug}`;
  return has(key) ? t(key) : slug;
}

export function reasonText(t: Translate, code: string): string {
  const key = `reason.${code}`;
  return has(key) ? t(key) : t('reason.other', { code });
}

/** What takes something away: done at once or after a question, and offered back. */
export const REMOVALS: readonly string[] = ['removeItem', 'forgetSpell', 'endEffect', 'removeCondition', 'removeCombatant', 'endCombat', 'removeEncounter'];

/** What deserves a notice: what takes much away, gives much back, or changes something off the screen. */
export const NOTIFIED: ReadonlySet<string> = new Set(['applyDamage', 'heal', 'setTempHp', 'shortRest', 'longRest', 'gainLevel', 'removeLevel', 'castSpell', ...REMOVALS]);
