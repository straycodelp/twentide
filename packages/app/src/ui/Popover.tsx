// A panel opened from a button: beside it on a wide screen, a dialog from the bottom of a phone. A menu stays beside
// its button everywhere.
import { X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../i18n/index.ts';
import { cn } from './cn.ts';
import { IconBtn, Overlay } from './kit.tsx';
import { useAnchored, type Align } from './useAnchored.ts';
import { useSmallScreen } from './useSmallScreen.ts';

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [href]';
const WRITTEN = 'input:not([type=radio]):not([type=checkbox]), textarea';

interface Props {
  readonly trigger: (props: { readonly open: boolean, readonly toggle: () => void }) => ReactNode
  readonly children: (close: () => void) => ReactNode
  readonly align?: Align
  /** The heading of a panel; without it this is a menu, closed by any click outside. */
  readonly title?: string
  /** Names a menu. */
  readonly label?: string
  /** The wrapper of the trigger: a `span` where a `div` may not go. */
  readonly as?: 'div' | 'span'
  readonly className?: string | undefined
}

export function Popover({ trigger, children, align = 'start', title, label, as: Wrapper = 'div', className }: Props) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement & HTMLSpanElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const small = useSmallScreen();
  const asDialog = title !== undefined && small;
  const beside = open && !asDialog;
  const close = (): void => setOpen(false);
  useAnchored(ref, panel, beside, align);
  useEffect(() => {
    if (!beside) return undefined;
    // The close button is last in the panel, so the first field or choice takes the focus.
    panel.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus({ preventScroll: true });
    const onDown = (e: PointerEvent): void => {
      if (ref.current?.contains(e.target as Node)) return;
      const written = title !== undefined && [...(panel.current?.querySelectorAll<HTMLInputElement>(WRITTEN) ?? [])].some((field) => field.value !== '');
      if (!written) setOpen(false);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      setOpen(false);
      ref.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [beside, title]);
  return (
    <Wrapper ref={ref} className={cn('relative', className)}>
      {trigger({ open, toggle: () => setOpen((o) => !o) })}
      {asDialog ? (
        <Overlay open={open} onClose={close} title={title}>
          {children(close)}
        </Overlay>
      ) : open && (
        <div ref={panel} role="dialog" aria-label={title ?? label} className="fixed z-30 w-72 max-w-[calc(100vw-1rem)] animate-in overflow-y-auto rounded-lg border border-border bg-popover p-4 text-left text-base font-normal whitespace-normal text-foreground shadow-2xl shadow-black/40 fade-in zoom-in-95">
          {title !== undefined && <h4 className="m-0 mb-3 pr-9 font-serif text-lg leading-snug font-semibold">{title}</h4>}
          {children(close)}
          {title !== undefined && (
            <IconBtn label={t('ui.close')} onClick={close} className="absolute top-1.5 right-1.5">
              <X className="size-5" />
            </IconBtn>
          )}
        </div>
      )}
    </Wrapper>
  );
}
