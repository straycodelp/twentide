// What the plan of the account gives, and how much of it is used. Shown only where there are limits.
import { useI18n } from '../i18n/index.ts';
import { Panel, PanelHeader, Warning } from '../ui/kit.tsx';
import type { AccountPlan } from './api.ts';

const MB = 1024 * 1024;
const DAY_MS = 24 * 60 * 60_000;

export function PlanPanel({ plan: { campaigns, players, space, until, lapsed } }: { readonly plan: AccountPlan }) {
  const { t, locale } = useI18n();
  if (campaigns.max === null && players === null && space.max === null && until === null) return null;
  const inMb = (bytes: number): string => Math.ceil(bytes / MB).toLocaleString(locale);
  // The day is the service's, wherever the page is read.
  const day = until === null ? '' : new Date(until - DAY_MS).toLocaleDateString(locale, { timeZone: 'UTC' });
  const lines = [
    campaigns.max !== null && t('web.plan.campaigns', { used: campaigns.used, max: campaigns.max }),
    players !== null && t('web.plan.players', { max: players }),
    space.max !== null && t('web.plan.space', { used: inMb(space.used), max: inMb(space.max) }),
    until !== null && !lapsed && t('web.plan.until', { date: day }),
  ].filter((line) => line !== false);
  return (
    <Panel>
      <PanelHeader title={t('web.plan.title')} />
      <div className="flex flex-col gap-3 p-4">
        {lapsed ? <Warning>{t('web.plan.lapsed', { date: day })}</Warning> : campaigns.max === 0 && <p className="m-0">{t('web.plan.playOnly')}</p>}
        {!lapsed && space.max !== null && space.used >= space.max && <Warning>{t('web.problem.space')}</Warning>}
        <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm text-muted-foreground tabular-nums">
          {lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </div>
    </Panel>
  );
}
