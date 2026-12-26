// The initiative order and its turns, as the DM and the players see it.
import { useEffect, useRef, useState, type ComponentProps, type CSSProperties, type ReactNode } from 'react';
import { bandOf, type Arms, type Band, type CharacterId, type CharacterSummary, type CombatantId, type Initiative, type Life, type Reveal } from '@twentide/core';
import { BookOpen, ChevronRight, Eye, EyeOff, Focus, GripVertical, Trash2 } from 'lucide-react';
import { useI18n } from '../i18n/index.ts';
import { useContent } from './content-context.ts';
import { effectNames } from './vitals.ts';
import { motionOff } from '../theme/appearance.tsx';
import { cn } from '../ui/cn.ts';
import { BAND_TONE, LIFE_TONE } from '../ui/health.ts';
import { conditionTone } from './state-signs.ts';
import { Badge, Btn, IconBtn, Panel } from '../ui/kit.tsx';
import { Mark } from '../ui/mark.tsx';
import { useReorder, type Step } from '../ui/useReorder.ts';
import { BeginFight } from './BeginFight.tsx';
import { EndFight, type AskRemoved } from './EndFight.tsx';
import type { Lingering } from './lingering.ts';
import { PlayerRow } from './PlayerRow.tsx';
import type { Send } from './Play.tsx';
import { NUMBER_FIELD } from '../ui/field.ts';

const MAX_INITIATIVE = 99;

export interface Fighter {
  readonly id: CombatantId
  readonly name: string
  readonly initiative: Initiative
  /** Null for a monster. */
  readonly character: CharacterId | null
  readonly arms?: Arms | undefined
  /** The DM's only: a character of the story, hidden and shown as a monster is. */
  readonly npc?: boolean | undefined
  /** The DM's only: what players see of a monster or an NPC. */
  readonly reveal?: Reveal | undefined
  /** The viewer may set its initiative and end its turn. */
  readonly mine: boolean
  /** A monster's, as far as the viewer may see: the band from `band` up, down from `name` up. */
  readonly band?: Band | undefined
  readonly down?: boolean | undefined
  /** A monster's from `name` up; a character's as far as the viewer may see it. */
  readonly conditions?: readonly string[] | undefined
  /** A character's spells and other effects, as far as the viewer may see them. */
  readonly effects?: CharacterSummary['effects']
  /** Armor class and hit points left of the maximum, null where not known: a monster's are the DM's only. */
  readonly ac?: number | null | undefined
  readonly hp?: { readonly left: number, readonly max: number, readonly temp?: number } | null | undefined
  /** Of a character at 0 hit points, or dead. */
  readonly life?: Life | undefined
  /** The DM's only: the spell a character concentrates on. */
  readonly concentration?: string | undefined
  /** The DM's only: the experience points a monster of the packs gives. */
  readonly xp?: number | null | undefined
  /** The DM's only: what a monster of the packs adds to its initiative roll. */
  readonly bonus?: number | null | undefined
}

export interface Fight {
  readonly id: string
  /** The DM's only: the encounter it comes from. */
  readonly name?: string | undefined
  readonly round: number
  /** `hidden` when a player cannot see whose turn it is. */
  readonly turn: CombatantId | 'hidden' | null
  /** In the order. */
  readonly fighters: readonly Fighter[]
  /** The DM's only, before the first turn: the effects that start counting from it. */
  readonly lingering?: readonly Lingering[] | undefined
}

interface Props {
  readonly fight: Fight
  readonly isDm: boolean
  readonly send: Send
  readonly disabled?: boolean | undefined
  /** The DM's: moves a combatant before another, or to the end. */
  readonly onMove?: ((combatant: CombatantId, before: CombatantId | null) => Promise<unknown>) | undefined
  /** The DM's: the combatants picked as targets, how a row is picked, and how all or none are. */
  readonly picked?: ReadonlySet<CombatantId> | undefined
  readonly onPick?: ((combatant: CombatantId, on: boolean) => void) | undefined
  readonly onPickAll?: ((combatants: readonly CombatantId[]) => void) | undefined
  /** The DM's: more tools at the end of a row. */
  readonly rowTools?: ((fighter: Fighter) => ReactNode) | undefined
  /** The DM's: opens from its name a monster's stat block, or what an NPC can do. */
  readonly onRead?: ((combatant: CombatantId) => void) | undefined
  /** The DM's, where the campaign counts experience points: ending the fight then proposes the share of its monsters. */
  readonly removed?: AskRemoved | undefined
  /**
   * A player's: the row of a character of theirs, opened on what they can do; null when it cannot be told. On their turn
   * it is open by itself, on the others' (given how to close it) when asked, for a reaction.
   */
  readonly turnPanel?: ((fighter: Fighter, close?: () => void) => ReactNode) | undefined
}

/** Whose turn it is, for a notice; null when it is nobody's the viewer plays. */
export function myTurn(fight: Fight): Fighter | null {
  return fight.fighters.find((f) => f.id === fight.turn && f.mine && f.character !== null) ?? null;
}

/** The row or banner of the turn in the colour of who plays it; the mark's for a monster. */
function turnColour(arms: Arms | undefined, under = 'transparent'): CSSProperties {
  const colour = arms ? `var(--arms-${arms.colour})` : 'var(--mark)';
  return { borderColor: colour, backgroundColor: `color-mix(in srgb, ${colour} 22%, ${under})` };
}

const CELL = 'hidden @min-[40rem]:block';
const ACTIONS = 'col-span-full flex items-center justify-end gap-2 @min-[40rem]:contents';

/** The grid the header and every row share: the columns that exist, at the width of the order, and the narrow one. */
interface Grid {
  readonly sortable: boolean
  readonly pickable: boolean
  /** The monster's bonus column, and the column of the roll: while the order is made. */
  readonly bonus: boolean
  readonly roll: boolean
  readonly tools: boolean
}

function templates({ sortable, pickable, bonus, roll, tools }: Grid): CSSProperties {
  const lead = [sortable && '2.75rem', pickable && '1.25rem'].filter(Boolean);
  const wide = [...lead, '5rem', 'minmax(0,1fr)', bonus && '4rem', roll && '4.5rem', tools && '8.25rem'].filter(Boolean).join(' ');
  return { '--wide': wide, '--narrow': [...lead, '4.5rem', 'minmax(0,1fr)'].join(' ') } as CSSProperties;
}

const ROW = 'grid-cols-(--narrow) @min-[40rem]:grid-cols-(--wide) grid items-center gap-x-3 px-3';

/** The roll arguments of a combatant: a character rolls with its sheet, a monster with the bonus of its entry, unless another is typed. */
function rollArgs(fighter: Fighter, bonus: string | undefined): Record<string, unknown> {
  const n = Number(bonus ?? fighter.bonus ?? 0);
  return fighter.character === null && Number.isInteger(n) ? { bonus: n } : {};
}

function InitiativeField({ fight, fighter, send, disabled }: { readonly fight: Fight, readonly fighter: Fighter, readonly send: Send, readonly disabled: boolean | undefined }) {
  const { t } = useI18n();
  const [value, setValue] = useState(fighter.initiative === null ? '' : String(fighter.initiative));
  const typed = Number(value);
  const valid = value.trim() !== '' && Number.isInteger(typed) && Math.abs(typed) <= MAX_INITIATIVE;
  const at = { combat: fight.id, combatant: fighter.id };
  return (
    <input
      type="number"
      className={cn(NUMBER_FIELD, 'w-20 text-center font-serif text-xl font-semibold')}
      aria-label={t('fight.initiativeOf', { name: fighter.name })}
      min={-MAX_INITIATIVE}
      max={MAX_INITIATIVE}
      value={value}
      disabled={disabled}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => valid && typed !== fighter.initiative && send('setInitiative', { ...at, value: typed })}
      onKeyDown={(e) => e.key === 'Enter' && valid && send('setInitiative', { ...at, value: typed })}
    />
  );
}

/** What the viewer sees of a combatant's state: the numbers the viewer may see, a monster's band or down, and the conditions. */
function Vitals({ fighter }: { readonly fighter: Fighter }) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const { ac, hp, life, band, down, conditions, effects, concentration } = fighter;
  const held = concentration === undefined ? null : nameOf(concentration, locale);
  const shown = band ?? (down === true ? 'down' : undefined);
  return (
    <span className="vitals flex flex-wrap items-center gap-1.5 text-sm">
      {ac !== undefined && ac !== null && <Badge>{t('fight.acShort', { n: ac })}</Badge>}
      {hp && <Badge tone={BAND_TONE[bandOf(hp.left, hp.max)]}>{t('fight.hpShort', { left: hp.left, max: hp.max })}</Badge>}
      {hp && bandOf(hp.left, hp.max) === 'bloodied' && <Badge tone={BAND_TONE.bloodied}>{t('fight.band.bloodied')}</Badge>}
      {life && <Badge tone={LIFE_TONE[life]}>{t(`death.${life}`)}</Badge>}
      {hp?.temp !== undefined && hp.temp > 0 && <Badge>{t('party.temp', { n: hp.temp })}</Badge>}
      {!hp && shown && <Badge tone={BAND_TONE[shown]}>{t(`fight.band.${shown}`)}</Badge>}
      {(conditions ?? []).map((id) => (
        <Badge key={id} tone={conditionTone(id)}>
          {nameOf(id, locale)}
        </Badge>
      ))}
      {held !== null && (
        <Badge tone="accent">
          <Focus className="size-3.5 shrink-0" aria-hidden />
          {t('fight.concentrating', { spell: held })}
        </Badge>
      )}
      {effects && effectNames(effects, (entry) => nameOf(entry, locale)).filter((name) => name !== held).map((name) => <Badge key={name}>{name}</Badge>)}
    </span>
  );
}

function DmTools({ fight, fighter, send, disabled, extra }: { readonly fight: Fight, readonly fighter: Fighter, readonly send: Send, readonly disabled: boolean | undefined, readonly extra?: ReactNode }) {
  const { t } = useI18n();
  const at = { combat: fight.id, combatant: fighter.id };
  const hidden = fighter.reveal === 'hidden';
  return (
    <span className="flex items-center justify-end">
      {extra}
      {fighter.reveal !== undefined && (
        <IconBtn label={t('fight.hiddenHint', { name: fighter.name })} aria-pressed={hidden} disabled={disabled} onClick={() => send('revealMonster', { ...at, reveal: hidden ? 'name' : 'hidden' })}>
          {hidden ? <EyeOff className="size-5 text-pending" /> : <Eye className="size-5" />}
        </IconBtn>
      )}
      <IconBtn className="text-muted-foreground" label={t('fight.remove', { name: fighter.name })} disabled={disabled} onClick={() => send('removeCombatant', at)}>
        <Trash2 className="size-5" aria-hidden />
      </IconBtn>
    </span>
  );
}

const STEPS: Readonly<Record<Step, `fight.${Step}`>> = { picked: 'fight.picked', moved: 'fight.moved', dropped: 'fight.dropped', cancelled: 'fight.cancelled' };

interface OrderProps extends Props {
  readonly grid: Grid
  readonly bonuses: Readonly<Record<string, string>>
  readonly onBonus: (id: CombatantId, bonus: string) => void
}

/** One row: the cells in the order of the columns. */
function Row({ f, active, held, grid, props, grip }: { readonly f: Fighter, readonly active: boolean, readonly held: boolean, readonly grid: Grid, readonly props: OrderProps, readonly grip: ReactNode }) {
  const { t } = useI18n();
  const { fight, isDm, send, disabled, picked, onPick, rowTools, onRead, bonuses, onBonus } = props;
  const canRoll = fight.turn === null && f.initiative === null && (isDm || f.mine);
  const [asked, setAsked] = useState(false);
  const own = !isDm && f.mine && f.character !== null && fight.turn !== null;
  if (asked && (active || !own)) setAsked(false);
  const opened = own && (active || asked) ? props.turnPanel?.(f, active ? undefined : () => setAsked(false)) : null;
  if (opened) {
    return (
      <li className={cn('fighter opened border-b border-border last:border-b-0', active && 'active')} aria-current={active ? 'step' : undefined}>
        {opened}
      </li>
    );
  }
  if (!isDm) {
    const rolling = fight.turn === null;
    return (
      <PlayerRow
        fighter={f}
        active={active}
        making={rolling && f.mine}
        roomy={rolling}
        onOpen={own && props.turnPanel ? () => setAsked(true) : undefined}
        colour={active ? turnColour(f.arms, 'var(--card)') : undefined}
        initiative={
          rolling && f.mine ? (
            // Over the button that opens the states, which covers the row.
            <span className="relative z-1 shrink-0">
              <InitiativeField key={`${f.id}:${f.initiative ?? ''}`} fight={fight} fighter={f} send={send} disabled={disabled} />
            </span>
          ) : (
            <span className={cn('shrink-0 text-right font-serif text-[1.375rem] font-semibold tabular-nums', rolling ? 'w-20' : 'w-7')}>
              <span className="sr-only">{t('fight.initiative')} </span>
              {f.initiative ?? '—'}
            </span>
          )
        }
        roll={
          canRoll && (
            <Btn size="sm" variant="outline" className="relative z-1" aria-label={t('fight.rollOf', { name: f.name })} disabled={disabled} onClick={() => send('setInitiative', { combat: fight.id, combatant: f.id, roll: rollArgs(f, undefined) })}>
              {t('fight.roll')}
            </Btn>
          )
        }
      />
    );
  }
  return (
    <li
      data-held={held || undefined}
      className={cn('fighter gap-y-0 border-b border-l-8 border-b-border bg-card py-2 last:border-b-0', ROW, active ? 'active' : 'border-l-transparent', f.reveal === 'hidden' && !active && 'bg-sunken')}
      style={{ ...templates(grid), ...(active ? turnColour(f.arms, 'var(--card)') : {}) }}
      aria-current={active ? 'step' : undefined}
    >
      {grip}
      {onPick && (
        <input
          type="checkbox"
          className="size-5 min-h-0 shrink-0 accent-primary"
          aria-label={t('fight.pick', { name: f.name })}
          checked={picked?.has(f.id) ?? false}
          onChange={(e) => onPick(f.id, e.target.checked)}
        />
      )}
      <InitiativeField key={`${f.id}:${f.initiative ?? ''}`} fight={fight} fighter={f} send={send} disabled={disabled} />
      <span className="flex min-w-0 flex-wrap items-center gap-2 font-medium">
        {f.arms && <Mark arms={f.arms} />}
        {onRead && (f.character === null || f.npc) ? (
          <button type="button" className="read inline-flex min-h-11 items-center gap-1.5 border-0 bg-transparent p-0 text-left font-medium text-foreground underline decoration-muted-foreground/50 underline-offset-4" aria-label={t('stat.open', { name: f.name })} onClick={() => onRead(f.id)}>
            {f.name}
            <BookOpen className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </button>
        ) : (
          f.name
        )}
        {f.reveal === 'hidden' && <Badge tone="pending">{t('fight.hidden')}</Badge>}
        <Vitals fighter={f} />
      </span>
      {(grid.bonus || grid.roll || grid.tools) && (
        <span className={cn(ACTIONS, 'mt-1 @min-[40rem]:mt-0')}>
          {grid.bonus && (
            <span className={canRoll && f.character === null ? '' : CELL}>
              {canRoll && f.character === null && (
                <label className="m-0 flex flex-row items-center gap-2 text-sm text-muted-foreground">
                  <span className="@min-[40rem]:sr-only">{t('fight.bonus')}</span>
                  <input
                    type="number"
                    className={cn(NUMBER_FIELD, 'w-16 px-2')}
                    aria-label={t('fight.bonusOf', { name: f.name })}
                    min={-50}
                    max={50}
                    value={bonuses[f.id] ?? String(f.bonus ?? 0)}
                    onChange={(e) => onBonus(f.id, e.target.value)}
                  />
                </label>
              )}
            </span>
          )}
          {grid.roll && (
            <span className={canRoll ? '' : CELL}>
              {canRoll && (
                <Btn size="sm" variant="outline" className="w-full" aria-label={t('fight.rollOf', { name: f.name })} disabled={disabled} onClick={() => send('setInitiative', { combat: fight.id, combatant: f.id, roll: rollArgs(f, bonuses[f.id]) })}>
                  {t('fight.roll')}
                </Btn>
              )}
            </span>
          )}
          {grid.tools && <DmTools fight={fight} fighter={f} send={send} disabled={disabled} extra={rowTools?.(f)} />}
        </span>
      )}
    </li>
  );
}

const WRITING = 'input:not([type=checkbox]), select, textarea, dialog *';

/** Who plays after the turn, in the order the viewer sees; null when there is no other. */
function after(fight: Fight): Fighter | null {
  const at = fight.fighters.findIndex((f) => f.id === fight.turn);
  const next = fight.fighters[(at + 1) % fight.fighters.length];
  return at < 0 || !next || next.id === fight.turn ? null : next;
}

/** Brings the row of the turn in sight as the turn passes, unless the person is writing somewhere on the page. */
function useFollowTurn(turn: Fight['turn']): void {
  const last = useRef(turn);
  useEffect(() => {
    if (last.current === turn) return;
    last.current = turn;
    if (document.activeElement?.matches(WRITING)) return;
    const row = document.querySelector('.fighter.active');
    // A row opened on what can be done is read from its top.
    row?.scrollIntoView({ block: row.classList.contains('opened') ? 'start' : 'nearest', behavior: motionOff() ? 'instant' : 'smooth' });
  }, [turn]);
}

/** The order; the DM drags a row, or picks it up from the keyboard, to settle it. */
function Order(props: OrderProps) {
  const { t } = useI18n();
  const { fight, onMove, grid } = props;
  useFollowTurn(fight.turn);
  const [said, setSaid] = useState('');
  const byId = new Map(fight.fighters.map((f) => [f.id, f]));
  const { list, order, held, handleProps } = useReorder<CombatantId>({
    ids: fight.fighters.map((f) => f.id),
    onMove: (id, before) => onMove?.(id, before) ?? Promise.resolve(),
    announce: (step, id, position) => setSaid(t(STEPS[step], { name: byId.get(id)?.name ?? '', n: position + 1, total: fight.fighters.length })),
  });
  return (
    <>
      <ol ref={list} className="reorder relative m-0 list-none p-0">
        {order.map((id) => {
          const f = byId.get(id);
          if (!f) return null;
          const grip = grid.sortable ? <Grip name={f.name} held={held === f.id} disabled={props.disabled || order.length < 2} {...handleProps(f.id)} /> : null;
          return <Row key={f.id} f={f} active={f.id === fight.turn} held={held === f.id} grid={grid} props={props} grip={grip} />;
        })}
      </ol>
      {grid.sortable && (
        <>
          <p id="reorder-help" className="sr-only">{t('fight.reorderHelp')}</p>
          <p className="sr-only" aria-live="polite">{said}</p>
        </>
      )}
    </>
  );
}

function Grip({ name, held, ...props }: { readonly name: string, readonly held: boolean } & ComponentProps<'button'>) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      aria-label={t('fight.reorder', { name })}
      aria-describedby="reorder-help"
      aria-pressed={held}
      className="grip inline-flex size-11 min-h-0 shrink-0 touch-none cursor-grab items-center justify-center rounded-md border border-transparent bg-transparent p-0 text-muted-foreground select-none hover:bg-secondary active:cursor-grabbing disabled:pointer-events-none disabled:opacity-40 aria-pressed:bg-secondary aria-pressed:text-foreground"
      {...props}
    >
      <GripVertical className="size-5" aria-hidden />
    </button>
  );
}

const LABEL = 'text-xs font-medium tracking-wide text-muted-foreground uppercase';

/** The names of the columns; above the boxes, all or none. */
function Head({ grid, fight, picked, onPickAll }: {
  readonly grid: Grid
  readonly fight: Fight
  readonly picked: ReadonlySet<CombatantId> | undefined
  readonly onPickAll: ((combatants: readonly CombatantId[]) => void) | undefined
}) {
  const { t } = useI18n();
  const ids = fight.fighters.map((f) => f.id);
  const count = ids.filter((id) => picked?.has(id)).length;
  return (
    <div className={cn('head rounded-t-lg border-b border-l-8 border-b-border border-l-transparent bg-sunken py-2', ROW)} style={templates(grid)}>
      {grid.sortable && <span aria-hidden />}
      {grid.pickable && (
        <input
          type="checkbox"
          className="size-5 min-h-0 shrink-0 accent-primary"
          aria-label={t('fight.pickAll')}
          title={t('fight.pickAll')}
          checked={ids.length > 0 && count === ids.length}
          ref={(el) => { if (el) el.indeterminate = count > 0 && count < ids.length; }}
          onChange={(e) => onPickAll?.(e.target.checked ? ids : [])}
        />
      )}
      <span className={cn(LABEL, 'w-20 text-center')}>{t('fight.initiative')}</span>
      <span className={LABEL}>{t('fight.combatant')}</span>
      {grid.bonus && <span className={cn(CELL, LABEL)}>{t('fight.bonus')}</span>}
      {grid.roll && <span className={CELL} />}
      {grid.tools && <span className={CELL} />}
    </div>
  );
}

export function CombatPanel(props: Props) {
  const { fight, isDm, send, disabled, onMove, picked, onPick, onPickAll, removed } = props;
  const { t } = useI18n();
  const [bonuses, setBonuses] = useState<Readonly<Record<string, string>>>({});
  const current = fight.fighters.find((f) => f.id === fight.turn);
  const mine = isDm ? null : myTurn(fight);
  const next = mine ? after(fight) : null;
  const rolling = fight.turn === null;
  const grid: Grid = {
    sortable: isDm && onMove !== undefined,
    pickable: isDm && onPick !== undefined,
    bonus: isDm && rolling,
    roll: rolling && (isDm || fight.fighters.some((f) => f.mine && f.initiative === null)),
    tools: isDm,
  };
  // Rolls for those picked, or for everyone who has no initiative yet.
  const toRoll = fight.fighters.filter((f) => (picked && picked.size > 0 ? picked.has(f.id) : f.initiative === null));
  const rollMany = (): void => toRoll.forEach((f) => send('setInitiative', { combat: fight.id, combatant: f.id, roll: rollArgs(f, bonuses[f.id]) }));
  return (
    <div className={cn('fight flex flex-col gap-4', !isDm && 'w-full max-w-3xl')}>
      {fight.name && <p className="fight-name m-0 font-serif text-xl font-semibold wrap-break-word text-muted-foreground">{fight.name}</p>}
      <div className="fight-head flex flex-wrap items-center justify-between gap-3">
        {rolling ? (
          <h2 className="m-0 font-serif text-3xl leading-tight font-semibold">{t('fight.rolling')}</h2>
        ) : !isDm ? (
          // One line whoever plays, so that the order stays where it is as the turn passes. One's own turn is said by the row that opens.
          <div className="flex min-w-0 flex-1 items-baseline justify-between gap-4">
            <h2 className="m-0 shrink-0 font-serif text-xl font-semibold">{t('fight.round', { n: fight.round })}</h2>
            {!mine && <p className="m-0 min-w-0 truncate text-sm text-muted-foreground">{t('fight.turnOf', { name: current?.name ?? t('fight.someone') })}</p>}
          </div>
        ) : (
          <div className="flex min-w-0 flex-1 basis-52 items-center gap-4">
            <h2 className="m-0 flex min-h-14 min-w-20 flex-col items-center justify-center rounded-md border border-border bg-card px-4 py-1">
              <span className="font-sans text-xs font-normal text-muted-foreground">{t('fight.roundLabel')}</span>{' '}
              <span className="font-serif text-2xl leading-tight font-semibold tabular-nums">{fight.round}</span>
            </h2>
            <p className="m-0 min-w-0 font-serif text-xl leading-tight font-semibold wrap-break-word">{t('fight.turnOf', { name: current?.name ?? t('fight.someone') })}</p>
          </div>
        )}
        {isDm && (
          <div className="flex flex-wrap items-center gap-2">
            {rolling && (
              <Btn variant="outline" disabled={disabled || toRoll.length === 0} onClick={rollMany}>
                {t(picked && picked.size > 0 ? 'fight.rollPicked' : 'fight.rollRest', { n: toRoll.length })}
              </Btn>
            )}
            <EndFight fight={fight} send={send} disabled={disabled} removed={removed} />
            {rolling ? (
              <BeginFight fight={fight} send={send} disabled={disabled === true || fight.fighters.length === 0} />
            ) : (
              <Btn variant="primary" className="min-[52rem]:min-h-14 min-[52rem]:px-6 min-[52rem]:text-lg" disabled={disabled || fight.fighters.length === 0} onClick={() => send('nextTurn', { combat: fight.id, from: fight.turn })}>
                {t('fight.next')} <ChevronRight className="size-5" aria-hidden />
              </Btn>
            )}
          </div>
        )}
      </div>
      {rolling && fight.fighters.some((f) => f.mine) && <p className="m-0 text-sm text-muted-foreground">{t('fight.typeTotal')}</p>}
      <Panel className="@container">
        {fight.fighters.length === 0 ? (
          <p className="m-0 p-4 text-muted-foreground">{t('fight.empty')}</p>
        ) : (
          <>
            {isDm && <Head grid={grid} fight={fight} picked={picked} onPickAll={onPickAll} />}
            <Order {...props} grid={grid} bonuses={bonuses} onBonus={(id, b) => setBonuses((now) => ({ ...now, [id]: b }))} />
          </>
        )}
      </Panel>
      {mine && (
        <div className="turn-foot flex items-center justify-between gap-3 border-border bg-card">
          <span className="min-w-0 font-semibold wrap-break-word">{next && t('turn.then', { name: next.name })}</span>
          <Btn variant="primary" disabled={disabled} onClick={() => send('endMyTurn', { combat: fight.id, from: mine.id })}>
            {t('fight.endMyTurn')}
          </Btn>
        </div>
      )}
    </div>
  );
}
