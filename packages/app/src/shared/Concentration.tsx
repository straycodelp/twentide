// What a character concentrates on, and the Constitution save that keeps it.
import { useState } from 'react';
import { concentrationDc, type Character } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { cn } from '../ui/cn.ts';
import { FIELD } from '../ui/field.ts';
import { Btn, Overlay, SectionTitle, Switch } from '../ui/kit.tsx';
import { useContent } from './content-context.ts';
import { useAskDue } from './due-saves.ts';
import { typed, type Send } from './Play.tsx';

const MAX_DC = 30;
const MAX_BONUS = 30;

interface Props {
  readonly character: Character
  readonly send: Send
  readonly disabled?: boolean | undefined
}

export function Concentration({ character, send, disabled }: Props) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const askDue = useAskDue();
  const [saving, setSaving] = useState<{ readonly dc: number | undefined } | null>(null);
  if (!character.concentration) return null;
  const open = async (): Promise<void> => setSaving({ dc: (await askDue(character.id)) ?? undefined });
  return (
    <div>
      <SectionTitle>{t('conc.title')}</SectionTitle>
      <div className="flex flex-wrap items-center gap-2">
        <strong className="flex-1 font-serif text-base font-semibold">{nameOf(character.concentration.spell, locale)}</strong>
        <Btn size="sm" variant="outline" disabled={disabled} onClick={() => void open()}>
          {t('conc.save')}
        </Btn>
        <Btn size="sm" variant="outline" disabled={disabled} onClick={() => send('endConcentration', { character: character.id })}>
          {t('conc.end')}
        </Btn>
      </div>
      {saving && <SaveDialog character={character} dc={saving.dc} send={send} disabled={disabled} onClose={() => setSaving(null)} />}
    </div>
  );
}

/** `dc` is the one the save is made against, the lowest there is when not known; it can be typed over. */
export function SaveDialog({ character, send, disabled, dc: asked = concentrationDc(0), onClose }: Props & { readonly dc?: number | undefined, readonly onClose: () => void }) {
  const { t, locale } = useI18n();
  const { nameOf, derive } = useContent();
  const [dc, setDc] = useState(() => String(asked));
  const [roll, setRoll] = useState('');
  const [bonus, setBonus] = useState('');
  const [advantage, setAdvantage] = useState(false);
  if (!character.concentration) return null;
  const own = derive(character)?.saves.con.bonus;
  const difficulty = typed(dc, 1, MAX_DC);
  const natural = typed(roll, 1, 20);
  const extra = typed(bonus, -MAX_BONUS, MAX_BONUS);
  const badRoll = roll.trim() !== '' && natural === null;
  const badBonus = bonus.trim() !== '' && extra === null;
  const submit = (): void => {
    send('concentrationSave', {
      character: character.id,
      dc: difficulty,
      ...(natural !== null && { roll: natural }),
      ...(natural === null && advantage && { advantage: true }),
      ...(extra !== null && { bonus: extra }),
    });
    onClose();
  };
  return (
    <Overlay open onClose={onClose} title={t('conc.saveTitle', { spell: nameOf(character.concentration.spell, locale) })}>
      <div className="mx-auto flex max-w-md flex-col gap-3">
        <label className="m-0 flex flex-row items-center justify-between gap-3 text-base">
          {t('conc.dc')}
          <input className={cn(FIELD, 'w-24 px-2', difficulty === null && 'border-error')} type="number" inputMode="numeric" min={1} max={MAX_DC} value={dc} onChange={(e) => setDc(e.target.value)} />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <input className={cn(FIELD, 'w-24 px-2', badRoll && 'border-error')} type="number" inputMode="numeric" min={1} max={20} aria-label={t('death.ownRoll')} title={t('death.ownRoll')} placeholder={t('play.ownRollShort')} value={roll} onChange={(e) => setRoll(e.target.value)} />
          <input className={cn(FIELD, 'w-24 px-2', badBonus && 'border-error')} type="number" inputMode="numeric" min={-MAX_BONUS} max={MAX_BONUS} aria-label={t('death.bonus')} title={t('death.bonus')} placeholder={t('death.bonusShort')} value={bonus} onChange={(e) => setBonus(e.target.value)} />
          <span className="w-full text-sm text-muted-foreground">{t('play.rollHint')}{own !== undefined && ` ${t('conc.counted', { bonus: own < 0 ? String(own) : `+${own}` })}`}</span>
        </div>
        {natural === null && <Switch checked={advantage} onChange={setAdvantage} label={t('conc.advantage')} />}
        <Btn variant="primary" className="min-h-14 text-lg" disabled={disabled || difficulty === null || badRoll || badBonus} onClick={submit}>
          {t(natural === null ? 'conc.roll' : 'death.record')}
        </Btn>
      </div>
    </Overlay>
  );
}
