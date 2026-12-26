// What a request asks, in words that stand alone: for a corrected number, which one, from what and to what.
import { valueOf, type Character, type DerivedSheet } from '@twentide/core';
import type { Content } from '../content.ts';
import type { Translate } from '../i18n/index.ts';
import { fieldLabel } from './correction-text.ts';
import { about, type Known } from './history-text.ts';
import { keyLabel } from './key-label.ts';
import { madeOf, partNamer, sumText, targetOf } from './made-of.ts';
import { isLevelKey, levelValueName } from './proficiency-level.ts';

type Args = Readonly<Record<string, unknown>>;
type Locale = 'en' | 'it';

export interface RequestText {
  /** Absent for a command that is told by its name. */
  readonly title: string | null
  readonly detail: string
  /** What the number is made of before the change; null when nothing explains it. */
  readonly now: string | null
}

interface Change {
  readonly label: string
  /** Absent when the value before cannot be told. */
  readonly from?: string | undefined
  readonly to: string
}

function forced(t: Translate, content: Content, args: Args, locale: Locale, sheet: DerivedSheet | null): Change | null {
  const { key, value } = args;
  if (typeof key !== 'string' || (typeof value !== 'number' && value !== null)) return null;
  const say = (n: number): string => (isLevelKey(key) ? levelValueName(t, n) : String(n));
  const now = sheet ? valueOf(sheet, key) : null;
  const computed = sheet && Object.hasOwn(sheet.overridden, key) ? sheet.overridden[key]?.computed : undefined;
  const to = value ?? computed;
  return {
    label: keyLabel(t, content.nameOf, key, locale),
    from: now === null || to === undefined ? undefined : say(now),
    to: to === undefined ? t('history.computedAgain') : say(to),
  };
}

function stored(t: Translate, content: Content, args: Args, locale: Locale, character: Character | undefined): Change | null {
  const { field } = args;
  if (typeof field !== 'string') return null;
  const label = fieldLabel(t, content.nameOf, field, args, locale);
  if (typeof args['from'] === 'number' && typeof args['to'] === 'number') return { label, from: String(args['from']), to: String(args['to']) };
  const cls = character?.classes.find((c) => c.class === args['class']);
  if (field === 'subclass') {
    const name = (id: unknown): string => (typeof id === 'string' ? content.nameOf(id, locale) : t('common.none'));
    return { label, from: cls && name(cls.subclass), to: name(args['subclass']) };
  }
  if (typeof args['value'] !== 'number') return null;
  const before = field === 'bonusMax' ? character?.hp.bonusMax : cls?.hpRolls[Number(args['level']) - 1];
  return { label, from: before === undefined ? undefined : String(before), to: String(args['value']) };
}

/** "Now 12 = 10 + 2 Dexterity", so that who decides sees what the new value replaces. */
function nowText(t: Translate, content: Content, { key }: Args, locale: Locale, character: Character): string | null {
  const target = typeof key === 'string' ? targetOf(key) : null;
  const explained = target && content.explain(character, target);
  const parts = madeOf(explained);
  if (!explained || parts === null || parts.length === 0) return null;
  return t('dm.requests.now', { value: explained.total, parts: sumText(parts, partNamer(t, content.nameOf, locale)) });
}

/**
 * `open`: the request is not decided yet, so the sheet of `character` still shows what it would change. Afterwards
 * only what the command itself carries says what was there before. `by` wrote the note: null for the reader.
 */
export function requestText(
  t: Translate,
  content: Content,
  known: Known,
  { type, args }: { readonly type: string, readonly args: Args },
  locale: Locale,
  { open, character, by }: { readonly open: boolean, readonly character: Character | undefined, readonly by: string | null },
): RequestText {
  const before = open ? character : undefined;
  const change =
    type === 'setOverride'
      ? forced(t, content, args, locale, before ? content.derive(before) : null)
      : type === 'correct'
        ? stored(t, content, args, locale, before)
        : null;
  if (!change) return { title: null, detail: about(t, content, known, args, locale), now: null };
  const values = change.from === undefined ? change.to : `${change.from} → ${change.to}`;
  const name = typeof args['character'] === 'string' ? known.characters[args['character']]?.name : undefined;
  const note = typeof args['note'] === 'string' && args['note'] !== '' ? by === null ? t('requests.youWrote', { note: args['note'] }) : t('requests.wrote', { name: by, note: args['note'] }) : undefined;
  return { title: `${change.label} ${values}`, detail: [name, note].filter(Boolean).join(' · '), now: type === 'setOverride' && before ? nowText(t, content, args, locale, before) : null };
}
