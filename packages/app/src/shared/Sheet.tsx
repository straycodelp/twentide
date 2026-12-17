// A character as a sheet: a header that stays, and tabs below it. The DM (or a player on their own sheet) turns on
// editing, and the values themselves become inputs.
import { useState, type ReactNode } from 'react';
import type { Character, DerivedSheet } from '@twentide/core';
import type { Content } from '../content.ts';
import { useI18n } from '../i18n/index.ts';
import { useContent } from './content-context.ts';
import { OriginsEdit, TextEdit, type TextField } from './EditCharacter.tsx';
import { EffectsPanel, type Party } from './EffectsPanel.tsx';
import { Explain } from './Explain.tsx';
import { Inventory } from './Inventory.tsx';
import type { Send } from './Play.tsx';
import { AbilitiesTab, AttacksTab, Entries, Part, ProficienciesTab, SpellsTab, State, Stat, Tile, Warnings, signed } from './SheetParts.tsx';
import { ClassSpells, FeatureSpells } from './Spellbook.tsx';
import { Tabs } from './Tabs.tsx';

export { Stat, Tile };

export function classLine(content: Content, classes: readonly { readonly class: string, readonly levels: number }[], locale: 'en' | 'it'): string {
  return classes.map((c) => `${content.nameOf(c.class, locale)} ${c.levels}`).join(' / ');
}

const TABS = ['overview', 'abilities', 'attacks', 'spells', 'inventory', 'features', 'proficiencies', 'details'] as const;
type Tab = (typeof TABS)[number];

/** What a viewer may do with a sheet. */
export type Editing = 'build' | 'text' | false;

interface SheetProps {
  readonly character: Character
  readonly sheet: DerivedSheet | null
  /** Sends a command; without it the sheet is read only. */
  readonly send?: Send | undefined
  readonly disabled?: boolean | undefined
  /** What can be edited: everything, only names and texts, or nothing. */
  readonly editing?: Editing
  /** The DM may fix computed values. */
  readonly canForce?: boolean
  /** The characters an effect can be put on, and cast by. */
  readonly party?: readonly Party[]
  /** Play controls, on the overview. */
  readonly play?: ReactNode
  /** What only the one who manages the character sees: owner, levels. */
  readonly manage?: ReactNode
  /** The current fight's id, null when none. */
  readonly combat?: string | null
}

export function Sheet({ character, sheet, send, disabled, editing = false, canForce = false, party = [], play, manage, combat = null }: SheetProps) {
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>('overview');
  const [editOn, setEditOn] = useState(false);
  const edit = editing !== false && editOn && send !== undefined;
  const force = canForce && !disabled ? send : undefined;
  const hasSpells = (sheet?.spellcasting.length ?? 0) > 0;
  const tabs = TABS.filter((id) => (id === 'spells' ? hasSpells : sheet !== null || id === 'inventory' || id === 'details' || id === 'overview')).map((id) => ({
    id,
    label: t(`tab.${id}`),
  }));
  const shown: Tab = tabs.some((x) => x.id === tab) ? tab : 'overview';
  const spellParty = party.length > 0 ? party : [{ id: character.id, name: character.name, mine: true }];

  return (
    <div className="sheet">
      <Header character={character} sheet={sheet} send={send} disabled={disabled} edit={edit} force={force} onToggle={editing === false || send === undefined ? undefined : () => setEditOn(!editOn)} />
      <Tabs tabs={tabs} value={shown} onChange={setTab} label={character.name} />
      <div className="tab-body" role="tabpanel">
        {shown === 'overview' && (
          <>
            {sheet && <Warnings sheet={sheet} />}
            {play}
            {sheet && <EffectsPanel character={character} party={spellParty} isDm={canForce} send={send} disabled={disabled} combat={combat} />}
            {!sheet && <p className="muted">{t('sheet.noSheet')}</p>}
          </>
        )}
        {shown === 'abilities' && sheet && <AbilitiesTab character={character} sheet={sheet} force={force} edit={edit && editing === 'build'} send={send} disabled={disabled} />}
        {shown === 'attacks' && sheet && <AttacksTab character={character} sheet={sheet} />}
        {shown === 'spells' && sheet && (
          <>
            <SpellsTab character={character} sheet={sheet} force={force} after={(caster) => <ClassSpells character={character} sheet={sheet} caster={caster} send={send} disabled={disabled} party={spellParty} combat={combat} />} />
            <FeatureSpells character={character} sheet={sheet} send={send} disabled={disabled} party={spellParty} combat={combat} />
          </>
        )}
        {shown === 'inventory' && <Inventory character={character} attunement={sheet?.attunement ?? null} send={send} disabled={disabled} />}
        {shown === 'features' && sheet && (
          <>
            <Entries title={t('sheet.features')} ids={sheet.features} />
            <Entries title={t('sheet.traits')} ids={sheet.traits} />
            <Entries title={t('sheet.feats')} ids={sheet.feats} />
          </>
        )}
        {shown === 'proficiencies' && sheet && <ProficienciesTab sheet={sheet} />}
        {shown === 'details' && <Details character={character} send={send} disabled={disabled} edit={edit} manage={manage} />}
      </div>
    </div>
  );
}

function Header({ character, sheet, send, disabled, edit, force, onToggle }: {
  readonly character: Character
  readonly sheet: DerivedSheet | null
  readonly send: Send | undefined
  readonly disabled: boolean | undefined
  readonly edit: boolean
  readonly force: Send | undefined
  readonly onToggle: (() => void) | undefined
}) {
  const { t, locale, distance } = useI18n();
  const content = useContent();
  const { nameOf } = content;
  const max = sheet ? sheet.hitPoints.max + character.hp.bonusMax : null;
  return (
    <header className="sheet-head">
      <div className="sheet-title">
        {edit && send ? <TextEdit character={character} field="name" send={send} disabled={disabled} /> : <h3>{character.name}</h3>}
        {onToggle && (
          <button className={edit ? '' : 'secondary'} aria-pressed={edit} onClick={onToggle}>
            {t(edit ? 'edit.done' : 'edit.title')}
          </button>
        )}
      </div>
      {edit && send ? (
        <OriginsEdit character={character} send={send} disabled={disabled} />
      ) : (
        <p className="muted">
          {nameOf(character.species, locale)} · {classLine(content, character.classes, locale)}
          {character.background ? ` · ${nameOf(character.background, locale)}` : ''}
        </p>
      )}
      {sheet && max !== null && (
        <div className="stats">
          <Explain character={character} sheet={sheet} title={t('sheet.hp')} overrideKey="hpMax" send={force}>
            <Stat label={t('sheet.hp')} value={`${Math.max(0, max - character.hp.damage)} / ${max}`} />
          </Explain>
          {character.hp.temp > 0 && <Tile label={t('sheet.temp')} value={character.hp.temp} />}
          <Explain character={character} sheet={sheet} title={t('sheet.ac')} target={{ kind: 'ac' }} overrideKey="ac" send={force}>
            <Stat label={t('sheet.ac')} value={sheet.armorClass} />
          </Explain>
          <Explain character={character} sheet={sheet} title={t('sheet.initiative')} target={{ kind: 'initiative' }} overrideKey="initiative" send={force}>
            <Stat label={t('sheet.initiative')} value={signed(sheet.initiative)} />
          </Explain>
          {sheet.speed !== null && (
            <Explain character={character} sheet={sheet} title={t('sheet.speed')} target={{ kind: 'speed' }} overrideKey="speed" send={force}>
              <Stat label={t('sheet.speed')} value={distance(sheet.speed)} />
            </Explain>
          )}
          <Explain character={character} sheet={sheet} title={t('sheet.proficiency')} overrideKey="proficiency" send={force}>
            <Stat label={t('sheet.proficiency')} value={signed(sheet.proficiencyBonus)} />
          </Explain>
          <Explain character={character} sheet={sheet} title={t('sheet.passivePerception')} target={{ kind: 'passivePerception' }}>
            <Stat label={t('sheet.passivePerception')} value={sheet.passivePerception} />
          </Explain>
        </div>
      )}
      <State character={character} down={max !== null && character.hp.damage >= max} />
    </header>
  );
}

const TEXT_FIELDS: readonly Exclude<TextField, 'name'>[] = ['backstory', 'appearance', 'notes'];

function Details({ character, send, disabled, edit, manage }: {
  readonly character: Character
  readonly send: Send | undefined
  readonly disabled: boolean | undefined
  readonly edit: boolean
  readonly manage: ReactNode
}) {
  const { t } = useI18n();
  return (
    <>
      {TEXT_FIELDS.map((field) => (
        <Part key={field} title={t(`edit.${field}`)}>
          {edit && send ? <TextEdit character={character} field={field} send={send} disabled={disabled} /> : <p className="entry-text">{character.text[field] || t('common.none')}</p>}
        </Part>
      ))}
      {manage}
    </>
  );
}
