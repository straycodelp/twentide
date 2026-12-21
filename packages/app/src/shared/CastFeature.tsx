// Casting with a use of a feature: which spell, when a use casts several, then the casting itself.
import { useState } from 'react';
import type { ResourceSheet } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { Overlay } from '../ui/kit.tsx';
import { CastSpell, type CastContext } from './CastSpell.tsx';
import { useContent } from './content-context.ts';
import { LevelMark } from './LevelMark.tsx';
import { casterOf } from './spell-sources.ts';

interface Props extends CastContext {
  readonly feature: string
  readonly resource: ResourceSheet
  readonly spells: readonly string[]
}

export function CastFeature({ feature, resource, spells, ...cast }: Props) {
  const { t, locale } = useI18n();
  const { nameOf, spell: factsOf } = useContent();
  const [spell, setSpell] = useState<string | null>(spells.length === 1 ? (spells[0] ?? null) : null);
  if (spell !== null) return <CastSpell {...cast} spell={spell} caster={casterOf(cast.sheet, spell)} counter={resource.id} />;
  return (
    <Overlay open onClose={cast.onDone} title={t('cast.withFeature', { feature: nameOf(feature, locale) })}>
      <ul className="m-0 mx-auto flex max-w-md list-none flex-col gap-2 p-0" aria-label={t('cast.which')}>
        {spells.map((id) => (
          <li key={id}>
            <button type="button" className="flex min-h-12 w-full items-center gap-3 rounded-md border border-border bg-transparent px-3 text-left text-base font-normal text-foreground hover:border-primary/60" onClick={() => setSpell(id)}>
              <LevelMark level={factsOf(id)?.level ?? 0} />
              <span className="flex-1">{nameOf(id, locale)}</span>
            </button>
          </li>
        ))}
      </ul>
    </Overlay>
  );
}
