// The one search, over whatever the reader is doing: the campaign's content, its characters and the journal. The same
// for the DM and for a player.
import { ChevronDown, ChevronRight, Search, X } from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useI18n, type MessageKey } from '../i18n/index.ts';
import { cn } from '../ui/cn.ts';
import { Badge, Btn, EmptyState, IconBtn, Overlay, Segmented } from '../ui/kit.tsx';
import { useContent } from './content-context.ts';
import { factsOf } from './entry-facts.ts';
import { RichText } from './RichText.tsx';
import { StatBlock } from './StatBlock.tsx';
import { groupsOf, indexOf, isOwn, search, searchGroups, type Filter, type Indexed, type Own } from './search.ts';

const SHOWN_AT_ONCE = 40;
const SHOWN_PER_GROUP = 5;

/** What was looked for, kept by the app while the window is closed. */
export interface Looked {
  readonly query: string
  readonly filter: Filter
  readonly open: string | null
}

export const NOTHING_LOOKED: Looked = { query: '', filter: 'all', open: null };

interface Props {
  readonly looked: Looked
  readonly onChange: (next: Looked) => void
  /** The characters and the journal, found before the content. */
  readonly own: readonly Own[]
  readonly onCharacter: (id: string) => void
}

interface WindowProps extends Props {
  readonly open: boolean
  readonly onOpen: () => void
  readonly onClose: () => void
}

export function SearchWindow({ open, onOpen, onClose, ...found }: WindowProps): ReactNode {
  const { t } = useI18n();
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'k') return;
      e.preventDefault();
      onOpen();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onOpen]);
  return (
    <Overlay open={open} onClose={onClose} title={t('search.title')} reading>
      <Finder {...found} />
    </Overlay>
  );
}

function Finder({ looked, onChange, own, onCharacter }: Props): ReactNode {
  const { t, locale } = useI18n();
  const content = useContent();
  const top = useRef<HTMLElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const indexed = useMemo(() => indexOf(content, locale), [content, locale]);
  const index = useMemo(() => [...own, ...indexed], [own, indexed]);
  const [shown, setShown] = useState(SHOWN_AT_ONCE);
  const query = useDeferredValue(looked.query);
  const byGroup = useMemo(() => (looked.filter === 'all' ? searchGroups(index, query) : null), [index, query, looked.filter]);
  const found = useMemo(() => (looked.filter === 'all' ? [] : search(index, query, looked.filter)), [index, query, looked.filter]);
  const count = byGroup === null ? found.length : byGroup.reduce((sum, { entries }) => sum + entries.length, 0);
  const groups = useMemo(() => groupsOf(index), [index]);
  const change = (next: Partial<Looked>): void => {
    setShown(SHOWN_AT_ONCE);
    onChange({ ...looked, ...next });
    top.current?.scrollIntoView({ block: 'start' });
  };
  /** An entry another one points to, found by its name. */
  const goTo = (id: string): void => change({ query: content.nameOf(id, locale), filter: 'all', open: id });
  const waiting = count === 0 && looked.filter === 'all' && query.trim().length < 2;
  const row = (entry: Indexed | Own): ReactNode => (
    <Result
      key={entry.id}
      entry={entry}
      open={looked.open === entry.id}
      onToggle={() => (entry.group === 'character' ? onCharacter(entry.id) : onChange({ ...looked, open: looked.open === entry.id ? null : entry.id }))}
      onSee={goTo}
    />
  );
  /** The first of a group; the open one is always among them. */
  const firstOf = (entries: readonly (Indexed | Own)[]): readonly (Indexed | Own)[] => {
    const first = entries.slice(0, SHOWN_PER_GROUP);
    const open = entries.find((e) => e.id === looked.open);
    return open === undefined || first.includes(open) ? first : [open, ...first.slice(0, -1)];
  };

  return (
    <section ref={top} className="flex scroll-mt-4 flex-col gap-4">
      <div className="sticky -top-4 z-10 -mx-4 -mt-4 bg-popover px-4 pt-4 pb-1">
        <div className="flex h-12 items-center gap-2 rounded-md border border-edge bg-background pl-3 focus-within:ring-2 focus-within:ring-ring">
          <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <input
            ref={(input) => {
              box.current = input;
              // The dialog gives its focus to this one as it opens.
              input?.setAttribute('autofocus', '');
            }}
            type="text"
            role="searchbox"
            inputMode="search"
            enterKeyHint="search"
            autoComplete="off"
            value={looked.query}
            placeholder={t('search.placeholder')}
            aria-label={t('search.title')}
            // What was looked for before is there to read again, and gives way to what is typed.
            onFocus={(e) => e.target.select()}
            onChange={(e) => change({ query: e.target.value, open: null })}
            className="h-full min-w-0 flex-1 rounded-none border-0 bg-transparent p-0 outline-none focus-visible:shadow-none"
          />
          {looked.query !== '' && (
            <IconBtn
              label={t('search.clear')}
              onClick={() => {
                change({ query: '', open: null });
                box.current?.focus();
              }}
            >
              <X className="size-4" />
            </IconBtn>
          )}
        </div>
      </div>
      <Segmented
        label={t('search.filter')}
        value={looked.filter}
        options={[{ id: 'all' as const, label: t('search.all') }, ...groups.map((id) => ({ id, label: t(`search.group.${id}`) }))]}
        onChange={(filter) => change({ filter, open: null })}
      />
      {waiting && <EmptyState icon={<Search className="size-8" aria-hidden />} title={t('search.startTitle')} text={t('search.startText')} />}
      {!waiting && <p className="m-0 text-sm text-muted-foreground" role="status">{count === 0 ? t('search.none') : t('search.count', { n: count })}</p>}
      {byGroup !== null ? (
        byGroup.map(({ group, entries }) => (
          <section key={group} className="search-group flex flex-col gap-2">
            <div className="flex min-h-9 items-center justify-between gap-2">
              <h3 className="m-0 text-sm font-semibold tracking-wide text-muted-foreground uppercase">{t(`search.group.${group}`)}</h3>
              {entries.length > SHOWN_PER_GROUP && (
                <Btn size="sm" variant="ghost" onClick={() => change({ filter: group })}>
                  {t('search.showAll', { n: entries.length })}
                </Btn>
              )}
            </div>
            <ul className="m-0 flex list-none flex-col gap-2 p-0">{firstOf(entries).map(row)}</ul>
          </section>
        ))
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">{found.slice(0, shown).map(row)}</ul>
      )}
      {found.length > shown && (
        <Btn variant="outline" className="self-center" onClick={() => setShown(shown + SHOWN_AT_ONCE)}>
          {t('search.more')}
        </Btn>
      )}
    </section>
  );
}

function Result({ entry, open, onToggle, onSee }: { readonly entry: Indexed | Own, readonly open: boolean, readonly onToggle: () => void, readonly onSee: (id: string) => void }) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  // A character opens its sheet; the rest is read here.
  const leaves = entry.group === 'character';
  const from = isOwn(entry) ? entry.detail : [...entry.from.ids.map((id) => nameOf(id, locale)), ...(entry.from.level === null ? [] : [t('spells.level', { level: entry.from.level })])].join(', ');
  return (
    <li className="rounded-md border border-border">
      <button type="button" aria-expanded={leaves ? undefined : open} onClick={onToggle} className="flex min-h-12 w-full flex-wrap items-center gap-2 border-0 bg-transparent px-3 text-left text-foreground">
        {leaves ? <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden /> : <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} aria-hidden />}
        <span className="min-w-0 flex-1">
          <span className="font-medium">{entry.name}</span>
          {!isOwn(entry) && entry.other !== null && <span className="ml-2 text-sm text-muted-foreground">{entry.other}</span>}
          {from !== '' && <span className="block text-sm text-muted-foreground">{from}</span>}
        </span>
        {!isOwn(entry) && <Badge>{t(`search.kind.${entry.kind}` as MessageKey)}</Badge>}
      </button>
      {open && !leaves && (isOwn(entry) ? <p className="m-0 border-t border-border p-3 text-sm leading-relaxed wrap-break-word whitespace-pre-wrap">{entry.body || t('search.noText')}</p> : <Found id={entry.id} onSee={onSee} />)}
    </li>
  );
}

function Found({ id, onSee }: { readonly id: string, readonly onSee: (id: string) => void }) {
  const { t, locale, unit, distance } = useI18n();
  const content = useContent();
  if (content.entry(id)?.kind === 'monster') {
    return (
      <div className="border-t border-border p-3 text-sm">
        <StatBlock id={id} />
      </div>
    );
  }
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
