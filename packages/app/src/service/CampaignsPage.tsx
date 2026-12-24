// "Your campaigns": the campaigns of the account and a new one.
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useI18n } from '../i18n/index.ts';
import { dmPage, playerPage } from '../route.ts';
import { useTitle } from '../shared/useTitle.ts';
import { Status } from '../ui/gate.tsx';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import { Btn, Overlay, PageHeader, Panel, PanelHeader, Warning } from '../ui/kit.tsx';
import { createCampaign, mayMake, newOperation, unlinkCampaign, type Account } from './api.ts';
import { CampaignCard } from './CampaignCard.tsx';
import { CampaignDeletion } from './CampaignDeletion.tsx';
import { DeletionNotice } from './DeletionNotice.tsx';
import { enterAsPlayer } from './enter.ts';
import { ImportCampaign } from './ImportCampaign.tsx';
import { PageShell } from './PageShell.tsx';
import { PlanNotice } from './PlanNotice.tsx';
import { Unreachable } from './Unreachable.tsx';
import { useAccount } from './useAccount.ts';
import { useAttempt } from './useAttempt.ts';

const NAME_MAX = 80;

/** The campaigns the account is the DM of, then those it plays in. */
function CampaignGrid({ campaigns, playing, onChanged }: Pick<Account, 'campaigns' | 'playing'> & { readonly onChanged: () => Promise<void> }) {
  const { t, locale } = useI18n();
  const { busy, problem, attempt } = useAttempt();
  return (
    <>
      {problem && <Warning>{t(`web.problem.${problem}`)}</Warning>}
      <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-4 p-0">
        {campaigns.map((c) => (
          <CampaignCard
            key={`dm:${c.slug}`}
            name={c.name}
            dm
            about={c.deletion === null ? t('web.campaigns.created', { date: new Date(c.created).toLocaleDateString(locale) }) : t('web.campaigns.deleteDue', { date: new Date(c.deletion).toLocaleDateString(locale) })}
            onOpen={() => location.assign(dmPage(c.slug))}
          >
            <CampaignDeletion campaign={c} disabled={busy} act={(work) => void attempt(async () => work().then(onChanged))} />
          </CampaignCard>
        ))}
        {playing.map((c) => (
          <CampaignCard
            key={`player:${c.slug}`}
            name={c.name}
            about={t('web.campaigns.playing', { name: c.player })}
            disabled={busy}
            onOpen={() => void attempt(async () => enterAsPlayer(c.slug).then(() => location.assign(playerPage(c.slug))))}
          >
            <ConfirmButton
              label={t('web.campaigns.unlink')}
              question={t('web.campaigns.unlinkConfirm', { player: c.player, name: c.name })}
              disabled={busy}
              onConfirm={() => void attempt(async () => unlinkCampaign(c.slug).then(onChanged))}
            />
          </CampaignCard>
        ))}
      </ul>
    </>
  );
}

function NewCampaign() {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [dmName, setDmName] = useState('');
  // Sent again after a lost answer, the same request makes no second campaign.
  const [operation, setOperation] = useState(newOperation);
  const { busy, problem, attempt } = useAttempt();
  const typed = (set: (value: string) => void) => (value: string): void => {
    set(value);
    setOperation(newOperation());
  };
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void attempt(async () => location.assign(dmPage((await createCampaign(operation, name, dmName)).slug)));
      }}
    >
      <label className="m-0 flex flex-col gap-1">
        {t('dm.new.campaignName')}
        <input value={name} maxLength={NAME_MAX} onChange={(e) => typed(setName)(e.target.value)} />
      </label>
      <label className="m-0 flex flex-col gap-1">
        {t('dm.new.dmName')}
        <input value={dmName} maxLength={NAME_MAX} onChange={(e) => typed(setDmName)(e.target.value)} />
      </label>
      {problem && <Warning>{t(`web.problem.${problem}`)}</Warning>}
      <Btn type="submit" variant="primary" className="self-start" disabled={busy || !name.trim() || !dmName.trim()}>
        {t('dm.new.create')}
      </Btn>
    </form>
  );
}

/** With no campaign yet, what makes the first one is in sight; afterwards it is asked for. */
function FirstCampaign({ canMake }: { readonly canMake: boolean }) {
  const { t } = useI18n();
  return (
    <>
      <div className="flex flex-col gap-1">
        <p className="m-0">{t('web.campaigns.empty')}</p>
        <p className="m-0 text-sm text-muted-foreground">{t('web.campaigns.playingHint')}</p>
      </div>
      {canMake && (
        <div className="grid items-start gap-4 md:grid-cols-2">
          <Panel>
            <PanelHeader title={t('web.campaigns.new')} />
            <div className="p-4">
              <NewCampaign />
            </div>
          </Panel>
          <Panel>
            <PanelHeader title={t('web.import.title')} />
            <div className="p-4">
              <ImportCampaign />
            </div>
          </Panel>
        </div>
      )}
    </>
  );
}

export function CampaignsPage() {
  const { t } = useI18n();
  const { account, failed, load } = useAccount();
  const [adding, setAdding] = useState<'new' | 'import' | null>(null);
  useTitle(t('web.campaigns.title'));
  if (!account) return failed ? <Unreachable onRetry={() => void load()} /> : <Status>{t('common.loading')}</Status>;
  const none = account.campaigns.length + account.playing.length === 0;
  const canMake = mayMake(account.plan);
  const close = (): void => setAdding(null);
  return (
    <PageShell email={account.email}>
      <PageHeader
        title={t('web.campaigns.title')}
        action={
          !none && canMake && (
            <div className="flex flex-wrap gap-2">
              <Btn variant="outline" onClick={() => setAdding('import')}>
                {t('web.campaigns.import')}
              </Btn>
              <Btn variant="primary" onClick={() => setAdding('new')}>
                <Plus aria-hidden="true" className="size-4" />
                {t('web.campaigns.new')}
              </Btn>
            </div>
          )
        }
      />
      {failed && <Warning>{t('web.problem.unreachable')}</Warning>}
      <DeletionNotice due={account.deletion} onChanged={load} />
      <PlanNotice plan={account.plan} />
      {none ? <FirstCampaign canMake={canMake} /> : <CampaignGrid campaigns={account.campaigns} playing={account.playing} onChanged={load} />}
      <Overlay open={adding === 'new'} onClose={close} title={t('web.campaigns.new')}>
        <NewCampaign />
      </Overlay>
      <Overlay open={adding === 'import'} onClose={close} title={t('web.import.title')}>
        <ImportCampaign />
      </Overlay>
    </PageShell>
  );
}
