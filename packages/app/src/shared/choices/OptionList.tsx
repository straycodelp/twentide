// The options of a choice as a list to tick: each with its name and, on request, its text.
import { useState } from 'react';
import { useI18n } from '../../i18n/index.ts';
import { Badge } from '../../ui/kit.tsx';
import { RichText } from '../RichText.tsx';

export interface Pickable {
  readonly value: string
  readonly label: string
  readonly desc: string
  /** The character lacks what the option asks for: still offered, since rules advise. */
  readonly unmet?: boolean
}

/** Longer lists are searched rather than scrolled. */
const SEARCHED = 12;

export function OptionList({ options, held = [], picked, choose, onToggle, name, sorted = true }: {
  readonly options: readonly Pickable[]
  /** Names of options left out because the character has them already: said when one is searched, or at once in a short list. */
  readonly held?: readonly string[]
  readonly picked: readonly string[]
  readonly choose: number
  readonly onToggle: (value: string) => void
  /** Names the group of radio buttons. */
  readonly name: string
  /** By name; off for lists with an order of their own, as the abilities. */
  readonly sorted?: boolean
}) {
  const { t, locale } = useI18n();
  const [search, setSearch] = useState('');
  const wanted = search.trim().toLocaleLowerCase(locale);
  const found = options.filter((o) => o.label.toLocaleLowerCase(locale).includes(wanted));
  const shown = sorted ? found.toSorted((a, b) => a.label.localeCompare(b.label, locale)) : found;
  const searched = options.length > SEARCHED;
  // A list with no search box says at once what it leaves out.
  const heldFound = searched && wanted === '' ? [] : held.filter((label) => label.toLocaleLowerCase(locale).includes(wanted)).toSorted((a, b) => a.localeCompare(b, locale));
  const full = choose > 1 && picked.length >= choose;
  return (
    <div className="flex flex-col gap-2">
      {searched && <input type="search" className="w-full" aria-label={t('choose.search')} placeholder={t('choose.search')} value={search} onChange={(e) => setSearch(e.target.value)} />}
      {choose > 1 && <p className="m-0 text-sm text-muted-foreground" role="status">{t('choose.counter', { n: picked.length, max: choose })}</p>}
      {heldFound.length > 0 && <p className="m-0 text-sm text-muted-foreground" role="status">{t('spells.held', { names: heldFound.join(', ') })}</p>}
      <ul className="m-0 flex list-none flex-col p-0">
        {shown.map((o) => {
          const on = picked.includes(o.value);
          return (
            <li key={o.value} className="border-b border-border/60 last:border-b-0">
              <label className="m-0 flex min-h-11 cursor-pointer flex-row items-center gap-3 text-base">
                <input type={choose === 1 ? 'radio' : 'checkbox'} name={name} className="size-5 shrink-0" checked={on} disabled={!on && full} onChange={() => onToggle(o.value)} />
                <span className="flex-1">{o.label}</span>
                {o.unmet && <Badge tone="pending">{t('choose.unmet')}</Badge>}
              </label>
              {o.desc && (
                <details className="pb-2 pl-8 text-sm text-muted-foreground">
                  <summary className="cursor-pointer">{t('choose.about', { name: o.label })}</summary>
                  <RichText text={o.desc} className="mt-1" />
                </details>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
