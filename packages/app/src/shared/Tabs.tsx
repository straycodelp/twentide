import type { ReactNode } from 'react';

interface Props<T extends string> {
  readonly tabs: readonly { readonly id: T, readonly label: string, readonly count?: number | undefined }[]
  readonly value: T
  readonly onChange: (id: T) => void
  readonly label: string
}

/** A strip of tabs that scrolls sideways on a narrow screen. */
export function Tabs<T extends string>({ tabs, value, onChange, label }: Props<T>): ReactNode {
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {tabs.map((tab) => (
        <button key={tab.id} role="tab" aria-selected={tab.id === value} className={tab.id === value ? 'tab active' : 'tab'} onClick={() => onChange(tab.id)}>
          {tab.label}
          {tab.count ? <span className="count">{tab.count}</span> : null}
        </button>
      ))}
    </div>
  );
}
