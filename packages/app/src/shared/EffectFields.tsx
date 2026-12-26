// Who an effect is put on and how long it goes on, as casting a spell and using a feature ask it.
import type { Party } from './EffectsPanel.tsx';
import { DurationFields, MAX_ROUNDS, type Lasts } from './DurationFields.tsx';

export { MAX_ROUNDS, type Lasts };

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
      <DurationFields rounds={rounds} onRounds={onRounds} lasts={lasts} onLasts={onLasts} />
    </div>
  );
}
