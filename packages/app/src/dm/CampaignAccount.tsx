// In a campaign on a server: the way back to the others, who is signed in and the way out.
import { ChevronLeft } from 'lucide-react';
import { useI18n } from '../i18n/index.ts';
import { ACCOUNT_PAGE, CAMPAIGNS_PAGE } from '../route.ts';
import { SignOut } from '../service/SignOut.tsx';

export function AllCampaigns() {
  const { t } = useI18n();
  return (
    <a href={CAMPAIGNS_PAGE} className="inline-flex min-h-11 items-center gap-1 self-start px-2 text-sm text-muted-foreground hover:text-foreground">
      <ChevronLeft aria-hidden="true" size={16} />
      {t('web.campaigns.all')}
    </a>
  );
}

export function SignedInAs({ email }: { readonly email: string }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col items-start gap-2 px-2">
      <a href={ACCOUNT_PAGE} className="max-w-full text-sm break-all underline" title={t('web.account.title')}>
        {email}
      </a>
      <SignOut size="sm" />
    </div>
  );
}
