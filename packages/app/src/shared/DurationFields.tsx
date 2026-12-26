// How long an effect lasts, asked once: some rounds, until a rest, or until it is ended by hand.
import { useI18n, type MessageKey } from '../i18n/index.ts';
import { FIELD } from '../ui/field.ts';

const LASTS = ['shortRest', 'longRest', 'removed'] as const;
export type Lasts = (typeof LASTS)[number];
export const MAX_ROUNDS = 14_400;
/** A minute, as most spells last. */
const A_MINUTE = '10';

interface Props {
  /** Empty when it is not counted in rounds. */
  readonly rounds: string
  readonly onRounds: (rounds: string) => void
  /** What ends it out of a fight, where rounds are not counted. */
  readonly lasts: Lasts
  readonly onLasts: (lasts: Lasts) => void
  /** Whether the rounds end at the start or at the end of a turn; left out where it is not asked. */
  readonly at?: 'start' | 'end'
  readonly onAt?: (at: 'start' | 'end') => void
}

const LABEL = 'm-0 flex min-w-0 flex-col gap-1 text-sm text-muted-foreground';

export function DurationFields({ rounds, onRounds, lasts, onLasts, at, onAt }: Props) {
  const { t } = useI18n();
  const counted = rounds !== '';
  const pick = (value: string): void => {
    if (value === 'rounds') {
      onRounds(A_MINUTE);
      return;
    }
    onRounds('');
    onLasts(LASTS.find((l) => l === value) ?? 'removed');
  };
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className={`${LABEL} flex-1 basis-40`}>
        {t('fx.lastsLabel')}
        <select className={`${FIELD} w-full`} value={counted ? 'rounds' : lasts} onChange={(e) => pick(e.target.value)}>
          <option value="rounds">{t('fx.lasts.rounds')}</option>
          {LASTS.map((l) => (
            <option key={l} value={l}>
              {t(`fx.lasts.${l}` as MessageKey)}
            </option>
          ))}
        </select>
      </label>
      {counted && (
        <label className={`${LABEL} w-24`}>
          {t('fx.roundsLabel')}
          <input className={`${FIELD} w-full`} type="number" inputMode="numeric" min={1} max={MAX_ROUNDS} value={rounds.trim()} onChange={(e) => onRounds(e.target.value || ' ')} />
        </label>
      )}
      {counted && at !== undefined && onAt && (
        <label className={`${LABEL} flex-1 basis-40`}>
          {t('fx.atLabel')}
          <select className={`${FIELD} w-full`} value={at} onChange={(e) => onAt(e.target.value === 'end' ? 'end' : 'start')}>
            <option value="start">{t('fx.at.start')}</option>
            <option value="end">{t('fx.at.end')}</option>
          </select>
        </label>
      )}
    </div>
  );
}
