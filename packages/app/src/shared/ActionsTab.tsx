// What the character can do in a turn: attacks, features and quick spells by action, bonus action and reaction.
import { useState, type ReactNode } from 'react';
import type { AttackSheet } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { Btn, Overlay } from '../ui/kit.tsx';
import { ACTIVATIONS, type Activation } from './activation.ts';
import { Attack } from './Attack.tsx';
import { CastSpell } from './CastSpell.tsx';
import { useContent } from './content-context.ts';
import type { Party } from './EffectsPanel.tsx';
import { LevelMark } from './LevelMark.tsx';
import type { Send } from './Play.tsx';
import { Reminders } from './Reminders.tsx';
import { EntryList, Part, type SheetContext } from './SheetParts.tsx';
import { casterOf, givenSpells } from './spell-sources.ts';

/** With this mastery the second light weapon strikes within the Attack action. */
const NICK = /\/mastery-nick$/;
const NOTE = 'm-0 mb-3 text-sm text-muted-foreground';

const takes = (attack: AttackSheet): Activation => (attack.offHand && !NICK.test(attack.mastery ?? '') ? 'bonus' : 'action');

interface Props extends SheetContext {
  readonly send?: Send | undefined
  readonly disabled?: boolean | undefined
  readonly party: readonly Party[]
  readonly combat: string | null
  /** The button that uses a feature. */
  readonly use: ((id: string) => ReactNode) | undefined
}

export function ActionsTab({ character, sheet, force, send, disabled, party, combat, use }: Props) {
  const { t, locale } = useI18n();
  const { activations, nameOf, spell } = useContent();
  const [casting, setCasting] = useState<string | null>(null);
  const entries = [...new Set([...sheet.features, ...sheet.traits, ...sheet.feats])];
  const spells = [...new Set([...sheet.spellcasting.flatMap((c) => c.ready), ...givenSpells(sheet).map((g) => g.spell)])];
  const cast = (id: string): ReactNode =>
    send && (
      <Btn size="sm" variant="accent" disabled={disabled} aria-label={`${t('cast.button')} ${nameOf(id, locale)}`} onClick={() => setCasting(id)}>
        {t('cast.button')}
      </Btn>
    );
  const group = (activation: Activation): ReactNode => {
    const takesIt = (id: string): boolean => activations(id).includes(activation);
    const attacks = sheet.attacks.filter((a) => takes(a) === activation);
    // The spells cast with an action are most of them, and have their own tab.
    const quick = activation === 'action' ? [] : spells.filter(takesIt);
    const ids = [...entries.filter(takesIt), ...quick];
    if (attacks.length === 0 && ids.length === 0) return null;
    return (
      <Part key={activation} title={t(`actions.${activation}`)}>
        {activation === 'action' && sheet.attacksPerAction > 1 && <p className={NOTE}>{t('sheet.attacksPerAction', { n: sheet.attacksPerAction })}</p>}
        {activation === 'action' && sheet.critRange < 20 && <p className={NOTE}>{t('fact.critRange')} {sheet.critRange}–20</p>}
        {activation === 'action' && <Reminders character={character} sheet={sheet} roll="attack" />}
        {attacks.length > 0 && (
          <ul className="m-0 mb-3 grid list-none gap-3 p-0 xl:grid-cols-2">
            {attacks.map((a, i) => <Attack key={`${a.source ?? 'unarmed'}-${i}`} attack={a} character={character} sheet={sheet} force={force} />)}
          </ul>
        )}
        <EntryList
          ids={ids}
          sheet={sheet}
          action={(id) => (quick.includes(id) ? cast(id) : use?.(id))}
          mark={(id) => quick.includes(id) && <LevelMark level={spell(id)?.level ?? 0} />}
        />
        {activation === 'action' && spells.some(takesIt) && <p className="m-0 mt-3 text-sm text-muted-foreground">{t('actions.spells')}</p>}
      </Part>
    );
  };
  return (
    <>
      {ACTIVATIONS.map(group)}
      {send && casting !== null && (
        <Overlay open onClose={() => setCasting(null)} title={nameOf(casting, locale)}>
          <CastSpell key={casting} character={character} sheet={sheet} spell={casting} caster={casterOf(sheet, casting)} send={send} disabled={disabled} party={party} combat={combat} onDone={() => setCasting(null)} />
        </Overlay>
      )}
    </>
  );
}
