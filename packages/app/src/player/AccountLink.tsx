// The player's account, from inside a campaign of a server.
import { useEffect, useState } from 'react';
import { useI18n } from '../i18n/index.ts';
import { CAMPAIGNS_PAGE, campaignOf } from '../route.ts';
import { getAccount, relinkCampaign } from '../service/api.ts';
import { useAttempt } from '../service/useAttempt.ts';
import { Btn, Panel, Warning } from '../ui/kit.tsx';

/** To the player's campaigns, and to signing in for who has not: this device is then known as theirs. */
export function AccountLink() {
  const { t } = useI18n();
  const slug = campaignOf(location.href);
  const [unlinked, setUnlinked] = useState(false);
  const { busy, problem, attempt } = useAttempt();
  useEffect(() => {
    let current = true;
    getAccount().then(
      (account) => {
        if (current) setUnlinked(slug !== undefined && account !== null && account.unlinked.includes(slug));
      },
      // Without it only the button is missing.
      (error: unknown) => console.warn(error),
    );
    return () => {
      current = false;
    };
  }, [slug]);
  // The table says whose device this is each time it connects, and that is what links the account.
  const relink = (campaign: string): Promise<void> => attempt(async () => relinkCampaign(campaign).then(() => location.reload()));
  return (
    <Panel className="flex flex-col gap-2 p-5">
      <a href={CAMPAIGNS_PAGE} className="self-start underline">
        {t('web.campaigns.title')}
      </a>
      <p className="m-0 text-sm text-muted-foreground">{t(unlinked ? 'web.account.unlinked' : 'web.account.playerHint')}</p>
      {problem && <Warning>{t(`web.problem.${problem}`)}</Warning>}
      {unlinked && slug !== undefined && (
        <Btn variant="outline" className="self-start" disabled={busy} onClick={() => void relink(slug)}>
          {t('web.account.relink')}
        </Btn>
      )}
    </Panel>
  );
}
