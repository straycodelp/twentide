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

/** Who a refused target is: the character or combatant a reason names, by its name. */
export interface Names {
  readonly characters: Readonly<Record<string, { readonly name: string }>>
  readonly combatants: Readonly<Record<string, { readonly name: string }>>
}

/** The text of a reason; with `names`, a refused target of a command on several is named. */
export function reasonText(t: Translate, code: string, params?: Readonly<Record<string, string | number>>, names?: Names): string {
  const key = `reason.${code}`;
  const said = code === 'denied' && typeof params?.['text'] === 'string' ? t('reason.deniedWhy', { text: params['text'] }) : null;
  const text = said ?? (has(key) ? t(key) : t('reason.other', { code }));
  const who = names === undefined ? undefined : names.characters[String(params?.['character'])]?.name ?? names.combatants[String(params?.['combatant'])]?.name;
  return who === undefined ? text : t('reason.named', { reason: text, name: who });
}

/** Why the table took no note of a command, when there are words for it. */
export function droppedText(t: Translate, code: string | undefined): string | null {
  const key = `reason.${code}`;
  return code !== undefined && has(key) ? t(key) : null;
}

/** What takes something away: done at once or after a question, and offered back. */
export const REMOVALS: readonly string[] = ['removeItem', 'forgetSpell', 'endEffect', 'removeCondition', 'removeCombatant', 'endCombat', 'removeEncounter', 'removeNote'];

/** What deserves a notice: what takes much away, gives much back, or changes something off the screen. */
export const NOTIFIED: ReadonlySet<string> = new Set(['applyDamage', 'heal', 'setTempHp', 'shortRest', 'longRest', 'gainLevel', 'gainLevels', 'damageTargets', 'healTargets', 'removeLevel', 'castSpell', ...REMOVALS]);

/** A rule that a command broke, in words. */
export function ruleText(t: Translate, rule: string): string {
  const key = `rule.${rule}`;
  return has(key) ? t(key) : t('reason.rules');
}
