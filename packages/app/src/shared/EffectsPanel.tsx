// What is in effect on a character: a spell, a feature switched on, a die to roll, a ruling.
import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import type { ActiveEffect, Character } from '@twentide/core';
import { useI18n, type MessageKey } from '../i18n/index.ts';
import { AddEffect } from './AddEffect.tsx';
import { useContent } from './content-context.ts';
import type { Send } from './Play.tsx';
import { Badge, Btn, IconBtn, Overlay, SectionTitle } from '../ui/kit.tsx';

export interface Party {
  readonly id: string
  readonly name: string
  /** One the author may name as the cause of an effect. */
  readonly mine: boolean
  /** What is in effect on them, when the viewer knows. */
  readonly effects?: Character['effects']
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
    effect.duration && t('fx.rounds', { n: effect.duration.rounds }),
    // Counted in rounds, it ends by itself: that it can also be ended by hand goes without saying.
    !(effect.duration && effect.lasts === 'removed') && t(`fx.lasts.${effect.lasts}` as MessageKey),
    cause && causeId !== character.id && t('fx.by', { name: cause }),
    source.kind === 'die' && t('fx.on', { rolls: source.on.map((r) => t(`fx.roll.${r}` as MessageKey)).join(', ') }),
    source.kind === 'custom' && source.note,
  ].filter(Boolean);
  const act = (type: string): void => send?.(type, { character: character.id, effect: id });
  return (
    <li className="flex items-center gap-2 rounded-md border border-border py-1 pr-1 pl-3">
      <span className="flex min-w-0 flex-1 flex-col py-1">
        <span className="flex flex-wrap items-center gap-2">
          <strong className="font-serif text-base font-semibold">{name}</strong>
          {effect.concentration !== null && (causeId === null || causeId === character.id ? <Badge tone="pending">{t('fx.concentration')}</Badge> : <span className="text-sm text-muted-foreground">{t('fx.concentrationOf', { name: cause ?? '?' })}</span>)}
        </span>
        <span className="text-sm text-muted-foreground">{meta.join(' · ')}</span>
      </span>
      {send && source.kind === 'die' && source.spent && (
        <Btn size="sm" variant="outline" disabled={disabled} onClick={() => act('useEffectDie')}>
          {t('fx.use')}
        </Btn>
      )}
      {send && (
        <IconBtn label={`${t('fx.end')}: ${name}`} disabled={disabled} onClick={() => act('endEffect')}>
          <X className="size-4" />
        </IconBtn>
      )}
    </li>
  );
}

export function EffectsPanel({ character, party, isDm, send, disabled, combat }: Props) {
  const { t } = useI18n();
  const [adding, setAdding] = useState(false);
  const effects = Object.entries(character.effects);
  return (
    <div>
      <SectionTitle
        action={
          send && (
            <Btn size="sm" variant="outline" disabled={disabled} onClick={() => setAdding(true)}>
              <Plus className="size-4" aria-hidden /> {t('common.add')}
            </Btn>
          )
        }
      >
        {t('fx.title')}
      </SectionTitle>
      {effects.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">{t('fx.empty')}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {effects.map(([id, effect]) => (
            <EffectRow key={id} id={id} effect={effect} character={character} party={party} send={send} disabled={disabled} />
          ))}
        </ul>
      )}
      {send && (
        <Overlay open={adding} onClose={() => setAdding(false)} title={t('fx.add')}>
          <AddEffect character={character} party={party} isDm={isDm} send={send} disabled={disabled} combat={combat} onDone={() => setAdding(false)} />
        </Overlay>
      )}
    </div>
  );
}
