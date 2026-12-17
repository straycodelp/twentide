// The frame of both apps: a side menu on a wide screen, a bar at the bottom on a narrow one.
import type { ReactNode } from 'react';
import { LanguagePicker } from './LanguagePicker.tsx';

export interface NavItem<T extends string> {
  readonly id: T
  readonly label: string
  readonly count?: number | undefined
}

interface Props<T extends string> {
  readonly title: string
  readonly items: readonly NavItem<T>[]
  readonly value: T
  readonly onChange: (id: T) => void
  readonly banner?: ReactNode
  readonly footer?: ReactNode
  readonly children: ReactNode
}

export function Shell<T extends string>({ title, items, value, onChange, banner, footer, children }: Props<T>): ReactNode {
  return (
    <div className="shell">
      <aside className="side">
        <h1 className="side-title">{title}</h1>
        <nav className="menu" aria-label={title}>
          {items.map((item) => (
            <button key={item.id} className={item.id === value ? 'menu-item active' : 'menu-item'} aria-current={item.id === value ? 'page' : undefined} onClick={() => onChange(item.id)}>
              <span>{item.label}</span>
              {item.count ? <span className="count">{item.count}</span> : null}
            </button>
          ))}
        </nav>
        <div className="side-foot">
          <LanguagePicker />
        </div>
      </aside>
      <main className="page">
        {banner}
        {children}
        {footer && <footer className="muted small">{footer}</footer>}
      </main>
    </div>
  );
}
