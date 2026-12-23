// What the pages of the account have in common: at the top, who is signed in and the way out.
import type { ReactNode } from 'react';
import { useI18n } from '../i18n/index.ts';
import { ACCOUNT_PAGE, CAMPAIGNS_PAGE } from '../route.ts';
import { LanguagePicker } from '../shared/LanguagePicker.tsx';
import { Logo } from '../ui/Logo.tsx';
import { SignOut } from './SignOut.tsx';

export function PageShell({ email, children }: { readonly email: string, readonly children: ReactNode }) {
  const { t } = useI18n();
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <a href={CAMPAIGNS_PAGE} aria-label={t('web.campaigns.title')}>
          <Logo className="w-36" />
        </a>
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-3">
          <LanguagePicker />
          <a href={ACCOUNT_PAGE} className="inline-flex min-h-11 min-w-0 items-center break-all underline" title={t('web.account.title')}>
            {email}
          </a>
          <SignOut />
        </div>
      </header>
      {children}
    </main>
  );
}
