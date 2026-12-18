// What is still to choose on a character: the to-do list after a level. While the sheet is edited, the choices already
// made are listed too, to change them.
import { useState } from 'react';
import type { Character, ChoiceSheet, DerivedSheet } from '@twentide/core';
import { useI18n, type MessageKey } from '../../i18n/index.ts';
import { Btn, Overlay, Panel, PanelHeader } from '../../ui/kit.tsx';
import { useContent } from '../content-context.ts';
import type { Send } from '../Play.tsx';
import { useRepairMode } from '../repair-context.ts';
import { ChoiceDialog } from './ChoiceDialog.tsx';
import { ImprovementDialog, storedImprovements } from './ImprovementDialog.tsx';
import { withoutAt } from './picks.ts';
import { SubclassDialog } from './SubclassDialog.tsx';
import { useOptionText } from './useOptionText.ts';

interface Props {
  readonly character: Character
  readonly sheet: DerivedSheet
  readonly send: Send
  readonly disabled?: boolean | undefined
  readonly edit: boolean
}

type Open = { readonly kind: 'choice', readonly key: string } | { readonly kind: 'subclass', readonly cls: string } | { readonly kind: 'improvement' };

interface Row {
  readonly id: string
  readonly title: string
  readonly detail: string
  readonly action: string
  readonly act: () => void
}

export function Choices({ character, sheet, send, disabled, edit }: Props) {
  const { t } = useI18n();
  const [open, setOpen] = useState<Open | null>(null);
  const rows = useRows({ character, sheet, send, disabled, edit }, setOpen);
  const close = (): void => setOpen(null);
  const choice = open?.kind === 'choice' ? sheet.choices.find((c) => c.key === open.key) : undefined;
  const title = useTitle(open, choice);
  return (
    <>
      {rows.length > 0 && (
        <Panel className="choices">
          <PanelHeader title={t('choose.title')} />
          <ul className="m-0 list-none p-0">
            {rows.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 border-b border-border px-4 py-2 last:border-b-0">
                <span className="min-w-0">
                  <span className="block font-medium">{r.title}</span>
                  <span className="block text-sm text-muted-foreground">{r.detail}</span>
                </span>
                <Btn size="sm" variant="outline" disabled={disabled} aria-label={`${r.action}: ${r.title}`} onClick={r.act}>
                  {r.action}
                </Btn>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <Overlay open={open !== null} onClose={close} title={title}>
        {choice && (
          <ChoiceDialog
            key={choice.key}
            choice={choice}
            disabled={disabled}
            onSave={(value) => {
              send('chooseFeature', { character: character.id, key: choice.key, value });
              close();
            }}
          />
        )}
        {open?.kind === 'subclass' && (
          <SubclassDialog
            cls={open.cls}
            disabled={disabled}
            onPick={(subclass) => {
              send('correct', { character: character.id, field: 'subclass', class: open.cls, subclass });
              close();
            }}
          />
        )}
        {open?.kind === 'improvement' && <ImprovementDialog character={character} sheet={sheet} send={send} disabled={disabled} onDone={close} />}
      </Overlay>
    </>
  );
}

/** A choice by what offers it and what it gives: "Rogue: skills". A rule of the game is not named. */
function useChoiceTitle(): (choice: ChoiceSheet) => string {
  const { t, locale } = useI18n();
  const { nameOf, spell } = useContent();
  return (c) => {
    // Cantrips and levelled spells come from the same entry: the level tells the two rows apart.
    const levels = c.grants === 'spell' ? new Set(c.options.map((o) => (o.entry === null ? null : (spell(o.entry)?.level ?? null)))) : null;
    const level = levels?.size === 1 ? [...levels][0] : null;
    const what =
      level === 0 ? t('choose.cantrips') : typeof level === 'number' ? t('choose.spellsOfLevel', { level }) : t(`choose.grant.${c.grants}` as MessageKey);
    const gives = `${what}${c.value === null ? '' : ` +${c.value}`}`;
    return c.source.includes(':rule/') ? `${gives.charAt(0).toLocaleUpperCase(locale)}${gives.slice(1)}` : `${nameOf(c.source, locale)}: ${gives}`;
  };
}

function useTitle(open: Open | null, choice: ChoiceSheet | undefined): string {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const titleOf = useChoiceTitle();
  if (open?.kind === 'subclass') return `${nameOf(open.cls, locale)}: ${t('choose.subclass')}`;
  if (open?.kind === 'improvement') return t('choose.improvement');
  return choice ? titleOf(choice) : t('choose.title');
}

function useRows({ character, sheet, send, edit }: Props, setOpen: (open: Open) => void): readonly Row[] {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const titleOf = useChoiceTitle();
  const text = useOptionText();
  const mode = useRepairMode();

  const subclasses: Row[] = sheet.subclassDue.map((cls) => ({
    id: `subclass:${cls}`,
    title: `${nameOf(cls, locale)}: ${t('choose.subclass')}`,
    detail: t('choose.left', { count: 1 }),
    action: t(mode === 'ask' ? 'choose.ask' : 'choose.pick'),
    act: () => setOpen({ kind: 'subclass', cls }),
  }));

  const choices: Row[] = sheet.choices
    .filter((c) => c.options.length > 0 && (edit || c.remaining > 0))
    .map((c) => {
      const picked = c.selected.map((value) => text(c.options.find((o) => o.value === value) ?? { value, entry: null }, c.grants).label);
      return {
        id: c.key,
        title: titleOf(c),
        detail: [picked.join(', '), c.remaining > 0 ? t('choose.left', { count: c.remaining }) : ''].filter(Boolean).join(' · '),
        action: t(c.remaining > 0 ? 'choose.pick' : 'choose.change'),
        act: () => setOpen({ kind: 'choice', key: c.key }),
      };
    });

  const left = sheet.improvements.available - sheet.improvements.used;
  const improvement: Row[] = left > 0 ? [{ id: 'improvement', title: t('choose.improvement'), detail: t('choose.left', { count: left }), action: t('choose.pick'), act: () => setOpen({ kind: 'improvement' }) }] : [];

  const stored = storedImprovements(character);
  const takeBack = (key: 'asi' | 'feats', list: readonly unknown[], at: number, name: string): Row => ({
    id: `${key}:${at}`,
    title: t('choose.improvement'),
    detail: name,
    action: t('choose.remove', { name }),
    act: () => send('chooseFeature', { character: character.id, key, value: withoutAt(list, at) }),
  });
  const made: Row[] = edit
    ? [
        ...stored.asi.map((slot, i) => takeBack('asi', stored.asi, i, slot.map((a) => `${t(`ability.${a}` as MessageKey)} +${slot.length === 1 ? 2 : 1}`).join(', '))),
        ...stored.feats.map((id, i) => takeBack('feats', stored.feats, i, nameOf(id, locale))),
      ]
    : [];

  return [...subclasses, ...choices, ...improvement, ...made];
}
