// A character as a sheet: a header that stays, and tabs below it. The DM (or a player on their own sheet) turns on
// editing, and the values themselves become inputs.
import { useRef, useState, type ReactNode } from 'react';
import type { Character, DerivedSheet } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { AskedContext, type Asked } from './asked-context.ts';
import { TextEdit, type TextField } from './EditCharacter.tsx';
import { EffectsPanel, type Party } from './EffectsPanel.tsx';
import { ClassCorrections } from './ClassCorrections.tsx';
import { EditingContext } from './editing-context.ts';
import { RepairContext } from './repair-context.ts';
import { GrantButton } from './Grant.tsx';
import { Inventory } from './Inventory.tsx';
import type { Send } from './Play.tsx';
import { ActionsTab } from './ActionsTab.tsx';
import { AbilitiesTab, Entries, Part, ProficienciesTab, Warnings } from './SheetParts.tsx';
import { SpellsSection } from './Spellbook.tsx';
import { useFeatureUse } from './UseFeature.tsx';
import { useGranted } from './useGranted.tsx';
import { QuickActions } from './QuickActions.tsx';
import { SheetHead } from './SheetHead.tsx';
import { Choices } from './choices/Choices.tsx';
import { Panel, Tabs } from '../ui/kit.tsx';
import { cn } from '../ui/cn.ts';
import { useWide } from '../ui/useWide.ts';

const TABS = ['overview', 'abilities', 'actions', 'spells', 'inventory', 'features', 'proficiencies', 'details'] as const;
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
  /** What only the DM sees: the owner. */
  readonly manage?: ReactNode
  /** The campaign counts experience points: the head shows the total and the next threshold. */
  readonly experience?: boolean
  /** The current fight's id, null when none. */
  readonly combat?: string | null
  /** What waits for the DM; the sheet keeps what names this character. */
  readonly waiting?: readonly Asked[]
}

/** The room a sheet needs for two columns: the header and play beside the tabs. */
const WIDE = 880;

export function Sheet({ character, sheet, send, disabled, editing = false, canForce = false, party = [], play, manage, experience = false, combat = null, waiting = [] }: SheetProps) {
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>('overview');
  const [editOn, setEditOn] = useState(false);
  const [root, wide] = useWide<HTMLDivElement>(WIDE);
  const bodyRef = useRef<HTMLDivElement>(null);
  /** Opened with the tabs stuck at the top, a tab shows its beginning. */
  const openTab = (id: Tab): void => {
    setTab(id);
    const content = bodyRef.current;
    if (!content || content.getBoundingClientRect().top >= parseFloat(getComputedStyle(content).scrollMarginTop)) return;
    // Once the tab is drawn: another may be shorter.
    requestAnimationFrame(() => content.scrollIntoView({ block: 'start', behavior: 'instant' }));
  };
  const edit = editing !== false && editOn && send !== undefined;
  // The DM corrects; a player asks, and the request waits for the DM.
  const force = !disabled ? send : undefined;
  const hasSpells = (sheet?.spellcasting.length ?? 0) + (sheet?.grantedSpells.length ?? 0) > 0 || (sheet?.resources.some((r) => r.spell !== undefined || r.casts !== undefined) ?? false);
  const all = TABS.filter((id) => (id === 'spells' ? hasSpells : sheet !== null || id === 'inventory' || id === 'details' || id === 'overview')).map((id) => ({
    id,
    label: t(`tab.${id}`),
  }));
  // Wide, what the overview holds sits under the header, so the tabs are only the rest.
  const tabs = wide ? all.filter((x) => x.id !== 'overview') : all;
  const fallback: Tab = wide ? (tabs[0]?.id ?? 'details') : 'overview';
  const shown: Tab = tabs.some((x) => x.id === tab) ? tab : fallback;
  const spellParty = party.length > 0 ? party : [{ id: character.id, name: character.name, mine: true }];
  const { use, dialog } = useFeatureUse({ character, sheet, send, disabled, party: spellParty, combat });

  const overview = (
    <div className="flex flex-col gap-6">
      {sheet && <Warnings sheet={sheet} />}
      {sheet && send && <Choices character={character} sheet={sheet} send={send} disabled={disabled} edit={edit} />}
      {send && sheet && <QuickActions rests fighting={combat !== null} character={character} max={null} send={send} disabled={disabled} />}
      {play}
      {sheet && <EffectsPanel character={character} party={spellParty} isDm={canForce} send={send} disabled={disabled} combat={combat} />}
      {!sheet && <p className="m-0 text-sm text-muted-foreground">{t('sheet.noSheet')}</p>}
    </div>
  );
  const header = (
    <SheetHead character={character} sheet={sheet} send={send} disabled={disabled} isDm={canForce} edit={edit} force={force} experience={experience} onToggle={editing === false || send === undefined ? undefined : () => setEditOn(!editOn)} />
  );
  const body = (
    <div role="tabpanel" className={cn('py-5', wide ? 'px-5' : 'px-3.5')}>
      {shown === 'overview' && overview}
      {shown === 'abilities' && sheet && <AbilitiesTab character={character} sheet={sheet} force={force} edit={edit && editing === 'build'} send={send} disabled={disabled} />}
      {shown === 'actions' && sheet && (
        <>
          <ActionsTab character={character} sheet={sheet} force={force} send={send} disabled={disabled} party={spellParty} combat={combat} use={use} />
          {dialog}
        </>
      )}
      {shown === 'spells' && sheet && <SpellsSection character={character} sheet={sheet} force={force} send={send} disabled={disabled} party={spellParty} combat={combat} />}
      {shown === 'inventory' && <Inventory character={character} sheet={sheet} send={send} force={force} disabled={disabled} party={spellParty} isDm={canForce} />}
      {shown === 'features' && sheet && (
        <>
          <FeaturesTab character={character} sheet={sheet} send={send} disabled={disabled} use={use} />
          {dialog}
        </>
      )}
      {shown === 'proficiencies' && sheet && <ProficienciesTab sheet={sheet} />}
      {shown === 'details' && (
        <>
          <Details character={character} send={send} disabled={disabled} edit={edit} manage={manage} />
          {force && edit && <ClassCorrections character={character} send={force} disabled={disabled} />}
        </>
      )}
    </div>
  );

  return (
    <RepairContext value={canForce ? 'correct' : 'ask'}>
    <AskedContext value={waiting.filter((w) => w.args['character'] === character.id)}>
    <EditingContext value={edit}>
    <div ref={root} className="sheet">
      <div className={cn('grid items-start gap-4', wide ? 'grid-cols-[minmax(22rem,28rem)_minmax(0,1fr)]' : 'grid-cols-[minmax(0,1fr)]')}>
        {wide ? (
          <>
            <Panel className="flex flex-col gap-6 p-5 pt-4">
              {header}
              <div className="border-t border-border pt-5">{overview}</div>
            </Panel>
            <Panel>
              <Tabs tabs={tabs} value={shown} onChange={setTab} className="px-3" />
              {body}
            </Panel>
          </>
        ) : (
          <Panel>
            <div className="px-3.5 pt-4 pb-3">{header}</div>
            <div className="sheet-tabs">
              <Tabs tabs={tabs} value={shown} onChange={openTab} className="px-2" />
            </div>
            <div ref={bodyRef} className="sheet-body">{body}</div>
          </Panel>
        )}
      </div>
    </div>
    </EditingContext>
    </AskedContext>
    </RepairContext>
  );
}

/** Features, traits and feats, with what is granted among them. */
function FeaturesTab({ character, sheet, send, disabled, use }: {
  readonly character: Character
  readonly sheet: DerivedSheet
  readonly send: Send | undefined
  readonly disabled: boolean | undefined
  readonly use: ((id: string) => ReactNode) | undefined
}) {
  const { t } = useI18n();
  const granted = useGranted({ character, send: disabled ? undefined : send, use });
  return (
    <>
      {send && <GrantButton character={character} sheet={sheet} send={send} disabled={disabled} />}
      <Entries title={t('sheet.features')} ids={sheet.features} sheet={sheet} {...granted} />
      <Entries title={t('sheet.traits')} ids={sheet.traits} sheet={sheet} {...granted} />
      <Entries title={t('sheet.feats')} ids={sheet.feats} sheet={sheet} {...granted} />
    </>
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
          {edit && send ? <TextEdit character={character} field={field} send={send} disabled={disabled} /> : <p className="m-0 rounded-md border border-border px-3 py-2 text-sm leading-relaxed whitespace-pre-line text-muted-foreground">{character.text[field] || t('common.none')}</p>}
        </Part>
      ))}
      {manage}
    </>
  );
}
