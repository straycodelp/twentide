// Who an effect is put on and how long it goes on, as casting a spell and using a feature ask it.
import { useI18n, type MessageKey } from '../i18n/index.ts';
import type { Party } from './EffectsPanel.tsx';

const LASTS = ['shortRest', 'longRest', 'removed'] as const;
export type Lasts = (typeof LASTS)[number];
export const MAX_ROUNDS = 14_400;
export const FIELD = 'h-11 min-w-0 rounded-md border border-border bg-background px-3 text-foreground';

/** A whole number from `min` to `max`, or null; an empty text is `empty`. */
export function whole(text: string, min: number, max: number, empty: number | null): number | null {
  if (text.trim() === '') return empty;
  const n = Number(text);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

interface Props {
  readonly party: readonly Party[]
  readonly targets: readonly string[]
  readonly onTargets: (targets: readonly string[]) => void
  readonly rounds: string
  readonly onRounds: (rounds: string) => void
  readonly lasts: Lasts
  readonly onLasts: (lasts: Lasts) => void
}

export function EffectFields({ party, targets, onTargets, rounds, onRounds, lasts, onLasts }: Props) {
  const { t } = useI18n();
  const toggle = (id: string): void => onTargets(targets.includes(id) ? targets.filter((x) => x !== id) : [...targets, id]);
  return (
    <div className="flex flex-col gap-3 rounded-md border border-border p-3">
      <div className="flex flex-wrap gap-2">
        {party.map((p) => (
          <label key={p.id} className="m-0 flex min-h-9 cursor-pointer flex-row items-center gap-2 text-base">
            <input type="checkbox" className="size-5 min-h-0 accent-primary" checked={targets.includes(p.id)} onChange={() => toggle(p.id)} />
            {p.name}
          </label>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <label className="m-0 flex w-28 flex-col gap-1 text-sm text-muted-foreground">
          {t('fx.roundsLabel')}
          <input className={`${FIELD} w-full`} type="number" inputMode="numeric" min={1} max={MAX_ROUNDS} value={rounds} onChange={(e) => onRounds(e.target.value)} />
        </label>
        <label className="m-0 flex min-w-0 flex-1 flex-col gap-1 text-sm text-muted-foreground">
          {t('fx.lastsLabel')}
          <select className={`${FIELD} w-full`} value={lasts} onChange={(e) => onLasts(LASTS.find((l) => l === e.target.value) ?? 'removed')}>
            {LASTS.map((l) => (
              <option key={l} value={l}>
                {t(`fx.lasts.${l}` as MessageKey)}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}
