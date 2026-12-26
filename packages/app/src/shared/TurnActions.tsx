// The list under a turn: what takes an action, a bonus action or a reaction, and the dialogs it opens.
import { useState, type ReactNode } from 'react';
import type { Character, DerivedSheet } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import type { Activation } from './activation.ts';
import { CastSpell, waysToCast } from './CastSpell.tsx';
import { useContent } from './content-context.ts';
import type { Party } from './EffectsPanel.tsx';
import type { Send } from './Play.tsx';
import { Reminders } from './Reminders.tsx';
import { AttackRow, Row, SpellRow } from './TurnRow.tsx';
import { turnList, type TurnItem, type TurnSources } from './turn-list.ts';
import { useFeatureUse } from './UseFeature.tsx';
import { casterOf, givenSpells } from './spell-sources.ts';

/** How many actions are shown before "Show all". */
const FIRST = 3;

const COMMON = ['dash', 'disengage', 'dodge', 'help', 'hide'].map((slug) => `srd52:rule/${slug}`);

/** "1d4 + 1 Force damage": some spells give their damage in the text alone. */
const DEALS = /\d+d\d+( \+ \d+)? \w+ damage/i;

const MORE = 'joined block min-h-11 w-full rounded-none border-0 border-t border-solid border-border bg-transparent px-0 text-left font-semibold text-mark';

export interface TurnProps {
  readonly character: Character
  readonly sheet: DerivedSheet
  readonly send: Send
  readonly disabled: boolean | undefined
  readonly party: readonly Party[]
  readonly combat: string
}

export function TurnActions({ activation, ...props }: TurnProps & { readonly activation: Activation }) {
  const { character, sheet, send, disabled, party, combat } = props;
  const { t, locale } = useI18n();
  const content = useContent();
  const { nameOf, descOf } = content;
  const [all, setAll] = useState(false);
  const [common, setCommon] = useState(false);
  const [casting, setCasting] = useState<string | null>(null);
  const { use, dialog } = useFeatureUse({ character, sheet, send, disabled, party, combat });
  /** A ritual takes ten minutes more: it pays for nothing in a fight. */
  const payable = (id: string): boolean => {
    const facts = content.spell(id);
    return facts !== null && waysToCast(character, sheet, id, facts, t, (x) => nameOf(x, locale)).some((w) => w.key !== 'ritual');
  };
  const harms = (id: string): boolean => {
    const entry = content.entry(id);
    return entry !== null && (['damage', 'healAtSlotLevel'].some((key) => key in (entry.data ?? {})) || DEALS.test(descOf(id, 'en') ?? ''));
  };
  const sources: TurnSources = {
    attacks: sheet.attacks,
    features: [...new Set([...sheet.features, ...sheet.traits, ...sheet.feats])],
    spells: [...new Set([...sheet.spellcasting.flatMap((c) => c.ready), ...givenSpells(sheet).map((g) => g.spell)])].map((id) => ({ id, caster: casterOf(sheet, id) })),
    spellAttackBonus: sheet.spellcasting.length === 0 ? null : Math.max(...sheet.spellcasting.map((c) => c.attackBonus)),
    takes: content.activations,
    level: (id) => content.spell(id)?.level ?? 0,
    harms,
    payable,
  };
  const items = turnList(activation, sources);
  const shown = all || activation !== 'action' || items.length <= FIRST + 1 ? items : items.slice(0, FIRST);
  const known = COMMON.filter((id) => content.entry(id) !== null);
  const row = (item: TurnItem, i: number): ReactNode => {
    switch (item.kind) {
      case 'attack':
        return <AttackRow key={`attack-${item.attack.source ?? 'unarmed'}-${i}`} attack={item.attack} character={character} sheet={sheet} disabled={disabled} />;
      case 'spell':
        return <SpellRow key={item.id} spell={item.id} character={character} sheet={sheet} disabled={disabled} payable={payable(item.id)} onCast={() => setCasting(item.id)} />;
      default:
        return <Row key={item.id} name={nameOf(item.id, locale)} text={descOf(item.id, locale)} button={use?.(item.id)} />;
    }
  };
  return (
    <>
      {activation === 'action' && sheet.attacksPerAction > 1 && <p className="m-0 pt-2 text-sm text-muted-foreground">{t('sheet.attacksPerAction', { n: sheet.attacksPerAction })}</p>}
      {items.length === 0 ? <p className="m-0 py-3 text-sm text-muted-foreground">{t('turn.nothing')}</p> : <ul className="m-0 list-none p-0">{shown.map(row)}</ul>}
      {activation === 'action' && items.length > FIRST + 1 && (
        <button type="button" className={MORE} aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? t('turn.showLess') : t('turn.showAll', { n: items.length })}
        </button>
      )}
      {activation === 'action' && known.length > 0 && (
        <>
          <button type="button" className={MORE} aria-expanded={common} onClick={() => setCommon(!common)}>
            {t('turn.common')}: {known.slice(0, FIRST).map((id) => nameOf(id, locale)).join(', ')}…
          </button>
          {common && (
            <ul className="m-0 list-none p-0">
              {known.map((id) => <Row key={id} name={nameOf(id, locale)} text={descOf(id, locale)} />)}
            </ul>
          )}
        </>
      )}
      {activation === 'action' && items.some((i) => i.kind === 'attack') && <div className="pt-2"><Reminders character={character} sheet={sheet} roll="attack" /></div>}
      {casting !== null && <CastSpell key={casting} character={character} sheet={sheet} spell={casting} caster={casterOf(sheet, casting)} send={send} disabled={disabled} party={party} combat={combat} onDone={() => setCasting(null)} />}
      {dialog}
    </>
  );
}
