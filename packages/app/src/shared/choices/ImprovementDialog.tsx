// One ability score improvement: two points on the scores, or a feat in their place.
import { useState } from 'react';
import type { AbilityKey, Character, DerivedSheet } from '@twentide/core';
import { useI18n, type MessageKey } from '../../i18n/index.ts';
import { Btn, Segmented } from '../../ui/kit.tsx';
import { useContent } from '../content-context.ts';
import { ABILITIES } from '../EditCharacter.tsx';
import type { Send } from '../Play.tsx';
import { OptionList } from './OptionList.tsx';
import { togglePick } from './picks.ts';

/** An improvement raises one score by two or two scores by one. */
const SCORES = 2;

export function storedImprovements(character: Character): { asi: readonly (readonly AbilityKey[])[], feats: readonly string[] } {
  const { asi, feats } = character.choices;
  return { asi: Array.isArray(asi) ? (asi as AbilityKey[][]) : [], feats: Array.isArray(feats) ? (feats as string[]) : [] };
}

export function ImprovementDialog({ character, sheet, send, disabled, onDone }: {
  readonly character: Character
  readonly sheet: DerivedSheet
  readonly send: Send
  readonly disabled?: boolean | undefined
  readonly onDone: () => void
}) {
  const { t, locale } = useI18n();
  const { nameOf, descOf } = useContent();
  const [kind, setKind] = useState<'asi' | 'feats'>('asi');
  const [scores, setScores] = useState<readonly AbilityKey[]>([]);
  const [feat, setFeat] = useState<readonly string[]>([]);
  const stored = storedImprovements(character);
  const ready = kind === 'asi' ? scores.length > 0 : feat.length > 0;
  const save = (): void => {
    const value = kind === 'asi' ? [...stored.asi, scores] : [...stored.feats, ...feat];
    send('chooseFeature', { character: character.id, key: kind, value });
    onDone();
  };
  return (
    <div className="flex flex-col gap-4">
      <Segmented label={t('choose.improvement')} value={kind} options={[{ id: 'asi', label: t('choose.abilities') }, { id: 'feats', label: t('choose.feat') }]} onChange={setKind} />
      {kind === 'asi' ? (
        <>
          <p className="m-0 text-sm text-muted-foreground">{t('choose.abilitiesHint')}</p>
          <OptionList name="asi" sorted={false} options={ABILITIES.map((a) => ({ value: a, label: `${t(`ability.${a}` as MessageKey)} ${sheet.abilities[a].score}`, desc: '' }))} picked={scores} choose={SCORES} onToggle={(a) => setScores(togglePick(scores, a as AbilityKey, SCORES))} />
          {scores.length > 0 && <p className="m-0 text-sm" role="status">{scores.map((a) => `${t(`ability.${a}` as MessageKey)} +${scores.length === 1 ? 2 : 1}`).join(', ')}</p>}
        </>
      ) : (
        <OptionList name="feats" options={sheet.improvements.feats.map((id) => ({ value: id, label: nameOf(id, locale), desc: descOf(id, locale) }))} picked={feat} choose={1} onToggle={(id) => setFeat(togglePick(feat, id, 1))} />
      )}
      <Btn variant="primary" className="sticky bottom-0 self-end" disabled={disabled || !ready} onClick={save}>
        {t('common.save')}
      </Btn>
    </div>
  );
}
