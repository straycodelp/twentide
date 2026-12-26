// Damage, healing and conditions of the combatants picked in the order, each with its own amount: one event, one command, one undo.
import { useState } from 'react';
import { concentrationDue, type Combat, type CombatantId, type CreatureRef, type DmView } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { SaveDialog } from '../shared/Concentration.tsx';
import { Btn, Overlay, Panel, PanelHeader } from '../ui/kit.tsx';
import type { Run } from './desk.ts';
import { TargetConditions } from './TargetConditions.tsx';
import { NUMBER_FIELD } from '../ui/field.ts';

const MAX_AMOUNT = 100_000;

export interface Picked {
  readonly id: CombatantId
  readonly name: string
  readonly target: CreatureRef
}

/** The picked combatants of the fight, in the order, as the command names them. */
export function pickedTargets(view: DmView, combat: Combat, picked: ReadonlySet<CombatantId>): Picked[] {
  return combat.order.flatMap((id): Picked[] => {
    const c = combat.combatants[id];
    if (!c || !picked.has(id)) return [];
    if (c.kind === 'character') return [{ id, name: view.state.characters[c.character]?.name ?? '?', target: { character: c.character } }];
    return [{ id, name: c.name, target: { combatant: id } }];
  });
}

/** A whole amount of at most `MAX_AMOUNT`; null for what is empty or not one. */
export function amountOf(text: string): number | null {
  if (text.trim() === '') return null;
  const n = Number(text);
  return Number.isInteger(n) && n >= 0 && n <= MAX_AMOUNT ? n : null;
}

export function Targets({ view, combat, picked, run, beside, onDone }: {
  readonly view: DmView
  readonly combat: Combat
  readonly picked: ReadonlySet<CombatantId>
  readonly run: Run
  /** There is room beside the order; without it the amounts open in a dialog, from a button that stays in sight. */
  readonly beside: boolean
  readonly onDone: () => void
}) {
  const { t } = useI18n();
  const [same, setSame] = useState('');
  const [own, setOwn] = useState<Readonly<Record<string, string>>>({});
  const [open, setOpen] = useState(false);
  const [due, setDue] = useState<readonly { readonly character: string, readonly name: string, readonly dc: number }[]>([]);
  const [saving, setSaving] = useState<{ readonly character: string, readonly dc: number } | null>(null);
  const saver = saving === null ? undefined : view.state.characters[saving.character];
  const targets = pickedTargets(view, combat, picked);
  const [halved, setHalved] = useState<ReadonlySet<CombatantId>>(new Set());
  const base = amountOf(same);
  /** What stands for a creature with no amount of its own: the common one, or half of it rounded down. */
  const commonOf = (id: CombatantId): string => (halved.has(id) && base !== null ? String(Math.floor(base / 2)) : same);
  const amounts = targets.map((p) => ({ ...p, amount: amountOf(own[p.id] || commonOf(p.id)) }));
  const ready = amounts.length > 0 && amounts.every((a) => a.amount !== null);

  const send = async (type: 'damageTargets' | 'healTargets'): Promise<void> => {
    if (!ready) return;
    const list = amounts.map((a) => ({ target: a.target, amount: a.amount ?? 0 }));
    // Concentration is read on the state before the damage.
    const saves = type === 'damageTargets' ? concentrationDue(view.state, list) : [];
    const sent = await run(type, { combat: combat.id, targets: list });
    if (!sent) return;
    setDue(saves.map((s) => ({ character: s.character, name: view.state.characters[s.character]?.name ?? '?', dc: s.dc })));
    setSame('');
    setOwn({});
    setHalved(new Set());
    onDone();
  };

  // The dialog goes with what it was for: neither amounts to give nor saves to make.
  const inDialog = !beside && (targets.length > 0 || due.length > 0);
  if (open && !inDialog) setOpen(false);

  const hint = <p className="m-0 text-muted-foreground">{t('fight.pickTargets')}</p>;
  const amountsForm = (
    <div className="flex flex-col gap-3">
      {due.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-1 rounded-md border border-border bg-sunken p-3 text-sm" role="status">
          {due.map((d) => (
            <li key={d.character} className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 flex-1">{t('fight.concentrationDue', { name: d.name, dc: d.dc })}</span>
              <Btn size="sm" variant="outline" onClick={() => setSaving({ character: d.character, dc: d.dc })}>
                {t('conc.save')}
              </Btn>
            </li>
          ))}
        </ul>
      )}
      {targets.length === 0 ? (
        beside && hint
      ) : (
        <>
          <label className="m-0 flex flex-col gap-1 text-sm text-muted-foreground">
            {t('fight.sameAmount')}
            <input ref={(field) => void (!beside && field?.setAttribute('autofocus', ''))} className={`${NUMBER_FIELD} w-28`} type="number" min={0} max={MAX_AMOUNT} value={same} onChange={(e) => setSame(e.target.value)} />
          </label>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {targets.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2">
                <span className="min-w-0 flex-1 wrap-break-word">{p.name}</span>
                <Btn
                  size="sm"
                  variant={halved.has(p.id) ? 'primary' : 'outline'}
                  className="min-h-11 px-3 text-lg"
                  aria-pressed={halved.has(p.id)}
                  aria-label={t('fight.halfFor', { name: p.name })}
                  title={t('fight.half')}
                  onClick={() => setHalved(new Set(halved.has(p.id) ? [...halved].filter((x) => x !== p.id) : [...halved, p.id]))}
                >
                  ½
                </Btn>
                <input
                  className={`${NUMBER_FIELD} w-20`}
                  type="number"
                  min={0}
                  max={MAX_AMOUNT}
                  aria-label={t('fight.amountOf', { name: p.name })}
                  placeholder={commonOf(p.id)}
                  value={own[p.id] ?? ''}
                  onChange={(e) => setOwn({ ...own, [p.id]: e.target.value })}
                />
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Btn variant="danger" disabled={!ready} onClick={() => void send('damageTargets')}>
              {t('fight.damage')}
            </Btn>
            <Btn variant="success" disabled={!ready} onClick={() => void send('healTargets')}>
              {t('fight.heal')}
            </Btn>
            <TargetConditions view={view} combat={combat} targets={targets} run={run} />
          </div>
        </>
      )}
    </div>
  );
  const save = saving && saver && (
    <SaveDialog
      character={saver}
      dc={saving.dc}
      send={(type, args) => void run(type, args)}
      onClose={() => {
        setDue(due.filter((d) => d.character !== saving.character));
        setSaving(null);
      }}
    />
  );
  if (inDialog) {
    return (
      <>
        <div className="fight-foot flex rounded-lg border border-border bg-popover p-2 shadow-2xl shadow-black/40">
          <Btn variant="outline" className="flex-1" onClick={() => setOpen(true)}>
            {targets.length > 0 ? t('fight.targetsPicked', { n: targets.length }) : t('fight.targets')}
          </Btn>
        </div>
        <Overlay open={open} onClose={() => setOpen(false)} title={t('fight.targets')}>
          {amountsForm}
        </Overlay>
        {save}
      </>
    );
  }
  return (
    <Panel>
      <PanelHeader title={t('fight.targets')} />
      <div className="p-4">{beside ? amountsForm : hint}</div>
      {save}
    </Panel>
  );
}
