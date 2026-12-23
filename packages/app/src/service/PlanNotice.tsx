// Why the plan lets less be done: said where it is noticed, the rest is on the page of the account.
import { useI18n } from '../i18n/index.ts';
import { Warning } from '../ui/kit.tsx';
import type { AccountPlan } from './api.ts';
import { planDay } from './plan-day.ts';

export function PlanNotice({ plan: { campaigns, space, until, lapsed } }: { readonly plan: AccountPlan }) {
  const { t, locale } = useI18n();
  if (lapsed) return <Warning>{t('web.plan.lapsed', { date: planDay(until, locale) })}</Warning>;
  if (campaigns.max === 0) return <p className="m-0">{t('web.plan.playOnly')}</p>;
  if (space.max !== null && space.used >= space.max) return <Warning>{t('web.problem.space')}</Warning>;
  if (campaigns.max !== null && campaigns.used >= campaigns.max) return <Warning>{t('web.problem.campaigns')}</Warning>;
  return null;
}
