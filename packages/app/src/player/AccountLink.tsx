// The player's account, from inside a campaign of a server.
import { useEffect, useState } from 'react';
import { useI18n } from '../i18n/index.ts';
import { campaignOf } from '../route.ts';
import { AllCampaigns, SignedIn } from '../service/AccountRows.tsx';
import { getAccount, relinkCampaign, type Account } from '../service/api.ts';
import { useAttempt } from '../service/useAttempt.ts';
import { Btn, Panel, Warning } from '../ui/kit.tsx';

/** To the player's campaigns, and to signing in for who has not: this device is then known as theirs. */
export function AccountLink() {
  const { t } = useI18n();
  const slug = campaignOf(location.href);
  const [account, setAccount] = useState<Account | null>(null);
  const unlinked = slug !== undefined && account !== null && account.unlinked.includes(slug);
  const { busy, problem, attempt } = useAttempt();
  useEffect(() => {
    let current = true;
    getAccount().then(
      (found) => {
        if (current) setAccount(found);
      },
      // Without it only who is signed in is missing.
      (error: unknown) => console.warn(error),
    );
    return () => {
      current = false;
    };
  }, []);
  // The table says whose device this is each time it connects, and that is what links the account.
  const relink = (campaign: string): Promise<void> => attempt(async () => relinkCampaign(campaign).then(() => location.reload()));
  return (
    <Panel className="flex flex-col gap-1 p-2">
      <AllCampaigns />
      {account && <SignedIn email={account.email} />}
      <div className="flex flex-col gap-2 px-[0.8rem] py-1">
        <p className="m-0 text-sm text-muted-foreground">{t(unlinked ? 'web.account.unlinked' : 'web.account.playerHint')}</p>
        {problem && <Warning>{t(`web.problem.${problem}`)}</Warning>}
        {unlinked && slug !== undefined && (
          <Btn variant="outline" className="self-start" disabled={busy} onClick={() => void relink(slug)}>
            {t('web.account.relink')}
          </Btn>
        )}
      </div>
    </Panel>
  );
}
