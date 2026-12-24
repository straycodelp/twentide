// The DM's screens of a campaign on a server: the same as the PC program's, over a WebSocket.
import { useEffect, useMemo, useState } from 'react';
import { DmApp } from '../dm/DmApp.tsx';
import { RemoteBridge, type RemoteStatus, type Standing } from '../dm/remote-bridge.ts';
import { useI18n } from '../i18n/index.ts';
import { tableUrl } from '../player/page.ts';
import { CAMPAIGNS_PAGE, SIGN_IN_PAGE } from '../route.ts';
import { Gate, Status } from '../ui/gate.tsx';
import { Btn } from '../ui/kit.tsx';
import { getAccount, setAdmitKnown } from './api.ts';
import { campaignFiles } from './files.ts';
import { Unreachable } from './Unreachable.tsx';
import { useAccount } from './useAccount.ts';

const connect = (): WebSocket => new WebSocket(new URL('dm', tableUrl(location.href)));

async function standingAt(slug: string): Promise<Standing> {
  const account = await getAccount();
  if (!account) return 'signedOut';
  const campaign = account.campaigns.find((c) => c.slug === slug);
  if (!campaign) return 'notYours';
  return campaign.crowdedOut ? 'crowdedOut' : 'dm';
}

function useBridge(slug: string, open: boolean): { readonly bridge: RemoteBridge | null, readonly status: RemoteStatus } {
  const [bridge, setBridge] = useState<RemoteBridge | null>(null);
  const [status, setStatus] = useState<RemoteStatus>('connecting');
  useEffect(() => {
    if (!open) return undefined;
    const made = new RemoteBridge({ connect, standing: () => standingAt(slug), files: campaignFiles(location.href) });
    const stop = made.onStatus(setStatus);
    setBridge(made);
    setStatus(made.status);
    return () => {
      stop();
      made.stop();
    };
  }, [slug, open]);
  return { bridge, status };
}

export function RemoteDm({ slug }: { readonly slug: string }) {
  const { t } = useI18n();
  const { account, failed, load } = useAccount();
  // A refused connection does not say why: who is not the DM is told before trying.
  const campaign = account?.campaigns.find((c) => c.slug === slug);
  const { bridge, status } = useBridge(slug, campaign !== undefined);
  const mine = campaign !== undefined && status !== 'notYours';
  const admitsKnown = campaign?.admitsKnown ?? false;
  const email = account?.email ?? '';
  const server = useMemo(
    () => bridge && { email, newInvitation: bridge.newInvitation, admitsKnown, admitKnown: (admit: boolean) => setAdmitKnown(slug, admit).then(load) },
    [bridge, email, admitsKnown, slug, load],
  );

  if (!account) return failed ? <Unreachable onRetry={() => void load()} /> : <Status>{t('common.loading')}</Status>;
  if (!mine || status === 'signedOut') {
    return (
      <Gate>
        <p>{t(mine ? 'web.problem.signedOut' : 'web.dm.notYours')}</p>
        <Btn variant="primary" onClick={() => location.assign(mine ? SIGN_IN_PAGE : CAMPAIGNS_PAGE)}>
          {t(mine ? 'web.signIn.title' : 'web.campaigns.all')}
        </Btn>
      </Gate>
    );
  }
  if (!bridge || !server) return <Status>{t('web.dm.connecting')}</Status>;
  return (
    <>
      {(status === 'offline' || status === 'crowdedOut') && (
        <p className="connection sticky top-0 z-30 m-0 border-b border-pending/50 bg-popover px-4 py-2 text-center text-sm shadow-md shadow-black/20" role="status">
          {t(status === 'offline' ? 'web.dm.offline' : 'web.dm.crowdedOut')}
        </p>
      )}
      <DmApp bridge={bridge} server={server} />
    </>
  );
}
