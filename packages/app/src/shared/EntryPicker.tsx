import { useEffect, useState } from 'react';
import { useI18n } from '../i18n/index.ts';
import { useContent } from './content-context.ts';

const MIN_QUERY = 2;
const SHOWN_MATCHES = 30;

interface Props {
  readonly kinds: readonly string[]
  readonly value: string
  readonly onChange: (id: string) => void
}

/** An entry of the packs found by typing part of its name. */
export function EntryPicker({ kinds, value, onChange }: Props) {
  const { t, locale } = useI18n();
  const { idsOfKind, nameOf } = useContent();
  const [query, setQuery] = useState('');
  const words = query.trim().toLocaleLowerCase(locale);
  const matches = words.length < MIN_QUERY ? [] : kinds.flatMap((k) => idsOfKind(k)).filter((id) => nameOf(id, locale).toLocaleLowerCase(locale).includes(words)).slice(0, SHOWN_MATCHES);
  const shown = matches.includes(value) ? value : (matches[0] ?? '');
  // The first match stands as chosen until the person picks another.
  useEffect(() => {
    if (shown !== value) onChange(shown);
  }, [shown, value, onChange]);
  return (
    <>
      <input type="search" value={query} placeholder={t('fx.search')} aria-label={t('fx.search')} onChange={(e) => setQuery(e.target.value)} />
      {words.length >= MIN_QUERY && matches.length === 0 && <p className="m-0 text-sm text-muted-foreground">{t('inv.noMatch')}</p>}
      {matches.length > 0 && (
        <select value={shown} onChange={(e) => onChange(e.target.value)}>
          {matches.map((id) => (
            <option key={id} value={id}>
              {nameOf(id, locale)}
            </option>
          ))}
        </select>
      )}
    </>
  );
}
