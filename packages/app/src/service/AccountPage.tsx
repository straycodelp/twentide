// The account: what its plan gives, and the devices signed in to it.
import { LOCALES, useI18n, type Locale } from '../i18n/index.ts';
import { useTitle } from '../shared/useTitle.ts';
import { Choice } from '../ui/Choice.tsx';
import { Status } from '../ui/gate.tsx';
import { PageHeader, Panel, Warning } from '../ui/kit.tsx';
import { AllCampaigns } from './AccountRows.tsx';
import { DeleteAccount } from './DeleteAccount.tsx';
import { DeletionNotice } from './DeletionNotice.tsx';
import { PageShell } from './PageShell.tsx';
import { PlanPanel } from './PlanPanel.tsx';
import { Sessions } from './Sessions.tsx';
import { Unreachable } from './Unreachable.tsx';
import { useAccount } from './useAccount.ts';

export function AccountPage() {
  const { t, locale, setLocale } = useI18n();
  const { account, failed, load } = useAccount();
  useTitle(t('web.account.title'));
  if (!account) return failed ? <Unreachable onRetry={() => void load()} /> : <Status>{t('common.loading')}</Status>;
  return (
    <PageShell email={account.email}>
      <div className="flex flex-col items-start gap-1">
        <AllCampaigns className="ml-[-0.8rem]" />
        <PageHeader title={t('web.account.title')} />
      </div>
      {failed && <Warning>{t('web.problem.unreachable')}</Warning>}
      <DeletionNotice due={account.deletion} onChanged={load} />
      <PlanPanel plan={account.plan} />
      <Sessions sessions={account.sessions} onChanged={load} />
      <Panel className="p-4">
        <Choice label={t('common.language')} value={locale} options={Object.keys(LOCALES) as Locale[]} name={(l) => l.toUpperCase()} onChange={setLocale} />
      </Panel>
      {account.deletion === null && <DeleteAccount email={account.email} campaigns={account.campaigns} onChanged={load} />}
    </PageShell>
  );
}
