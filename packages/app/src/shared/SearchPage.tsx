// The one search over the campaign's content, the same for the DM and for a player.
import { ChevronDown, Search } from 'lucide-react';
import { useDeferredValue, useMemo, useState, type ReactNode } from 'react';
import { useI18n, type MessageKey } from '../i18n/index.ts';
import { cn } from '../ui/cn.ts';
import { Badge, Btn, EmptyState, PageHeader, Segmented } from '../ui/kit.tsx';
import { useContent } from './content-context.ts';
import { factsOf } from './entry-facts.ts';
import { RichText } from './RichText.tsx';
import { GROUPS, indexOf, search, type Filter, type Indexed } from './search.ts';

const SHOWN_AT_ONCE = 40;

/** What was looked for, kept by the app while another section is open. */
export interface Looked {
  readonly query: string
  readonly filter: Filter
  readonly open: string | null
}

export const NOTHING_LOOKED: Looked = { query: '', filter: 'all', open: null };

interface Props {
  readonly looked: Looked
  readonly onChange: (next: Looked) => void
}

export function SearchPage({ looked, onChange }: Props): ReactNode {
  const { t, locale } = useI18n();
  const content = useContent();
  const index = useMemo(() => indexOf(content, locale), [content, locale]);
  const [shown, setShown] = useState(SHOWN_AT_ONCE);
  const query = useDeferredValue(looked.query);
  const found = useMemo(() => search(index, query, looked.filter), [index, query, looked.filter]);
  const change = (next: Partial<Looked>): void => {
    setShown(SHOWN_AT_ONCE);
    onChange({ ...looked, ...next });
  };
  /** An entry another one points to, found by its name. */
  const goTo = (id: string): void => change({ query: content.nameOf(id, locale), filter: 'all', open: id });
  const waiting = found.length === 0 && looked.filter === 'all' && query.trim().length < 2;

  return (
    <section className="flex flex-col gap-4">
      <PageHeader title={t('search.title')} />
      <label className="m-0 flex h-12 flex-row items-center gap-2 rounded-md border border-border bg-background px-3 focus-within:ring-2 focus-within:ring-ring">
        <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <input type="search" autoFocus value={looked.query} placeholder={t('search.placeholder')} aria-label={t('search.title')} onChange={(e) => change({ query: e.target.value, open: null })} className="h-full min-w-0 flex-1 rounded-none border-0 bg-transparent p-0 outline-none focus-visible:shadow-none" />
      </label>
      <Segmented
        label={t('search.filter')}
        value={looked.filter}
        options={[{ id: 'all' as const, label: t('search.all') }, ...GROUPS.map((id) => ({ id, label: t(`search.group.${id}`) }))]}
        onChange={(filter) => change({ filter, open: null })}
      />
      {waiting && <EmptyState icon={<Search className="size-8" aria-hidden />} title={t('search.startTitle')} text={t('search.startText')} />}
      {!waiting && <p className="m-0 text-sm text-muted-foreground" role="status">{found.length === 0 ? t('search.none') : t('search.count', { n: found.length })}</p>}
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {found.slice(0, shown).map((entry) => (
          <Result key={entry.id} entry={entry} open={looked.open === entry.id} onToggle={() => onChange({ ...looked, open: looked.open === entry.id ? null : entry.id })} onSee={goTo} />
        ))}
      </ul>
      {found.length > shown && (
        <Btn variant="outline" className="self-center" onClick={() => setShown(shown + SHOWN_AT_ONCE)}>
          {t('search.more')}
        </Btn>
      )}
    </section>
  );
}

function Result({ entry, open, onToggle, onSee }: { readonly entry: Indexed, readonly open: boolean, readonly onToggle: () => void, readonly onSee: (id: string) => void }) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const { ids, level } = entry.from;
  const from = [...ids.map((id) => nameOf(id, locale)), ...(level === null ? [] : [t('spells.level', { level })])].join(', ');
  return (
    <li className="rounded-md border border-border">
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-12 w-full flex-wrap items-center gap-2 border-0 bg-transparent px-3 text-left text-foreground">
        <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="font-medium">{entry.name}</span>
          {entry.other !== null && <span className="ml-2 text-sm text-muted-foreground">{entry.other}</span>}
          {from !== '' && <span className="block text-sm text-muted-foreground">{from}</span>}
        </span>
        <Badge>{t(`search.kind.${entry.kind}` as MessageKey)}</Badge>
      </button>
      {open && <Found id={entry.id} onSee={onSee} />}
    </li>
  );
}

function Found({ id, onSee }: { readonly id: string, readonly onSee: (id: string) => void }) {
  const { t, locale, unit, distance } = useI18n();
  const content = useContent();
  const { lines, parts, links } = factsOf(content, id, { t, locale, unit, distance });
  return (
    <div className="flex flex-col gap-3 border-t border-border px-3 py-3 text-sm">
      {lines.length > 0 && (
        <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          {lines.map((line) => (
            <div key={line.key} className="contents">
              <dt className="font-semibold">{line.label}</dt>
              <dd className="m-0 min-w-0 text-muted-foreground">{line.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {parts.map((part, i) => (
        <div key={i}>
          {part.name !== null && <p className="m-0 font-semibold">{part.name}</p>}
          <RichText text={part.text} className="text-muted-foreground" />
        </div>
      ))}
      {lines.length === 0 && parts.length === 0 && links.length === 0 && <p className="m-0 text-muted-foreground">{t('search.noText')}</p>}
      {links.map((link) => (
        <div key={link.label} className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">{link.label}</span>
          {link.ids.map((other) => (
            <Btn key={other} size="sm" variant="outline" onClick={() => onSee(other)}>
              {content.nameOf(other, locale)}
            </Btn>
          ))}
        </div>
      ))}
    </div>
  );
}
