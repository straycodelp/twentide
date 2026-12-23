// The frame of both apps: a side menu on a wide screen, a bar at the bottom on a narrow one.
import {
  Backpack,
  Clock,
  Ellipsis,
  Search,
  Settings as SettingsIcon,
  SlidersHorizontal,
  Swords,
  Inbox,
  NotebookPen,
  Map as MapIcon,
  UserRound,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import { Fragment, type ReactNode } from 'react';
import { useI18n } from '../i18n/index.ts';
import { Popover } from '../ui/Popover.tsx';
import { IconBtn } from '../ui/kit.tsx';
import { useBarRoom } from './useBarRoom.ts';

export interface NavItem<T extends string> {
  readonly id: T
  readonly label: string
  /** The name in the bottom bar, where the full one does not fit. */
  readonly short?: string | undefined
  /** Which entries the bar keeps when not all fit: the lowest first, then the order of the menu. */
  readonly rank?: number | undefined
  readonly count?: number | undefined
  /** The heading of the group this item starts, on the wide menu. */
  readonly group?: string | undefined
}

/** The drawing of each section, by its id: the two apps share the ones they have in common. */
const ICONS: Readonly<Record<string, LucideIcon>> = {
  join: UsersRound,
  characters: UserRound,
  mine: UserRound,
  party: UsersRound,
  fight: Swords,
  encounters: MapIcon,
  requests: Inbox,
  journal: NotebookPen,
  history: Clock,
  campaign: SlidersHorizontal,
  settings: SettingsIcon,
  inventory: Backpack,
};

interface Props<T extends string> {
  readonly title: string
  readonly items: readonly NavItem<T>[]
  readonly value: T
  readonly onChange: (id: T) => void
  readonly banner?: ReactNode
  /** At the top and at the foot of the side menu; a narrow window shows neither. */
  readonly above?: ReactNode
  readonly below?: ReactNode
  /** Opens the search, in reach from every section. */
  readonly onSearch: () => void
  readonly children: ReactNode
}

function Entry<T extends string>({ item, active, label = item.label, onPick }: { readonly item: NavItem<T>, readonly active: boolean, readonly label?: string | undefined, readonly onPick: () => void }) {
  const Icon = ICONS[item.id];
  return (
    <button type="button" className={active ? 'menu-item active' : 'menu-item'} aria-current={active ? 'page' : undefined} onClick={onPick}>
      {Icon && <Icon aria-hidden="true" size={18} />}
      <span className="menu-label">{label}</span>
      {item.count ? <span className="count">{item.count}</span> : null}
    </button>
  );
}

export function Shell<T extends string>({ title, items, value, onChange, banner, above, below, onSearch, children }: Props<T>): ReactNode {
  const { t } = useI18n();
  const [bar, room] = useBarRoom();
  // When they do not all fit, the last place in the bar opens the rest.
  const inBar = room !== Infinity;
  const kept = new Set(items.toSorted((a, b) => (a.rank ?? items.length) - (b.rank ?? items.length)).slice(0, items.length <= room ? room : room - 1));
  const shown = items.filter((item) => kept.has(item));
  const rest = items.filter((item) => !kept.has(item));
  const waiting = rest.reduce((n, item) => n + (item.count ?? 0), 0);
  return (
    <div className="shell">
      <header className="topbar">
        <p className="topbar-title">{title}</p>
        <IconBtn label={t('search.title')} onClick={onSearch}>
          <Search className="size-5" />
        </IconBtn>
      </header>
      <aside className="side">
        {above && <div className="side-wide side-head">{above}</div>}
        <h1 className="side-title">{title}</h1>
        <button type="button" className="side-search" aria-keyshortcuts="Control+K" onClick={onSearch}>
          <Search aria-hidden="true" size={16} />
          <span className="flex-1">{t('search.title')}</span>
          <kbd aria-hidden="true">Ctrl K</kbd>
        </button>
        <nav ref={bar} className="menu" aria-label={title}>
          {shown.map((item) => (
            <Fragment key={item.id}>
              {item.group && <p className="menu-group">{item.group}</p>}
              <Entry item={item} active={item.id === value} label={inBar ? item.short : undefined} onPick={() => onChange(item.id)} />
            </Fragment>
          ))}
          {rest.length > 0 && (
            <Popover
              label={t('nav.more')}
              trigger={({ toggle, open }) => (
                <button type="button" className={rest.some((item) => item.id === value) ? 'menu-item active' : 'menu-item'} aria-expanded={open} onClick={toggle}>
                  <Ellipsis aria-hidden="true" size={18} />
                  <span className="menu-label">{t('nav.more')}</span>
                  {waiting ? <span className="count">{waiting}</span> : null}
                </button>
              )}
            >
              {(close) => (
                <div className="menu-more">
                  {rest.map((item) => (
                    <Entry
                      key={item.id}
                      item={item}
                      active={item.id === value}
                      onPick={() => {
                        onChange(item.id);
                        close();
                      }}
                    />
                  ))}
                </div>
              )}
            </Popover>
          )}
        </nav>
        {below && <div className="side-wide side-foot">{below}</div>}
      </aside>
      <main className="page">
        {banner}
        {children}
      </main>
    </div>
  );
}
