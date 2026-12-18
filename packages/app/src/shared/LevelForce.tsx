// A skill's proficiency level fixed by hand, in the panel of its number.
import { useState } from 'react';
import { PROFICIENCY_LEVELS, type ProficiencyLevel } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { Btn } from '../ui/kit.tsx';
import { levelName } from './proficiency-level.ts';
import type { RepairMode } from './repair-context.ts';

interface Props {
  /** The level the sheet shows, forced or computed. */
  readonly current: ProficiencyLevel
  readonly forced: boolean
  readonly mode: RepairMode
  /** The index of the level in `PROFICIENCY_LEVELS`; null for the computed one. */
  readonly onForce: (value: number | null) => void
}

export function LevelForce({ current, forced, mode, onForce }: Props) {
  const { t } = useI18n();
  const [picked, setPicked] = useState<ProficiencyLevel>(current);
  const ask = mode === 'ask';
  return (
    <div className="flex flex-col gap-2">
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-muted-foreground">{t('explain.level')}</span>
        <select value={picked} onChange={(e) => setPicked(e.target.value as ProficiencyLevel)}>
          {PROFICIENCY_LEVELS.map((level) => (
            <option key={level} value={level}>
              {levelName(t, level)}
            </option>
          ))}
        </select>
      </label>
      <div className="flex flex-wrap gap-2">
        <Btn size="sm" variant="primary" disabled={picked === current} onClick={() => onForce(PROFICIENCY_LEVELS.indexOf(picked))}>
          {t(ask ? 'explain.askLevel' : 'explain.forceLevel')}
        </Btn>
        {forced && (
          <Btn size="sm" variant="outline" onClick={() => onForce(null)}>
            {t(ask ? 'explain.askRemoveLevel' : 'explain.removeLevel')}
          </Btn>
        )}
      </div>
    </div>
  );
}
