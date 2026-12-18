// A button that acts only after being held: letting go early
// cancels. A click made without pressing, as some assistive technologies do, asks a second time instead.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { useI18n } from '../i18n/index.ts';
import { cn } from './cn.ts';
import { Btn, type ButtonVariant } from './kit.tsx';

/** As long as the fill's transition. */
export const HOLD_MS = 1200;

const isHoldKey = (key: string): boolean => key === ' ' || key === 'Enter';

const outside = (e: PointerEvent<HTMLElement>): boolean => {
  const box = e.currentTarget.getBoundingClientRect();
  return e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom;
};

export function HoldButton({ label, icon, confirm, onConfirm, disabled, className, variant = 'ghost' }: {
  readonly label: string
  /** Shown in place of the label, which then only names the button. */
  readonly icon?: ReactNode
  /** What is asked after a click made without pressing. */
  readonly confirm: string
  readonly onConfirm: () => void
  readonly disabled?: boolean | undefined
  readonly className?: string | undefined
  readonly variant?: ButtonVariant
}) {
  const { t } = useI18n();
  const [holding, setHolding] = useState(false);
  const [asking, setAsking] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  const stop = (): void => {
    window.clearTimeout(timer.current);
    setHolding(false);
  };
  const start = (): void => {
    stop();
    setHolding(true);
    timer.current = window.setTimeout(() => {
      setHolding(false);
      onConfirm();
    }, HOLD_MS);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (disabled) stop();
  }, [disabled]);

  const keyDown = (e: KeyboardEvent<HTMLButtonElement>): void => {
    if (e.key === 'Escape' && holding) {
      e.preventDefault();
      e.stopPropagation();
      return stop();
    }
    if (!isHoldKey(e.key)) return;
    // No click follows: the hold is what confirms.
    e.preventDefault();
    if (!e.repeat) start();
  };
  const content = asking ? confirm : (icon ?? label);

  return (
    <Btn
      size="sm"
      variant={asking ? 'danger' : variant}
      className={cn('relative touch-pan-y overflow-hidden select-none', className)}
      disabled={disabled}
      aria-label={icon && !asking ? label : undefined}
      title={t('ui.hold', { label })}
      onPointerDown={(e) => {
        if (e.button !== 0 || e.ctrlKey || e.metaKey || e.altKey) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        start();
      }}
      onPointerMove={(e) => holding && outside(e) && stop()}
      onLostPointerCapture={stop}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={keyDown}
      onKeyUp={(e) => {
        if (!isHoldKey(e.key)) return;
        e.preventDefault();
        stop();
      }}
      onBlur={() => {
        stop();
        setAsking(false);
      }}
      onClick={(e) => {
        if (e.detail !== 0) return;
        setAsking(!asking);
        if (asking) onConfirm();
      }}
    >
      {content}
      <span aria-hidden="true" data-hold-fill data-holding={holding || undefined} className="hold-fill absolute inset-0 flex items-center justify-center gap-2 bg-error text-primary-foreground">
        {content}
      </span>
    </Btn>
  );
}
