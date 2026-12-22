// The screens before a table is open: one thing to do, in the middle.
import { Children, type ReactNode } from 'react';
import { cn } from './cn.ts';
import { Logo } from './Logo.tsx';

const GATE = 'm-auto flex w-full max-w-md animate-in flex-col gap-4 rounded-xl border border-border bg-card p-6 text-center shadow-2xl shadow-black/20 fade-in slide-in-from-bottom-2';

interface Props {
  readonly title?: string
  readonly children: ReactNode
  /** Given, the card is a form and its submit button calls it. */
  readonly onSubmit?: () => void
}

export function Gate({ title, children, onSubmit }: Props) {
  const content = (
    <>
      <Logo className="mx-auto w-36" />
      {title && <h2 className="m-0 font-serif text-2xl font-semibold text-balance">{title}</h2>}
      {Children.toArray(children)}
    </>
  );
  return (
    <main className="flex min-h-screen p-4">
      {onSubmit ? (
        <form
          className={cn(GATE, '[&_label]:m-0 [&_label]:text-left [&_p]:m-0')}
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
        >
          {content}
        </form>
      ) : (
        <div className={cn(GATE, '[&_p]:m-0')}>{content}</div>
      )}
    </main>
  );
}

/** A line that says what is being waited for. */
export function Status({ children }: { readonly children: ReactNode }) {
  return <p className="m-0 px-4 py-12 text-center text-muted-foreground">{children}</p>;
}
