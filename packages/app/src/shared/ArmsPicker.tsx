// The character's mark in the head of its sheet; whoever may change it opens it on the choices.
import { useState } from 'react';
import { COLOURS, PATTERNS, SECOND_COLOURS, type Arms, type Character, type SecondColour } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { cn } from '../ui/cn.ts';
import { Btn, Popover } from '../ui/kit.tsx';
import { Emblem, Mark } from '../ui/mark.tsx';
import type { Send } from './Play.tsx';

export function ArmsPicker({ character, send, disabled }: { readonly character: Character, readonly send: Send | undefined, readonly disabled: boolean | undefined }) {
  const { t } = useI18n();
  if (!send) return <Emblem arms={character.arms} at="head" />;
  return (
    <Popover
      label={t('arms.title')}
      trigger={({ toggle, open }) => (
        <button type="button" aria-label={t('arms.title')} aria-expanded={open} disabled={disabled} onClick={toggle} className="flex min-h-0 shrink-0 self-stretch border-0 bg-transparent p-0">
          <Emblem arms={character.arms} at="head" />
        </button>
      )}
    >
      {(close) => (
        <Choices
          current={character.arms}
          onCancel={close}
          onSave={(arms) => {
            send('setArms', { character: character.id, ...arms });
            close();
          }}
        />
      )}
    </Popover>
  );
}

/** Nothing is sent until it is saved: one command, one undo. */
function Choices({ current, onSave, onCancel }: { readonly current: Arms, readonly onSave: (arms: Arms) => void, readonly onCancel: () => void }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(current);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <Emblem arms={draft} at="preview" />
        <h4 className="m-0 font-serif text-lg font-semibold">{t('arms.title')}</h4>
      </div>
      <Swatches label={t('arms.colour')} names={COLOURS} value={draft.colour} taken={draft.second} onPick={(colour) => colour !== 'white' && setDraft({ ...draft, colour })} />
      <Swatches label={t('arms.second')} names={SECOND_COLOURS} value={draft.second} taken={draft.colour} onPick={(second) => setDraft({ ...draft, second })} />
      <div role="radiogroup" aria-label={t('arms.pattern')} className="flex flex-col gap-1">
        <span className="text-sm text-muted-foreground">
          {t('arms.pattern')}: {t(`pattern.${draft.pattern}`)}
        </span>
        <div className="flex flex-wrap gap-1">
          {PATTERNS.map((pattern) => (
            <button
              key={pattern}
              type="button"
              role="radio"
              aria-checked={draft.pattern === pattern}
              aria-label={t(`pattern.${pattern}`)}
              title={t(`pattern.${pattern}`)}
              onClick={() => setDraft({ ...draft, pattern })}
              className={cn('flex size-11 min-h-0 items-center justify-center rounded-md border bg-transparent p-0', draft.pattern === pattern ? 'border-primary' : 'border-transparent hover:bg-secondary')}
            >
              <Mark arms={{ ...draft, pattern }} className="size-8" />
            </button>
          ))}
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Btn size="sm" variant="outline" onClick={onCancel}>
          {t('common.cancel')}
        </Btn>
        <Btn size="sm" variant="primary" disabled={draft.colour === current.colour && draft.second === current.second && draft.pattern === current.pattern} onClick={() => onSave(draft)}>
          {t('common.save')}
        </Btn>
      </div>
    </div>
  );
}

function Swatches({ label, names, value, taken, onPick }: {
  readonly label: string
  readonly names: readonly SecondColour[]
  readonly value: SecondColour
  /** The other colour of the pair: the two must differ. */
  readonly taken: SecondColour
  readonly onPick: (name: SecondColour) => void
}) {
  const { t } = useI18n();
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-col gap-1">
      <span className="text-sm text-muted-foreground">
        {label}: {t(`colour.${value}`)}
      </span>
      <div className="flex flex-wrap gap-1">
        {names.map((name) => (
          <button
            key={name}
            type="button"
            role="radio"
            aria-checked={value === name}
            aria-label={t(`colour.${name}`)}
            title={t(`colour.${name}`)}
            disabled={name === taken}
            onClick={() => onPick(name)}
            style={{ background: `var(--arms-${name})` }}
            className={cn('size-9 min-h-0 rounded-full border-2 p-0 disabled:opacity-20', value === name ? 'border-foreground ring-2 ring-primary' : 'border-border')}
          />
        ))}
      </div>
    </div>
  );
}
