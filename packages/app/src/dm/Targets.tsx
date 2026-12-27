// Damage, healing and conditions of the combatants picked in the order, each with its own amount: one event, one command, one undo.
import { useState } from 'react';
import { concentrationDue, type Combat, type CombatantId, type CreatureRef, type DmView } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { useContent } from '../shared/content-context.ts';
import { SaveDialog } from '../shared/Concentration.tsx';
import { Btn, Overlay, Panel, PanelHeader } from '../ui/kit.tsx';
import { amountOf, NO_PARTS, partsFor, takenOf, type TypedPart } from './damage-amounts.ts';
import { defencesOf, strikesOf, type Strike } from './damage-facts.ts';
import { DamageParts, StrikePick } from './DamageParts.tsx';
import type { Run } from './desk.ts';
import { TargetConditions } from './TargetConditions.tsx';
import { TargetRow } from './TargetRow.tsx';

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

export function Targets({ view, combat, picked, run, beside, onDone }: {
  readonly view: DmView
  readonly combat: Combat
  readonly picked: ReadonlySet<CombatantId>
  readonly run: Run
  /** There is room beside the order; without it the amounts open in a dialog, from a button that stays in sight. */
  readonly beside: boolean
  readonly onDone: () => void
}) {
  const { t, locale, unit, distance } = useI18n();
  const content = useContent();
  const say = { t, locale, unit, distance };
  const [parts, setParts] = useState<readonly TypedPart[]>(NO_PARTS);
  /** The attack in use, of the turn it was picked in. */
  const [used, setUsed] = useState<string | null>(null);
  const [turn, setTurn] = useState(combat.turn);
  const [own, setOwn] = useState<Readonly<Record<string, string>>>({});
  const [open, setOpen] = useState(false);
  const [due, setDue] = useState<readonly { readonly character: string, readonly name: string, readonly dc: number }[]>([]);
  const [saving, setSaving] = useState<{ readonly character: string, readonly dc: number } | null>(null);
  const saver = saving === null ? undefined : view.state.characters[saving.character];
  const targets = pickedTargets(view, combat, picked);
  const [halved, setHalved] = useState<ReadonlySet<CombatantId>>(new Set());
  const acting = combat.turn === null ? undefined : combat.combatants[combat.turn];
  const attacker = acting?.kind === 'monster' && acting.monster !== null ? { name: acting.name, strikes: strikesOf(content, acting.monster, say) } : null;
  const typed = parts.some((p) => p.type !== null);
  const rows = targets.flatMap((p) => {
    const combatant = combat.combatants[p.id];
    if (!combatant) return [];
    const defences = defencesOf(content, view, combatant, say);
    return [{ ...p, defences, taken: takenOf(parts, defences, halved.has(p.id)) }];
  });
  const amounts = rows.map((p) => ({ target: p.target, amount: own[p.id] ? amountOf(own[p.id] ?? '') : p.taken.common }));
  const ready = amounts.length > 0 && amounts.every((a) => a.amount !== null);

  const send = async (type: 'damageTargets' | 'healTargets'): Promise<void> => {
    if (!ready) return;
    const list = amounts.map((a) => ({ target: a.target, amount: a.amount ?? 0 }));
    // Concentration is read on the state before the damage.
    const saves = type === 'damageTargets' ? concentrationDue(view.state, list) : [];
    const sent = await run(type, { combat: combat.id, targets: list });
    if (!sent) return;
    setDue(saves.map((s) => ({ character: s.character, name: view.state.characters[s.character]?.name ?? '?', dc: s.dc })));
    // The attack stays: a monster often makes it again.
    setParts(parts.map((p) => ({ ...p, amount: '' })));
    setOwn({});
    setHalved(new Set());
    onDone();
  };

  // Another's turn is another's damage: its types go, an amount with none stays.
  if (turn !== combat.turn) {
    setTurn(combat.turn);
    setUsed(null);
    if (typed) setParts(NO_PARTS);
  }
  const use = (strike: Strike | null): void => {
    setUsed(strike?.key ?? null);
    setParts(partsFor(strike?.types ?? [], parts));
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
          {attacker && attacker.strikes.length > 0 && <StrikePick of={attacker.name} strikes={attacker.strikes} used={used} onUse={use} />}
          <DamageParts parts={parts} onChange={setParts} autoFocus={!beside} />
          <div className="border-t border-border pt-3">
            <span className="text-sm text-muted-foreground">{t('fight.each')}</span>
            <ul className="m-0 flex list-none flex-col p-0">
              {rows.map((p) => (
                <TargetRow
                  key={p.id}
                  name={p.name}
                  taken={p.taken}
                  defences={p.defences}
                  half={halved.has(p.id)}
                  onHalf={() => setHalved(new Set(halved.has(p.id) ? [...halved].filter((x) => x !== p.id) : [...halved, p.id]))}
                  own={own[p.id] ?? ''}
                  onOwn={(text) => setOwn({ ...own, [p.id]: text })}
                />
              ))}
            </ul>
          </div>
          <div className="flex flex-wrap gap-2">
            <Btn variant="danger" disabled={!ready} onClick={() => void send('damageTargets')}>
              {t('fight.damage')}
            </Btn>
            {/* The amounts are those the defenses leave: they would heal too little. */}
            <span className="inline-flex" title={typed ? t('fight.healNeedsNoType') : undefined}>
              <Btn variant="success" disabled={!ready || typed} onClick={() => void send('healTargets')}>
                {t('fight.heal')}
              </Btn>
            </span>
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
