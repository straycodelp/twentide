// The account wherever it is met: the way to all the campaigns, who is signed in, the way out. They look like the
// entries of the side menu.
import { ChevronLeft, LogOut, UserRound } from 'lucide-react';
import { useI18n } from '../i18n/index.ts';
import { ACCOUNT_PAGE, CAMPAIGNS_PAGE, SIGN_IN_PAGE } from '../route.ts';
import { cn } from '../ui/cn.ts';
import { Warning } from '../ui/kit.tsx';
import { signOut } from './api.ts';
import { useAttempt } from './useAttempt.ts';

const ROW = 'flex min-h-11 min-w-0 items-center gap-[0.7rem] rounded-md border-0 bg-transparent px-[0.8rem] py-1 text-left text-base font-medium text-muted-foreground no-underline transition-colors hover:bg-secondary hover:text-foreground';

export function AllCampaigns({ className }: { readonly className?: string }) {
  const { t } = useI18n();
  return (
    <a href={CAMPAIGNS_PAGE} className={cn(ROW, className)}>
      <ChevronLeft aria-hidden="true" size={18} className="shrink-0" />
      {t('web.campaigns.all')}
    </a>
  );
}

/** `inBar`: side by side in the bar of a page, where a phone has no room for the address. */
export function SignedIn({ email, inBar = false }: { readonly email: string, readonly inBar?: boolean }) {
  const { t } = useI18n();
  const { busy, problem, attempt } = useAttempt();
  return (
    <div className={cn('flex min-w-0', inBar ? 'mr-[-0.8rem] items-center' : 'flex-col')}>
      <a href={ACCOUNT_PAGE} title={email} className={ROW}>
        <UserRound aria-hidden="true" size={18} className="shrink-0" />
        <span className={cn('truncate', inBar && 'max-sm:sr-only')}>{email}</span>
      </a>
      <button type="button" className={cn(ROW, 'shrink-0')} disabled={busy} onClick={() => void attempt(async () => signOut().then(() => location.replace(SIGN_IN_PAGE)))}>
        <LogOut aria-hidden="true" size={18} className="shrink-0" />
        {t('web.account.signOut')}
      </button>
      {problem && <Warning>{t(`web.problem.${problem}`)}</Warning>}
    </div>
  );
}
