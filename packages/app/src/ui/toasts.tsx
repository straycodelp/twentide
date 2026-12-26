// What just happened, said over the page without moving it; what went wrong stays until it is closed.
import { Undo2, X } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import { useI18n } from '../i18n/index.ts';
import { cn } from './cn.ts';
import { Btn, IconBtn } from './kit.tsx';

export interface Toast {
  readonly id: string
  readonly text: string
  readonly detail?: string | undefined
  readonly tone?: 'neutral' | 'error' | 'pending'
  /** Until it is closed: so an error does, unless said otherwise. */
  readonly stays?: boolean
  /** Takes back what the toast reports. */
  readonly undo?: (() => void) | undefined
  /** Does what the toast asks for; the toast stays until it is done or closed. */
  readonly action?: { readonly label: string, readonly run: () => void } | undefined
  /** The other answer to the same question. */
  readonly refuse?: { readonly label: string, readonly run: () => void } | undefined
}

const EDGE = { neutral: 'border-border', error: 'border-error', pending: 'border-pending' } as const;

function Item({ toast, onDismiss }: { readonly toast: Toast, readonly onDismiss: (id: string) => void }) {
  const { t } = useI18n();
  const { id, tone = 'neutral', undo, action, refuse, stays = tone === 'error' } = toast;
  return (
    <li className={cn('toast pointer-events-auto relative flex animate-in overflow-hidden items-center gap-3 rounded-lg border bg-popover py-1 pr-1 pl-4 text-foreground shadow-2xl shadow-black/40 fade-in slide-in-from-bottom-2', EDGE[tone])}>
      <span className="min-w-0 flex-1 py-2">
        <span className="block font-medium">{toast.text}</span>
        {toast.detail && <span className="block text-sm text-muted-foreground">{toast.detail}</span>}
      </span>
      {(action || refuse) && (
        <span className="flex flex-col gap-1">
          {action && (
            <Btn size="sm" variant="outline" onClick={action.run}>
              {action.label}
            </Btn>
          )}
          {refuse && (
            <Btn size="sm" variant="outline" onClick={refuse.run}>
              {refuse.label}
            </Btn>
          )}
        </span>
      )}
      {undo && (
        <Btn
          size="sm"
          variant="outline"
          onClick={() => {
            undo();
            onDismiss(id);
          }}
        >
          <Undo2 className="size-4" aria-hidden /> {t('history.undo')}
        </Btn>
      )}
      <IconBtn label={t('ui.dismiss')} onClick={() => onDismiss(id)}>
        <X className="size-4" />
      </IconBtn>
      {/* The bar is the toast's clock: it goes when the bar has run out. */}
      {!stays && <span aria-hidden="true" data-countdown className="toast-countdown absolute inset-x-0 bottom-0 h-1 origin-left bg-mark" onAnimationEnd={() => onDismiss(id)} />}
    </li>
  );
}

/** The page keeps this much room at its foot, so the last thing on it can be scrolled out from under the notices. */
const ROOM = '--toast-room';

export function Toasts({ toasts, onDismiss }: { readonly toasts: readonly Toast[], readonly onDismiss: (id: string) => void }) {
  const list = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    document.documentElement.style.setProperty(ROOM, `${list.current?.offsetHeight ?? 0}px`);
  }, [toasts]);
  useLayoutEffect(
    () => () => {
      document.documentElement.style.removeProperty(ROOM);
    },
    [],
  );
  return (
    <ul ref={list} aria-live="polite" className="pointer-events-none fixed right-4 bottom-4 max-[52rem]:bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-50 m-0 flex w-[min(24rem,calc(100vw-2rem))] list-none flex-col gap-2 p-0">
      {toasts.map((toast) => (
        <Item key={toast.id} toast={toast} onDismiss={onDismiss} />
      ))}
    </ul>
  );
}
