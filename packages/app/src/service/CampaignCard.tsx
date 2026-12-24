// A campaign on the account's page: the whole card opens it.
import type { ReactNode } from 'react';
import { useI18n } from '../i18n/index.ts';
import { Badge } from '../ui/kit.tsx';

export function CampaignCard({ name, dm = false, about, disabled = false, onOpen, children }: {
  readonly name: string
  /** The account is its DM. */
  readonly dm?: boolean
  readonly about: string
  readonly disabled?: boolean
  readonly onOpen: () => void
  /** What else can be done with it; it stays above the part that opens. */
  readonly children?: ReactNode
}) {
  const { t } = useI18n();
  return (
    <li className="relative flex flex-col justify-between gap-3 rounded-lg border border-border bg-card p-4 transition-colors focus-within:border-primary hover:border-primary">
      <div className="flex items-start justify-between gap-3">
        <h3 className="m-0 min-w-0 text-xl leading-tight">
          <button
            type="button"
            aria-label={t('web.campaigns.openOf', { name })}
            disabled={disabled}
            onClick={onOpen}
            className="min-h-0 border-0 bg-transparent p-0 text-left font-[inherit] wrap-break-word text-foreground after:absolute after:inset-0 after:rounded-lg"
          >
            {name}
          </button>
        </h3>
        <Badge tone={dm ? 'accent' : 'neutral'} className="shrink-0">
          {t(dm ? 'dm.members.dm' : 'web.campaigns.player')}
        </Badge>
      </div>
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-3">
        <p className="m-0 min-w-0 text-sm wrap-break-word text-muted-foreground">{about}</p>
        {children && <div className="relative flex flex-wrap gap-2">{children}</div>}
      </div>
    </li>
  );
}
