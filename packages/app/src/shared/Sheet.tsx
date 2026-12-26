// A character as a sheet: a header that stays, and tabs below it. The DM (or a player on their own sheet) turns on
// editing, and the values themselves become inputs.
import { useState, type ReactNode } from 'react';
import { bandOf, type Character, type DerivedSheet } from '@twentide/core';
import type { Content } from '../content.ts';
import { useI18n } from '../i18n/index.ts';
import { AskedContext, type Asked } from './asked-context.ts';
import { useContent } from './content-context.ts';
import { OriginsEdit, TextEdit, type TextField } from './EditCharacter.tsx';
import { EffectsPanel, type Party } from './EffectsPanel.tsx';
import { ClassCorrections } from './ClassCorrections.tsx';
import { Explain } from './Explain.tsx';
import { EditingContext } from './editing-context.ts';
import { RepairContext } from './repair-context.ts';
import { GrantButton } from './Grant.tsx';
import { Inventory } from './Inventory.tsx';
import type { Send } from './Play.tsx';
import { ActionsTab } from './ActionsTab.tsx';
import { AbilitiesTab, Entries, Part, ProficienciesTab, State, Warnings, signed } from './SheetParts.tsx';
import { SpellsSection } from './Spellbook.tsx';
import { useFeatureUse } from './UseFeature.tsx';
import { useGranted } from './useGranted.tsx';
import { Inspiration } from './Inspiration.tsx';
import { QuickActions } from './QuickActions.tsx';
import { ArmsPicker } from './ArmsPicker.tsx';
import { Choices } from './choices/Choices.tsx';
import { LevelControl } from './choices/LevelControl.tsx';
import { ExperienceLine } from './ExperienceLine.tsx';
import { Bar, Btn, Panel, Tabs } from '../ui/kit.tsx';
import { cn } from '../ui/cn.ts';
import { BAND_TEXT } from '../ui/health.ts';
import { useWide } from '../ui/useWide.ts';

export function classLine(content: Content, classes: readonly { readonly class: string, readonly levels: number, readonly subclass?: string | null }[], locale: 'en' | 'it'): string {
  const one = (c: (typeof classes)[number]): string => {
    const subclass = c.subclass ? ` (${content.nameOf(c.subclass, locale)})` : '';
    return `${content.nameOf(c.class, locale)} ${c.levels}${subclass}`;
  };
  return classes.map(one).join(' / ');
}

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
      {play}
      {sheet && <EffectsPanel character={character} party={spellParty} isDm={canForce} send={send} disabled={disabled} combat={combat} />}
      {!sheet && <p className="m-0 text-sm text-muted-foreground">{t('sheet.noSheet')}</p>}
    </div>
  );
  const header = (
    <Header character={character} sheet={sheet} send={send} disabled={disabled} isDm={canForce} edit={edit} force={force} experience={experience} onToggle={editing === false || send === undefined ? undefined : () => setEditOn(!editOn)} />
  );
  const body = (
    <div role="tabpanel" className="p-5">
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
            <Panel className="flex flex-col gap-6 p-5">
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
            <div className="p-5">{header}</div>
            <Tabs tabs={tabs} value={shown} onChange={setTab} className="px-2" />
            {body}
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

/** A figure of the header that opens on what it is made of. */
function Figure({ label, children, className }: { readonly label: string, readonly children: ReactNode, readonly className?: string }) {
  return (
    <span className={cn('flex min-h-20 w-full flex-col items-center justify-center gap-1 text-center', className)}>
      <span className="text-sm leading-tight text-muted-foreground">{label}</span>
      <span className="figure-value font-serif text-3xl leading-none font-semibold tabular-nums">{children}</span>
    </span>
  );
}

const TILE = 'rounded-lg border border-border bg-sunken px-3 py-2 text-center font-normal text-foreground hover:border-primary/60';

function Header({ character, sheet, send, disabled, isDm, edit, force, experience, onToggle }: {
  readonly character: Character
  readonly sheet: DerivedSheet | null
  readonly send: Send | undefined
  readonly disabled: boolean | undefined
  readonly isDm: boolean
  readonly edit: boolean
  readonly force: Send | undefined
  readonly experience: boolean
  readonly onToggle: (() => void) | undefined
}) {
  const { t, locale, distance } = useI18n();
  const content = useContent();
  const { nameOf } = content;
  const max = sheet ? sheet.hitPoints.max + character.hp.bonusMax : null;
  const current = max === null ? null : Math.max(0, max - character.hp.damage);
  const tile = (title: string, key: string, target: Parameters<typeof Explain>[0]['target'], value: ReactNode, forceable = true) =>
    sheet && (
      <Explain character={character} sheet={sheet} title={title} target={target} {...(forceable && { overrideKey: key, send: force })} block className={TILE}>
        <Figure label={title}>{value}</Figure>
      </Explain>
    );
  return (
    <header className="sheet-head flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <ArmsPicker character={character} send={onToggle === undefined ? undefined : send} disabled={disabled} />
        <div className="min-w-0 flex-1">
          {edit && send ? <TextEdit character={character} field="name" send={send} disabled={disabled} /> : <h3 className="m-0 font-serif text-3xl leading-tight font-semibold text-balance">{character.name}</h3>}
          {edit && send ? (
            <OriginsEdit character={character} send={send} disabled={disabled} />
          ) : (
            <Parts parts={[nameOf(character.species, locale), classLine(content, character.classes, locale), ...(character.background ? [nameOf(character.background, locale)] : [])]} />
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {onToggle && (
            <Btn size="sm" variant={edit ? 'primary' : 'outline'} aria-pressed={edit} onClick={onToggle}>
              {t(edit ? 'edit.done' : 'edit.title')}
            </Btn>
          )}
        </div>
      </div>
      <LevelControl character={character} send={send} disabled={disabled} />
      {experience && <ExperienceLine character={character} send={send} disabled={disabled} />}
      {sheet && max !== null && current !== null && (
        <div className="grid grid-cols-3 gap-2">
          <div className="col-span-3">
            <Explain character={character} sheet={sheet} title={t('sheet.hp')} overrideKey="hpMax" send={force} block className={TILE}>
              <span className="flex flex-col gap-1">
                <span className="flex items-center justify-between text-sm text-muted-foreground">
                  {t('sheet.hp')}
                  {character.hp.temp > 0 && <span className="rounded bg-secondary px-1.5 text-xs text-foreground">{t('party.temp', { n: character.hp.temp })}</span>}
                </span>
                <span className="flex items-baseline gap-1 font-serif tabular-nums">
                  <span className={cn('text-4xl leading-none font-semibold', BAND_TEXT[bandOf(current, max)])}>{current}</span>
                  <span className="text-lg text-muted-foreground">/ {max}</span>
                </span>
                <Bar value={current} max={max} temp={character.hp.temp} />
              </span>
            </Explain>
          </div>
          {tile(t('sheet.ac'), 'ac', { kind: 'ac' }, sheet.armorClass)}
          {tile(t('sheet.initiative'), 'initiative', { kind: 'initiative' }, signed(sheet.initiative))}
          {sheet.speed !== null && tile(t('sheet.speed'), 'speed', { kind: 'speed' }, distance(sheet.speed))}
          <div className="col-span-3 grid grid-cols-3 gap-2">
            {tile(t('sheet.proficiency'), 'proficiency', undefined, signed(sheet.proficiencyBonus))}
            <Inspiration character={character} sheet={sheet} send={send} disabled={disabled} isDm={isDm} className={TILE} />
            {tile(t('sheet.passivePerception'), 'passivePerception', { kind: 'passivePerception' }, sheet.passivePerception)}
          </div>
        </div>
      )}
      <State character={character} down={max !== null && character.hp.damage >= max} />
      {send && <QuickActions character={character} max={max} send={send} disabled={disabled} />}
    </header>
  );
}

/**
 * A line of facts that breaks between them. Each carries its separator to its left, where the start of a line clips it,
 * so no line begins or ends with one.
 */
function Parts({ parts }: { readonly parts: readonly string[] }) {
  return (
    <div className="mt-1 overflow-hidden leading-relaxed text-muted-foreground">
      <ul className="m-0 -ml-4 flex list-none flex-wrap p-0">
        {parts.map((part, i) => (
          <li key={i} className="relative pl-4 before:absolute before:left-1.5 before:content-['·']">
            {part}
          </li>
        ))}
      </ul>
    </div>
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
