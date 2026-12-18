// The frame of both apps: a side menu on a wide screen, a bar at the bottom on a narrow one.
import {
  Backpack,
  Clock,
  Settings as SettingsIcon,
  SlidersHorizontal,
  Swords,
  Inbox,
  UserRound,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import { Fragment, type ReactNode } from 'react';

export interface NavItem<T extends string> {
  readonly id: T
  readonly label: string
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
  requests: Inbox,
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
  readonly children: ReactNode
}

export function Shell<T extends string>({ title, items, value, onChange, banner, children }: Props<T>): ReactNode {
  return (
    <div className="shell">
      <aside className="side">
        <h1 className="side-title">{title}</h1>
        <nav className="menu" aria-label={title}>
          {items.map((item) => {
            const Icon = ICONS[item.id];
            return (
              <Fragment key={item.id}>
                {item.group && <p className="menu-group">{item.group}</p>}
                <button className={item.id === value ? 'menu-item active' : 'menu-item'} aria-current={item.id === value ? 'page' : undefined} onClick={() => onChange(item.id)}>
                  {Icon && <Icon aria-hidden="true" size={18} />}
                  <span className="menu-label">{item.label}</span>
                  {item.count ? <span className="count">{item.count}</span> : null}
                </button>
              </Fragment>
            );
          })}
        </nav>
      </aside>
      <main className="page">
        {banner}
        {children}
      </main>
    </div>
  );
}
