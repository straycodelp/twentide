// A titled section that opens and closes, with a spring where the browser animates the height of details.
import { ChevronDown } from 'lucide-react';
import { useState, type ReactNode } from 'react';

export function Fold({ title, aside, startOpen = false, children }: {
  readonly title: string
  /** Beside the title, seen also when closed. */
  readonly aside?: ReactNode
  readonly startOpen?: boolean
  readonly children: ReactNode
}) {
  const [open, setOpen] = useState(startOpen);
  return (
    <details className="fold mt-3 rounded-md border border-border" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-3">
        <h5 className="m-0 font-serif text-lg font-semibold">{title}</h5>
        {aside}
        <ChevronDown className="fold-arrow ml-auto size-5 text-muted-foreground" aria-hidden />
      </summary>
      <div className="px-3 pb-3">{children}</div>
    </details>
  );
}
