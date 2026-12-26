import { ChevronRight } from 'lucide-react';
import { cn } from './cn.ts';

/** Beside a number that opens on what it is made of: one sign on every screen. */
export function Opens({ className = 'text-mark' }: { readonly className?: string }) {
  return <ChevronRight className={cn('opens size-[0.7em] shrink-0 stroke-3', className)} aria-hidden />;
}
