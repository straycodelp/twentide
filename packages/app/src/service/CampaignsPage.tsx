// "Your campaigns": the campaigns of the account and a new one.
import { useState, type ReactNode } from 'react';
import { useI18n } from '../i18n/index.ts';
import { dmPage, playerPage } from '../route.ts';
import { useTitle } from '../shared/useTitle.ts';
import { Status } from '../ui/gate.tsx';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import { Btn, PageHeader, Panel, PanelHeader, Warning } from '../ui/kit.tsx';
import { createCampaign, mayMake, newOperation, unlinkCampaign, type Account } from './api.ts';
import { enterAsPlayer } from './enter.ts';
import { ImportCampaign } from './ImportCampaign.tsx';
import { PageShell } from './PageShell.tsx';
import { PlanNotice } from './PlanNotice.tsx';
import { Unreachable } from './Unreachable.tsx';
import { useAccount } from './useAccount.ts';
import { useAttempt } from './useAttempt.ts';

const NAME_MAX = 80;

function CampaignRow({ name, about, disabled = false, onOpen, children }: { readonly name: string, readonly about: string, readonly disabled?: boolean, readonly onOpen: () => void, readonly children?: ReactNode }) {
  const { t } = useI18n();
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 last:border-b-0">
      <span className="min-w-0">
        <span className="block font-medium break-words">{name}</span>
        <span className="block text-sm break-words text-muted-foreground">{about}</span>
      </span>
      <span className="flex flex-wrap items-center gap-2">
        {children}
        <Btn variant="accent" disabled={disabled} aria-label={t('web.campaigns.openOf', { name })} onClick={onOpen}>
          {t('web.campaigns.open')}
        </Btn>
      </span>
    </li>
  );
}

/** The campaigns the account is the DM of, then those it plays in. */
function CampaignList({ campaigns, playing, onChanged }: Pick<Account, 'campaigns' | 'playing'> & { readonly onChanged: () => Promise<void> }) {
  const { t, locale } = useI18n();
  const { busy, problem, attempt } = useAttempt();
  const none = campaigns.length + playing.length === 0;
  return (
    <>
      {none && <p className="m-0 px-4 pt-4 text-muted-foreground">{t('web.campaigns.empty')}</p>}
      {problem && <Warning className="m-4">{t(`web.problem.${problem}`)}</Warning>}
      <ul className="m-0 list-none p-0">
        {campaigns.map((c) => (
          <CampaignRow key={`dm:${c.slug}`} name={c.name} about={t('web.campaigns.created', { date: new Date(c.created).toLocaleDateString(locale) })} onOpen={() => location.assign(dmPage(c.slug))} />
        ))}
        {playing.map((c) => (
          <CampaignRow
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
          </CampaignRow>
        ))}
      </ul>
      {playing.length === 0 && <p className="m-0 p-4 text-sm text-muted-foreground">{t('web.campaigns.playingHint')}</p>}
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
      className="flex flex-col gap-3 p-4"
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

export function CampaignsPage() {
  const { t } = useI18n();
  const { account, failed, load } = useAccount();
  useTitle(t('web.campaigns.title'));
  if (!account) return failed ? <Unreachable onRetry={() => void load()} /> : <Status>{t('common.loading')}</Status>;
  return (
    <PageShell email={account.email}>
      <PageHeader title={t('web.campaigns.title')} />
      {failed && <Warning>{t('web.problem.unreachable')}</Warning>}
      <PlanNotice plan={account.plan} />
      <Panel>
        <CampaignList campaigns={account.campaigns} playing={account.playing} onChanged={load} />
      </Panel>
      {mayMake(account.plan) && (
        <>
          <Panel>
            <PanelHeader title={t('web.campaigns.new')} />
            <NewCampaign />
          </Panel>
          <Panel>
            <PanelHeader title={t('web.import.title')} />
            <ImportCampaign />
          </Panel>
        </>
      )}
    </PageShell>
  );
}
