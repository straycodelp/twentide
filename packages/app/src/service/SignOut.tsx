// Signing out, from any page of the account or of a campaign.
import { useI18n } from '../i18n/index.ts';
import { SIGN_IN_PAGE } from '../route.ts';
import { Btn, Warning } from '../ui/kit.tsx';
import { signOut } from './api.ts';
import { useAttempt } from './useAttempt.ts';

export function SignOut({ size = 'md' }: { readonly size?: 'md' | 'sm' }) {
  const { t } = useI18n();
  const { busy, problem, attempt } = useAttempt();
  return (
    <>
      <Btn variant="outline" size={size} disabled={busy} onClick={() => void attempt(async () => signOut().then(() => location.replace(SIGN_IN_PAGE)))}>
        {t('web.account.signOut')}
      </Btn>
      {problem && <Warning>{t(`web.problem.${problem}`)}</Warning>}
    </>
  );
}
