// Using a feature: the mode to put on, what it costs, and who it is on.
import { useState, type ReactNode } from 'react';
import { changeOf, costOf, modesOn, usesLeft, type Character, type DerivedSheet, type ModesFacts } from '@twentide/core';
import type { Content } from '../content.ts';
import { useI18n } from '../i18n/index.ts';
import { effectId } from '../ids.ts';
import { cn } from '../ui/cn.ts';
import { Btn, Overlay, Stepper, Switch, Warning } from '../ui/kit.tsx';
import { CastFeature } from './CastFeature.tsx';
import { useContent } from './content-context.ts';
import { Costs } from './Costs.tsx';
import { EffectFields, MAX_ROUNDS, whole, type Lasts } from './EffectFields.tsx';
import type { Party } from './EffectsPanel.tsx';
import { MakeItems } from './MakeItems.tsx';
import type { Send } from './Play.tsx';
import { RichText } from './RichText.tsx';
import { levelsOf, recoveryOf, type Recovery } from './slot-recovery.ts';
import { castWithUse } from './spell-sources.ts';

interface Context {
  readonly character: Character
  readonly sheet: DerivedSheet
  readonly send: Send
  readonly disabled: boolean | undefined
  readonly party: readonly Party[]
  /** The fight the author sees, null when none. */
  readonly combat: string | null
}

/** A feature has something to use when it has modes, makes items or takes something from a counter. */
const usable = (content: Content, character: Character, sheet: DerivedSheet, feature: string): boolean =>
  content.rules.modes(feature) !== null || content.rules.makes(feature) !== null || costOf(character, sheet, feature).length > 0;

/** The button of each usable entry, and the dialog it opens: the casting, when a use only casts a spell, or the items it makes. */
export function useFeatureUse({ sheet, send, ...rest }: Omit<Context, 'sheet' | 'send'> & { readonly sheet: DerivedSheet | null, readonly send: Send | undefined }): {
  readonly use: ((feature: string) => ReactNode) | undefined
  readonly dialog: ReactNode
} {
  const { t, locale } = useI18n();
  const content = useContent();
  const [open, setOpen] = useState<string | null>(null);
  if (!sheet || !send) return { use: undefined, dialog: null };
  const castOf = (feature: string) => castWithUse(rest.character, sheet, content.rules.modes(feature), feature);
  const use = (feature: string): ReactNode => {
    if (!usable(content, rest.character, sheet, feature)) return null;
    const casts = castOf(feature) !== null;
    const makes = content.rules.makes(feature) !== null;
    return (
      <Btn size="sm" variant={casts ? 'accent' : 'outline'} disabled={rest.disabled} aria-label={t(casts ? 'cast.withFeature' : makes ? 'make.title' : 'use.title', { feature: content.nameOf(feature, locale) })} onClick={() => setOpen(feature)}>
        {t(casts ? 'cast.button' : makes ? 'make.button' : 'use.button')}
      </Btn>
    );
  };
  const making = open === null ? null : content.rules.makes(open);
  if (open !== null && making) {
    const { character, disabled } = rest;
    return { use, dialog: <MakeItems key={open} character={character} sheet={sheet} send={send} disabled={disabled} feature={open} facts={making} onDone={() => setOpen(null)} /> };
  }
  const casting = open === null ? null : castOf(open);
  if (open !== null && casting) return { use, dialog: <CastFeature key={open} {...rest} {...casting} feature={open} sheet={sheet} send={send} onDone={() => setOpen(null)} /> };
  const dialog = open !== null && (
    <Overlay open onClose={() => setOpen(null)} title={t('use.title', { feature: content.nameOf(open, locale) })}>
      <UseFeature key={open} {...rest} sheet={sheet} send={send} feature={open} onDone={() => setOpen(null)} />
    </Overlay>
  );
  return { use, dialog };
}

/** The modes of the feature this character has on, on anyone the viewer knows of. */
function onNow(content: Content, character: Character, party: readonly Party[], feature: string) {
  const known = party.flatMap((p) => (p.effects ? [[p.id, { id: p.id, effects: p.effects }] as const] : []));
  return modesOn({ characters: { ...Object.fromEntries(known), [character.id]: character } }, content.rules, character.id, feature);
}

/** Whether being in effect changes a number of the sheet, so that it is put on unless said otherwise. */
function changesSheet(content: Content, character: Character, feature: string): boolean {
  const effect = { source: { kind: 'entry' as const, entry: feature }, cause: { character: character.id }, addedBy: '', group: 'probe', concentration: null, duration: null, lasts: 'removed' as const, ends: null };
  const bare = content.derive({ ...character, effects: {} });
  const lit = content.derive({ ...character, effects: { probe: effect } });
  return JSON.stringify(bare) !== JSON.stringify(lit);
}

function SlotRecovery({ recovery: { budget, spent }, slots, onSlots }: { readonly recovery: Recovery, readonly slots: Readonly<Record<number, number>>, readonly onSlots: (slots: Readonly<Record<number, number>>) => void }) {
  const { t } = useI18n();
  const left = budget - levelsOf(slots);
  if (spent.length === 0) return <p className="m-0 text-base">{t('use.noSlotsSpent')}</p>;
  return (
    <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
      <legend className="mb-1 p-0 text-sm font-semibold text-foreground">{t('use.slots', { n: budget })}</legend>
      {spent.map(({ level, count }) => {
        const n = slots[level] ?? 0;
        return (
          <div key={level} className="flex items-center justify-between gap-3">
            <span>
              {t('sheet.slotLevel', { level: String(level) })} <span className="text-sm text-muted-foreground">{t('use.slotsSpent', { n: count })}</span>
            </span>
            <Stepper label={t('sheet.slotLevel', { level: String(level) })} value={n} max={Math.min(count, n + Math.floor(left / level))} onChange={(next) => onSlots({ ...slots, [level]: next })} />
          </div>
        );
      })}
      <p className="m-0 text-sm text-muted-foreground" role="status">{t('use.slotsLeft', { n: left })}</p>
    </fieldset>
  );
}

function UseFeature({ character, sheet, feature, send, disabled, party, combat, onDone }: Context & { readonly feature: string, readonly onDone: () => void }) {
  const { t, locale } = useI18n();
  const content = useContent();
  const { nameOf, descOf } = content;
  const facts: ModesFacts | null = content.rules.modes(feature);
  const on = onNow(content, character, party, feature);
  const offered = new Set(content.idsOfKind('option'));
  const options = (facts?.options ?? []).filter((id) => offered.has(id));
  const [pick, setPick] = useState(() => options.find((id) => !on.some((m) => m.option === id)) ?? options[0] ?? null);
  const [free, setFree] = useState(false);
  const [keep, setKeep] = useState(false);
  const [withEffect, setWithEffect] = useState(() => facts !== null || changesSheet(content, character, feature));
  const [targets, setTargets] = useState<readonly string[]>([character.id]);
  const [rounds, setRounds] = useState(() => String(facts?.duration?.rounds ?? ''));
  const [lasts, setLasts] = useState<Lasts>(facts?.lasts ?? 'longRest');

  const others = new Set(on.filter((m) => m.option !== pick).map((m) => m.effect.group)).size;
  const full = facts !== null && others >= facts.max;
  const change = facts && pick !== null ? changeOf(facts, sheet, on, pick, keep) : null;
  // With several modes allowed and all taken, one is ended by hand first.
  const blocked = facts !== null && change === null;
  const costs = change === null || change.due ? costOf(character, sheet, feature) : [];
  const short = !free && costs.some((c) => usesLeft(character, c.resource) < c.amount);
  const duration = whole(rounds, 1, MAX_ROUNDS, null);
  const effects = facts !== null || withEffect;
  const recovery = recoveryOf(character, sheet, feature);
  const [slots, setSlots] = useState<Readonly<Record<number, number>>>({});
  const chosen = levelsOf(slots);
  const valid =
    (recovery === null || (chosen > 0 && chosen <= recovery.budget)) &&
    (facts === null || pick !== null) && !blocked && !short && (rounds === '' || duration !== null) && (!effects || targets.length > 0) && (effects || costs.length > 0);

  const act = (): void => {
    send('useFeature', {
      character: character.id,
      feature,
      option: facts === null ? null : pick,
      effect: effects
        ? {
            targets: Object.fromEntries(targets.map((id) => [id, effectId()])),
            duration: duration === null ? null : { rounds: duration, at: facts?.duration?.at ?? 'start' },
            lasts,
          }
        : null,
      pay: !free,
      keep,
      combat,
    });
    // One command for each slot, so each can be taken back by itself.
    for (const [level, n] of Object.entries(slots)) for (let i = 0; i < n; i++) send('restoreSlot', { character: character.id, level: Number(level) });
    onDone();
  };

  const text = pick === null ? descOf(feature, locale) : descOf(pick, locale);
  return (
    <div className="mx-auto flex max-w-md flex-col gap-4">
      {facts !== null && (
        <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
          <legend className="mb-1 p-0 text-sm font-semibold text-foreground">{t('use.mode')}</legend>
          {options.map((id) => (
            <label key={id} className={cn('m-0 flex min-h-12 cursor-pointer flex-row items-center gap-3 rounded-md border px-3 text-base', id === pick ? 'border-primary bg-primary/10' : 'border-border')}>
              <input type="radio" className="size-5 min-h-0 accent-primary" name={`mode-${feature}`} checked={id === pick} onChange={() => setPick(id)} />
              <span className="flex-1">{nameOf(id, locale)}</span>
              {on.some((m) => m.option === id) && <span className="text-sm text-muted-foreground">{t('use.on')}</span>}
            </label>
          ))}
        </fieldset>
      )}
      {recovery && <SlotRecovery recovery={recovery} slots={slots} onSlots={setSlots} />}
      <Costs character={character} costs={costs} />
      {costs.length > 0 && <Switch checked={free} onChange={setFree} label={t('use.free')} />}
      {(full || keep) && <Switch checked={keep} onChange={setKeep} label={t('use.keep')} />}
      {blocked && <Warning>{t('reason.modesFull')}</Warning>}
      {short && <Warning>{t('use.short')}</Warning>}
      {facts === null && recovery === null && <Switch checked={withEffect} onChange={setWithEffect} label={t('use.effect')} />}
      {effects && <EffectFields party={party} targets={targets} onTargets={setTargets} rounds={rounds} onRounds={setRounds} lasts={lasts} onLasts={setLasts} />}
      {text && <RichText text={text} className="text-sm text-muted-foreground" />}
      <Btn variant="primary" className="min-h-14 text-lg" disabled={disabled || !valid} onClick={act}>
        {t('use.button')}
      </Btn>
    </div>
  );
}
