// What just happened, said over the page without moving it; a refusal stays until it is closed.
import { X } from 'lucide-react';
import { useEffect } from 'react';
import { useI18n } from '../i18n/index.ts';
import { cn } from './cn.ts';
import { Btn, IconBtn } from './kit.tsx';

export interface Toast {
  readonly id: string
  readonly text: string
  readonly detail?: string | undefined
  readonly tone?: 'neutral' | 'error' | 'pending'
  /** Takes back what the toast reports. */
  readonly undo?: (() => void) | undefined
}

const SHOWN_MS = 6000;
const EDGE = { neutral: 'border-border', error: 'border-error', pending: 'border-pending' } as const;

function Item({ toast, onDismiss }: { readonly toast: Toast, readonly onDismiss: (id: string) => void }) {
  const { t } = useI18n();
  const { id, tone = 'neutral', undo } = toast;
  useEffect(() => {
    if (tone === 'error') return undefined;
    const timer = setTimeout(() => onDismiss(id), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [id, tone, onDismiss]);
  return (
    <li className={cn('pointer-events-auto flex animate-in items-center gap-3 rounded-lg border bg-popover py-1 pr-1 pl-4 text-foreground shadow-2xl shadow-black/40 fade-in slide-in-from-bottom-2', EDGE[tone])}>
      <span className="min-w-0 flex-1 py-2">
        <span className="block font-medium">{toast.text}</span>
        {toast.detail && <span className="block text-sm text-muted-foreground">{toast.detail}</span>}
      </span>
      {undo && (
        <Btn
          size="sm"
          variant="outline"
          onClick={() => {
            undo();
            onDismiss(id);
          }}
        >
          {t('history.undo')}
        </Btn>
      )}
      <IconBtn label={t('ui.dismiss')} onClick={() => onDismiss(id)}>
        <X className="size-4" />
      </IconBtn>
    </li>
  );
}

/** `onDismiss` must keep its identity, or the time of a toast starts again at every render. */
export function Toasts({ toasts, onDismiss }: { readonly toasts: readonly Toast[], readonly onDismiss: (id: string) => void }) {
  return (
    <ul aria-live="polite" className="pointer-events-none fixed right-4 bottom-4 max-[52rem]:bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-50 m-0 flex w-[min(24rem,calc(100vw-2rem))] list-none flex-col gap-2 p-0">
      {toasts.map((toast) => (
        <Item key={toast.id} toast={toast} onDismiss={onDismiss} />
      ))}
    </ul>
  );
}
