// The name of a spell on the sheet: it opens on the spell, then on what gives it, and marks one that more than one thing gives.
import { useState } from 'react';
import type { Character, DerivedSheet } from '@twentide/core';
import { useI18n, type MessageKey } from '../i18n/index.ts';
import { Overlay } from '../ui/kit.tsx';
import { resourceName } from './class-numbers.tsx';
import { useContent } from './content-context.ts';
import { EntryRead } from './EntryRead.tsx';
import { spellSources, type SpellSource } from './spell-sources.ts';

const signed = (n: number): string => (n >= 0 ? `+${n}` : String(n));

export function SpellName({ character, sheet, spell, always = false }: {
  readonly character: Character
  readonly sheet: DerivedSheet
  readonly spell: string
  /** Prepared by a class without counting. */
  readonly always?: boolean
}) {
  const { t, locale } = useI18n();
  const { nameOf, rules } = useContent();
  const [open, setOpen] = useState(false);
  const name = nameOf(spell, locale);
  const sources = spellSources(character, sheet, spell, (id) => rules.resolve(id));
  const say = useSourceText(sources);
  const notes = [always && t('spells.always'), sources.length > 1 && t('spells.sources', { n: sources.length })].filter(Boolean).join(' · ');
  return (
    <>
      <button type="button" className="explain-button flex min-h-9 flex-col items-start justify-center gap-0.5 border-0 bg-transparent p-0 text-left font-medium text-foreground" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <span className="underline decoration-dotted underline-offset-4">{name}</span>
        {notes !== '' && <span className="text-sm leading-snug font-normal text-muted-foreground">{notes}</span>}
      </button>
      <Overlay open={open} onClose={() => setOpen(false)} title={name}>
        <div className="flex flex-col gap-4">
          <EntryRead id={spell} />
          <div className="border-t border-border pt-3 text-sm">
            <h3 className="m-0 mb-1 text-sm font-semibold">{t('spells.whence')}</h3>
            <ul className="m-0 flex list-none flex-col p-0 text-muted-foreground" aria-label={t('spells.whence')}>
              {sources.map((source, i) => (
                <li key={`${source.kind}-${i}`} className="py-1">
                  {say(source)}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Overlay>
    </>
  );
}

/** Says a source in words. A pick left aside names what gives the spell instead. */
function useSourceText(sources: readonly SpellSource[]): (source: SpellSource) => string {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const name = (id: string): string => nameOf(id, locale);
  const giverIn = (cls: string): string => {
    const always = sources.find((s) => s.kind === 'always' && s.class === cls);
    return name((always?.kind === 'always' ? always.subclass : null) ?? cls);
  };
  return (source) => {
    switch (source.kind) {
      case 'always':
        return t('spells.fromAlways', { from: giverIn(source.class), class: name(source.class) });
      case 'picked':
        return source.counted ? t(`spells.picked.${source.list}` as MessageKey, { class: name(source.class) }) : t('spells.pickedAside', { class: name(source.class), from: giverIn(source.class) });
      case 'use':
        return t('spells.fromUse', { name: resourceName(t, name, source.resource), left: source.left, max: source.resource.max });
      case 'granted': {
        const given = source.from.length > 0 ? t('spells.fromEntry', { from: source.from.map(name).join(', ') }) : t('spells.fromOther');
        const { casting } = source;
        const will = source.atWill ? `${given} ${t('cast.atWill')}.` : given;
        return casting === null ? will : `${will} ${t('spells.grantedNumbers', { dc: casting.saveDc, attack: signed(casting.attackBonus), ability: t(`ability.${casting.ability}` as MessageKey) })}`;
      }
    }
  };
}
