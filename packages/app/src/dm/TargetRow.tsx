// One target of the damage: half for a save, the amount it takes, and what changed it.
import { useI18n } from '../i18n/index.ts';
import { NUMBER_FIELD } from '../ui/field.ts';
import { Badge, Btn } from '../ui/kit.tsx';
import { MAX_AMOUNT, type Taken } from './damage-amounts.ts';
import type { TargetDefences } from './damage-facts.ts';

function Notes({ taken, defences, own }: { readonly taken: Taken, readonly defences: TargetDefences, /** Its amount is typed: the count is not what it takes. */ readonly own: boolean }) {
  const { t } = useI18n();
  const typed = taken.parts.some((p) => p.type !== null);
  if (!typed) return null;
  const words = [...(defences.known ? [] : [t('fight.defencesUnknown')]), ...defences.written];
  return (
    <>
      {taken.parts.map((p) => {
        if (p.type === null || p.applied.length === 0) return null;
        const type = t(`damage.${p.type}`);
        return (
          <div key={p.type} className="flex flex-wrap items-center gap-2 text-sm">
            {p.applied.map((kind) => (
              <Badge key={kind} tone={kind === 'vulnerability' ? 'pending' : 'neutral'}>
                {t(`fight.${kind}`)}
              </Badge>
            ))}
            <span className="text-muted-foreground tabular-nums">{taken.common === null || own ? type : t('fight.partTaken', { type, from: p.amount, to: p.dealt })}</span>
          </div>
        );
      })}
      {words.map((text) => (
        <span key={text} className="text-sm wrap-break-word text-muted-foreground">
          {text}
        </span>
      ))}
    </>
  );
}

export function TargetRow({ name, taken, defences, half, onHalf, own, onOwn }: {
  readonly name: string
  readonly taken: Taken
  readonly defences: TargetDefences
  readonly half: boolean
  readonly onHalf: () => void
  /** Its own amount, as typed. */
  readonly own: string
  readonly onOwn: (text: string) => void
}) {
  const { t } = useI18n();
  return (
    <li className="flex flex-col gap-1 border-b border-border py-3 last:border-b-0">
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 flex-1 wrap-break-word">{name}</span>
        <Btn size="sm" variant={half ? 'primary' : 'outline'} className="min-h-11 px-3 text-lg" aria-pressed={half} aria-label={t('fight.halfFor', { name })} title={t('fight.half')} onClick={onHalf}>
          ½
        </Btn>
        <input
          className={`${NUMBER_FIELD} w-20`}
          type="number"
          min={0}
          max={MAX_AMOUNT}
          aria-label={t('fight.amountOf', { name })}
          placeholder={taken.common === null ? '' : String(taken.common)}
          value={own}
          onChange={(e) => onOwn(e.target.value)}
        />
      </div>
      <Notes taken={taken} defences={defences} own={own !== ''} />
    </li>
  );
}
