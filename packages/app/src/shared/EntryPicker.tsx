import { useEffect, useState } from 'react';
import { useI18n } from '../i18n/index.ts';
import { useContent } from './content-context.ts';

const MIN_QUERY = 2;
const SHOWN_MATCHES = 30;

interface Props {
  readonly kinds: readonly string[]
  readonly value: string
  readonly onChange: (id: string) => void
  /** What the search looks for, when it is one kind of thing. */
  readonly label?: string
  /** Narrows what is offered. */
  readonly accepts?: (id: string) => boolean
  readonly labelOf?: (id: string) => string
}

/** An entry of the packs found by typing part of its name. */
export function EntryPicker({ kinds, value, onChange, label, accepts, labelOf }: Props) {
  const { t, locale } = useI18n();
  const search = label ?? t('fx.search');
  const { idsOfKind, nameOf } = useContent();
  const [query, setQuery] = useState('');
  const words = query.trim().toLocaleLowerCase(locale);
  const matches = words.length < MIN_QUERY ? [] : kinds.flatMap((k) => idsOfKind(k)).filter((id) => nameOf(id, locale).toLocaleLowerCase(locale).includes(words) && (accepts === undefined || accepts(id))).slice(0, SHOWN_MATCHES);
  const shown = matches.includes(value) ? value : (matches[0] ?? '');
  // The first match stands as chosen until the person picks another.
  useEffect(() => {
    if (shown !== value) onChange(shown);
  }, [shown, value, onChange]);
  return (
    <>
      <input type="search" value={query} placeholder={search} aria-label={search} onChange={(e) => setQuery(e.target.value)} />
      {words.length >= MIN_QUERY && matches.length === 0 && <p className="m-0 text-sm text-muted-foreground">{t('inv.noMatch')}</p>}
      {matches.length > 0 && (
        <select value={shown} onChange={(e) => onChange(e.target.value)}>
          {matches.map((id) => (
            <option key={id} value={id}>
              {labelOf ? labelOf(id) : nameOf(id, locale)}
            </option>
          ))}
        </select>
      )}
    </>
  );
}
