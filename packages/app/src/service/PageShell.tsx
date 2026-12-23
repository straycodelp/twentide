// What the pages of the account have in common: a bar with the way home, who is signed in and the way out.
import type { ReactNode } from 'react';
import { CAMPAIGNS_PAGE } from '../route.ts';
import { Logo } from '../ui/Logo.tsx';
import { SignedIn } from './AccountRows.tsx';

/** The bar and the page keep the same edges. */
const WIDTH = 'mx-auto w-full max-w-4xl px-4';

export function PageShell({ email, children }: { readonly email: string, readonly children: ReactNode }) {
  return (
    <>
      <header className="border-b border-border bg-card">
        <div className={`${WIDTH} flex items-center justify-between gap-3 py-2`}>
          <a href={CAMPAIGNS_PAGE} className="flex min-h-11 shrink-0 items-center">
            <Logo line className="h-8 w-auto" />
          </a>
          <SignedIn email={email} inBar />
        </div>
      </header>
      <main className={`${WIDTH} flex flex-col gap-6 py-8`}>{children}</main>
    </>
  );
}
