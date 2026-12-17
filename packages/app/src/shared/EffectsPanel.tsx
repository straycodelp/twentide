// What is in effect on a character: a spell, a feature switched on, a die to roll, a ruling.
import type { ActiveEffect, Character } from '@twentide/core';
import { useI18n, type MessageKey } from '../i18n/index.ts';
import { AddEffect } from './AddEffect.tsx';
import { useContent } from './content-context.ts';
import type { Send } from './Play.tsx';
import { Part } from './SheetParts.tsx';

export interface Party {
  readonly id: string
  readonly name: string
  /** One the author may name as the cause of an effect. */
  readonly mine: boolean
}

interface Props {
  readonly character: Character
  readonly party: readonly Party[]
  readonly isDm: boolean
  readonly send: Send | undefined
  readonly disabled: boolean | undefined
  readonly combat: string | null
}

function EffectRow({ id, effect, character, party, send, disabled }: Pick<Props, 'character' | 'party' | 'send' | 'disabled'> & { readonly id: string, readonly effect: ActiveEffect }) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const { source } = effect;
  const name =
    source.kind === 'custom' ? source.name : source.kind === 'die' ? `${nameOf(source.entry, locale)} ${source.sign > 0 ? '+' : '−'}d${source.die}` : nameOf(source.entry, locale);
  const causeId = effect.cause && 'character' in effect.cause ? effect.cause.character : null;
  const cause = causeId === null ? undefined : party.find((p) => p.id === causeId)?.name;
  const meta = [
    effect.duration && t('fx.rounds', { n: effect.duration.rounds, at: t(`fx.at.${effect.duration.at}` as MessageKey) }),
    t(`fx.lasts.${effect.lasts}` as MessageKey),
    cause,
    source.kind === 'die' && t('fx.on', { rolls: source.on.map((r) => t(`fx.roll.${r}` as MessageKey)).join(', ') }),
    source.kind === 'custom' && source.note,
  ].filter(Boolean);
  const act = (type: string): void => send?.(type, { character: character.id, effect: id });
  return (
    <li className="effect">
      <strong>{name}</strong>
      {effect.concentration !== null && <span className="badge pending">{t('fx.concentration')}</span>}
      <span className="muted small">{meta.join(' · ')}</span>
      {send && (
        <span className="row item-actions">
          {source.kind === 'die' && source.spent && (
            <button className="secondary" disabled={disabled} onClick={() => act('useEffectDie')}>
              {t('fx.use')}
            </button>
          )}
          <button className="secondary" disabled={disabled} onClick={() => act('endEffect')}>
            {t('fx.end')}
          </button>
        </span>
      )}
    </li>
  );
}

export function EffectsPanel({ character, party, isDm, send, disabled, combat }: Props) {
  const { t } = useI18n();
  const effects = Object.entries(character.effects);
  return (
    <Part title={t('fx.title')}>
      {effects.length === 0 ? (
        <p className="muted small">{t('fx.empty')}</p>
      ) : (
        <ul className="list">
          {effects.map(([id, effect]) => (
            <EffectRow key={id} id={id} effect={effect} character={character} party={party} send={send} disabled={disabled} />
          ))}
        </ul>
      )}
      {send && <AddEffect character={character} party={party} isDm={isDm} send={send} disabled={disabled} combat={combat} />}
    </Part>
  );
}
