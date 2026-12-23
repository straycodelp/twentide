// The account: what its plan gives, and the devices signed in to it.
import { useI18n } from '../i18n/index.ts';
import { CAMPAIGNS_PAGE } from '../route.ts';
import { useTitle } from '../shared/useTitle.ts';
import { Status } from '../ui/gate.tsx';
import { PageHeader, Panel, Warning } from '../ui/kit.tsx';
import { PageShell } from './PageShell.tsx';
import { PlanPanel } from './PlanPanel.tsx';
import { Sessions } from './Sessions.tsx';
import { Unreachable } from './Unreachable.tsx';
import { useAccount } from './useAccount.ts';

export function AccountPage() {
  const { t } = useI18n();
  const { account, failed, load } = useAccount();
  useTitle(t('web.account.title'));
  if (!account) return failed ? <Unreachable onRetry={() => void load()} /> : <Status>{t('common.loading')}</Status>;
  return (
    <PageShell email={account.email}>
      <a href={CAMPAIGNS_PAGE} className="self-start underline">
        {t('web.campaigns.title')}
      </a>
      <PageHeader title={t('web.account.title')} />
      {failed && <Warning>{t('web.problem.unreachable')}</Warning>}
      <PlanPanel plan={account.plan} />
      <Panel>
        <Sessions sessions={account.sessions} onChanged={load} />
      </Panel>
    </PageShell>
  );
}
