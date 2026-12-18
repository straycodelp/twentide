// The parts every screen is made of. They take their colours, type and shapes from the theme in use.
import { AlertTriangle, ChevronLeft, ChevronRight, Clock, Minus, Plus, X } from 'lucide-react';
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ComponentProps, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from 'react';
import { useI18n } from '../i18n/index.ts';
import { drawingsOf, useAppearance } from '../theme/appearance.tsx';
import { cn } from './cn.ts';
import { SHAPES } from './shapes.ts';
import { useTabLine } from './useTabLine.ts';
import { useAnchored, type Align } from './useAnchored.ts';

export function Panel({ className, children }: { readonly className?: string, readonly children: ReactNode }) {
  return <section className={cn('rounded-lg border border-border bg-card text-foreground', className)}>{children}</section>;
}

export function PanelHeader({ title, action, className }: { readonly title: ReactNode, readonly action?: ReactNode, readonly className?: string }) {
  return (
    <div className={cn('flex min-h-12 flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2', className)}>
      <h3 className="font-serif text-lg leading-tight font-semibold">{title}</h3>
      {action}
    </div>
  );
}

export function PageHeader({ title, sub, action }: { readonly title: ReactNode, readonly sub?: ReactNode, readonly action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="m-0 font-serif text-3xl leading-tight font-semibold text-balance">{title}</h2>
        {sub && <p className="m-0 mt-1 leading-relaxed text-pretty text-muted-foreground">{sub}</p>}
      </div>
      {action}
    </div>
  );
}

export function SectionTitle({ children, action }: { readonly children: ReactNode, readonly action?: ReactNode }) {
  return (
    <div className="flex min-h-11 flex-wrap items-center justify-between gap-2">
      <h3 className="m-0 font-serif text-lg font-semibold">{children}</h3>
      {action}
    </div>
  );
}

export type Tone = 'neutral' | 'accent' | 'success' | 'pending' | 'error';

const TONES: Readonly<Record<Tone, string>> = {
  neutral: 'border-border bg-secondary text-foreground',
  accent: 'border-primary/40 bg-primary/15 text-foreground',
  success: 'border-success/40 bg-success/15 text-foreground',
  pending: 'border-pending/50 bg-pending/15 text-foreground',
  error: 'border-error/50 bg-error/15 text-foreground',
};

/** The look of a badge, for what has to be a badge and a button at once. */
export const badgeClass = (tone: Tone = 'neutral'): string => cn('inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-sm leading-6 font-medium', TONES[tone]);

export function Badge({ tone = 'neutral', children, className }: { readonly tone?: Tone, readonly children: ReactNode, readonly className?: string }) {
  return <span className={cn(badgeClass(tone), className)}>{children}</span>;
}

export function PendingBadge() {
  const { t } = useI18n();
  return (
    <Badge tone="pending">
      <Clock className="size-3.5 text-pending" aria-hidden />
      {t('ui.waiting')}
    </Badge>
  );
}

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success' | 'outline' | 'accent';

const VARIANTS: Readonly<Record<ButtonVariant, string>> = {
  primary: 'border-transparent bg-primary text-primary-foreground hover:bg-primary/90',
  secondary: 'border-transparent bg-secondary text-foreground hover:bg-secondary/70',
  ghost: 'border-transparent bg-transparent text-foreground hover:bg-secondary',
  danger: 'border-transparent bg-error text-primary-foreground hover:bg-error/90',
  success: 'border-transparent bg-success text-primary-foreground hover:bg-success/90',
  outline: 'border-border bg-transparent text-foreground hover:bg-secondary',
  // For an action repeated down a list, where solid buttons would shout.
  accent: 'border-primary bg-transparent text-foreground hover:bg-primary/15',
};

type ButtonProps = ComponentProps<'button'> & { readonly variant?: ButtonVariant, readonly size?: 'sm' | 'md' };

export function Btn({ variant = 'secondary', size = 'md', className, children, type = 'button', ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-2 rounded-md border font-medium transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50',
        size === 'md' ? 'min-h-11 px-4 text-base' : 'min-h-9 px-3 text-sm',
        VARIANTS[variant],
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export function IconBtn({ label, className, children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { readonly label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex size-11 min-h-0 shrink-0 items-center justify-center rounded-md p-0 border border-transparent bg-transparent text-foreground transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-40',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export interface TabItem<T extends string> {
  readonly id: T
  readonly label: string
  readonly count?: number | undefined
}

/** How much of the row in sight a chevron moves it by. */
const TAB_PAGE = 0.7;

export function Tabs<T extends string>({ tabs, value, onChange, className }: { readonly tabs: readonly TabItem<T>[], readonly value: T, readonly onChange: (id: T) => void, readonly className?: string }) {
  const [list, line, more] = useTabLine(value, tabs.map((x) => `${x.label}${x.count ?? ''}`).join());
  return (
    <div className="relative min-w-0">
    <div
      ref={list}
      role="tablist"
      data-more-start={more.start || undefined}
      data-more-end={more.end || undefined}
      onKeyDown={arrows(tabs.map((x) => x.id), value, onChange)}
      className={cn('tab-row relative flex overflow-x-auto overscroll-x-contain scroll-smooth [scrollbar-width:none]', className)}
    >
      {tabs.map((tab) => (
        <button
          key={tab.id}
          role="tab"
          type="button"
          aria-selected={value === tab.id}
          tabIndex={value === tab.id ? 0 : -1}
          onClick={() => onChange(tab.id)}
          className={cn(
            'flex min-h-11 shrink-0 grow items-center justify-center gap-2 rounded-none rounded-t-md border-0 border-b-2 border-solid border-border bg-transparent px-3 text-base font-medium whitespace-nowrap transition-colors',
            value === tab.id ? 'font-semibold text-foreground' : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
          )}
        >
          {/* The bold width is kept when not selected, so that choosing a tab moves no label. */}
          <span className="grid *:[grid-area:1/1]">
            <span>{tab.label}</span>
            <span aria-hidden="true" className="invisible font-semibold">
              {tab.label}
            </span>
          </span>
          {tab.count ? <span className="rounded-full bg-primary px-1.5 text-xs leading-5 text-primary-foreground">{tab.count}</span> : null}
        </button>
      ))}
      {line && <span aria-hidden="true" className="pointer-events-none absolute top-0 left-0 h-0.5 bg-mark transition-[translate,width] duration-250 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none" style={line} />}
    </div>
      {more.start && <TabScroll side="start" list={list} />}
      {more.end && <TabScroll side="end" list={list} />}
    </div>
  );
}

/** For a mouse, which has no swipe: the arrow keys already move between tabs, so it is left out of their reach. */
function TabScroll({ side, list }: { readonly side: 'start' | 'end', readonly list: RefObject<HTMLDivElement | null> }) {
  const Arrow = side === 'start' ? ChevronLeft : ChevronRight;
  const scroll = () => list.current?.scrollBy({ left: (side === 'start' ? -1 : 1) * list.current.clientWidth * TAB_PAGE });
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-hidden="true"
      data-scroll={side}
      onClick={scroll}
      className={cn(
        'absolute inset-y-0 flex min-h-0 w-8 items-center justify-center border-0 bg-transparent p-0 text-foreground pointer-coarse:hidden',
        side === 'start' ? 'left-0' : 'right-0',
      )}
    >
      <Arrow className="size-5" />
    </button>
  );
}

/** Things that run out: spell slots, uses. A filled shape is left, an empty one is spent; those left come first. */
export function Pips({ max, used, onToggle, label, size = 'md' }: { readonly max: number, readonly used: number, readonly onToggle?: (index: number) => void, readonly label: string, readonly size?: 'sm' | 'md' }) {
  const { t } = useI18n();
  const shape = SHAPES[drawingsOf(useAppearance().appearance).slot];
  return (
    <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t('ui.pips', { label, left: max - used, max })}>
      {Array.from({ length: max }, (_, i) => {
        const spent = i >= max - used;
        return (
          <button
            key={i}
            type="button"
            disabled={!onToggle}
            onClick={() => onToggle?.(i)}
            aria-label={t(spent ? 'ui.pipUsed' : 'ui.pipFree', { label, n: i + 1 })}
            className={cn('flex items-center justify-center border-0 bg-transparent p-0 disabled:pointer-events-none', size === 'md' ? 'size-11' : 'size-7')}
          >
            <svg viewBox="0 0 24 24" className={cn('transition-colors', size === 'md' ? 'size-5' : 'size-4', spent ? 'fill-hole stroke-muted-foreground' : 'fill-peg stroke-peg')} aria-hidden="true">
              <path d={shape} strokeWidth="2" />
            </svg>
          </button>
        );
      })}
    </div>
  );
}

export function Stepper({ value, min = 0, max = 99, onChange, label }: { readonly value: number, readonly min?: number, readonly max?: number, readonly onChange: (n: number) => void, readonly label: string }) {
  const { t } = useI18n();
  return (
    <div className="inline-flex items-center rounded-md border border-border" role="group" aria-label={label}>
      <IconBtn label={t('ui.decrease', { label })} disabled={value <= min} onClick={() => onChange(value - 1)}>
        <Minus className="size-4" />
      </IconBtn>
      <span className="min-w-8 text-center font-serif text-xl font-semibold tabular-nums" aria-live="polite">
        {value}
      </span>
      <IconBtn label={t('ui.increase', { label })} disabled={value >= max} onClick={() => onChange(value + 1)}>
        <Plus className="size-4" />
      </IconBtn>
    </div>
  );
}

export function Switch({ checked, onChange, label, description }: { readonly checked: boolean, readonly onChange: (v: boolean) => void, readonly label: string, readonly description?: string }) {
  return (
    <label className="m-0 flex min-h-11 cursor-pointer flex-row items-center justify-between gap-4 py-1 text-base">
      <span className="flex flex-col">
        <span>{label}</span>
        {description && <span className="text-sm leading-relaxed text-muted-foreground">{description}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn('relative h-7 min-h-0 w-12 shrink-0 rounded-full border-0 p-0 transition-colors', checked ? 'bg-primary' : 'bg-transparent ring-1 ring-muted-foreground')}
      >
        <span className={cn('absolute top-1 size-5 rounded-full transition-all', checked ? 'left-6 bg-primary-foreground' : 'left-1 bg-muted-foreground')} />
        <span className="sr-only">{label}</span>
      </button>
    </label>
  );
}

export function Warning({ children, className }: { readonly children: ReactNode, readonly className?: string }) {
  return (
    <div role="note" className={cn('flex items-start gap-2 rounded-md border border-pending/40 bg-pending/10 px-3 py-2 text-sm leading-relaxed', className)}>
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-pending" aria-hidden />
      <span>{children}</span>
    </div>
  );
}

export function EmptyState({ icon, title, text, action }: { readonly icon: ReactNode, readonly title: string, readonly text: string, readonly action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border px-6 py-10 text-center">
      <span className="text-muted-foreground">{icon}</span>
      <p className="m-0 font-serif text-lg font-semibold">{title}</p>
      <p className="m-0 max-w-sm text-sm leading-relaxed text-pretty text-muted-foreground">{text}</p>
      {action}
    </div>
  );
}

const PEGS = 20;
const FILL = { error: 'bg-error', pending: 'bg-pending', success: 'bg-success' } as const;

/**
 * Hit points, drawn as the theme says: a bar or a row of pegs. Green, then amber, then red as they fall;
 * temporary points show as a lighter end.
 */
export function Bar({ value, max, temp = 0, className }: { readonly value: number, readonly max: number, readonly temp?: number, readonly className?: string }) {
  const drawing = drawingsOf(useAppearance().appearance).hitPoints;
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  const tone = FILL[pct < 35 ? 'error' : pct < 65 ? 'pending' : 'success'];
  const extra = temp > 0 ? Math.min(30, (temp / Math.max(1, max)) * 100) : 0;
  if (drawing === 'pegs') {
    // A peg stays lit while any of its share is left.
    const full = Math.ceil((pct / 100) * PEGS);
    const extras = Math.ceil((extra / 100) * PEGS);
    return (
      <div className={cn('flex h-2.5 w-full gap-0.5', className)} aria-hidden="true">
        {Array.from({ length: PEGS }, (_, i) => (
          <span key={i} className={cn('h-full flex-1 rounded-full', i >= PEGS - extras ? 'bg-extra' : i < full ? tone : 'bg-hole')} />
        ))}
      </div>
    );
  }
  const scale = drawing === 'scale';
  return (
    <div className={cn('relative h-2.5 w-full overflow-hidden bg-sunken ring-1 ring-border', !scale && 'rounded-full', className)} aria-hidden="true">
      <div className={cn('h-full transition-all', !scale && 'rounded-full', tone)} style={{ width: `${pct}%` }} />
      {extra > 0 && <div className="absolute inset-y-0 right-0 bg-extra" style={{ width: `${extra}%` }} />}
      {scale && <div className="absolute inset-0 bg-[repeating-linear-gradient(90deg,transparent_0_calc(10%-1px),var(--card)_calc(10%-1px)_10%)]" />}
    </div>
  );
}

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [href]';

/** A panel anchored to its trigger; it closes on a click outside and on Escape, which gives the focus back. */
export function Popover({ trigger, children, align = 'start', label }: {
  readonly trigger: (props: { readonly open: boolean, readonly toggle: () => void }) => ReactNode
  readonly children: (close: () => void) => ReactNode
  readonly align?: Align
  readonly label: string
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useAnchored(ref, panel, open, align);
  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus({ preventScroll: true });
    const onDown = (e: MouseEvent): void => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      setOpen(false);
      ref.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      {trigger({ open, toggle: () => setOpen((o) => !o) })}
      {open && (
        <div ref={panel} role="dialog" aria-label={label} className="fixed z-30 w-72 max-w-[calc(100vw-1rem)] animate-in overflow-y-auto rounded-lg border border-border bg-popover p-4 text-left text-base font-normal whitespace-normal text-foreground shadow-2xl shadow-black/40 fade-in zoom-in-95">
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

/**
 * A dialog over the page: in the middle of a wide screen, from the bottom of a phone. The browser keeps the focus in
 * it and gives it back. Once something was typed, a click outside no longer closes it.
 */
export function Overlay({ open, onClose, title, children }: { readonly open: boolean, readonly onClose: () => void, readonly title: string, readonly children: ReactNode }) {
  return open ? (
    <Dialog onClose={onClose} title={title}>
      {children}
    </Dialog>
  ) : null;
}

function Dialog({ onClose, title, children }: { readonly onClose: () => void, readonly title: string, readonly children: ReactNode }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);
  const typed = useRef(false);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || dialog.open) return undefined;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const leave = (): void => setLeaving(true);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        leave();
      }}
      onInput={() => {
        typed.current = true;
      }}
      onMouseDown={(e) => e.target === e.currentTarget && !typed.current && leave()}
      onAnimationEnd={(e) => leaving && e.target === e.currentTarget && onClose()}
      className={cn(
        'm-auto max-h-[calc(100dvh-2rem)] w-[min(32rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-xl border border-border bg-popover p-0 text-foreground shadow-2xl open:flex backdrop:bg-background/70 backdrop:backdrop-blur-sm max-sm:mb-0 max-sm:w-full max-sm:max-w-full max-sm:rounded-b-none',
        leaving ? 'animate-out fade-out zoom-out-95' : 'animate-in fade-in zoom-in-95 max-sm:slide-in-from-bottom',
      )}
    >
      <div className="flex items-center justify-between gap-2 border-b border-border py-2 pr-2 pl-4">
        <h2 className="m-0 font-serif text-xl font-semibold">{title}</h2>
        <IconBtn label={t('ui.close')} onClick={leave}>
          <X className="size-5" />
        </IconBtn>
      </div>
      <div className="min-h-0 overflow-y-auto p-4">{children}</div>
    </dialog>
  );
}

export interface Option<T extends string> {
  readonly id: T
  readonly label: string
  /** The role colour of the option while it is the chosen one. */
  readonly tone?: Tone | undefined
}

/** Left and right move to the next choice and take it, as in any tab list or radio group. */
function arrows<T extends string>(ids: readonly T[], value: T, onChange: (id: T) => void) {
  return (e: ReactKeyboardEvent<HTMLElement>): void => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (step === 0) return;
    e.preventDefault();
    const next = (ids.indexOf(value) + step + ids.length) % ids.length;
    onChange(ids[next] as T);
    e.currentTarget.querySelectorAll<HTMLElement>('button')[next]?.focus();
  };
}

/** A few exclusive values side by side, all in sight; `label` names the group. */
export function Segmented<T extends string>({ options, value, onChange, label, className }: {
  readonly options: readonly Option<T>[]
  readonly value: T
  readonly onChange: (id: T) => void
  readonly label: string
  readonly className?: string
}) {
  return (
    <div role="radiogroup" aria-label={label} onKeyDown={arrows(options.map((o) => o.id), value, onChange)} className={cn('inline-flex max-w-full flex-wrap gap-0.5 rounded-md border border-border p-0.5', className)}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={o.id === value}
          tabIndex={o.id === value ? 0 : -1}
          onClick={() => onChange(o.id)}
          className={cn(
            'min-h-10 rounded-sm border px-3 text-sm font-medium whitespace-nowrap',
            o.id === value ? TONES[o.tone ?? 'accent'] : 'border-transparent bg-transparent text-muted-foreground hover:bg-secondary hover:text-foreground',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
