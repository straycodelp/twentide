// Damage and healing of the combatants picked in the order, each with its own amount: one event, one command, one undo.
import { useState } from 'react';
import { concentrationDue, type Combat, type CombatantId, type CreatureRef, type DmView } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { Btn, Panel, PanelHeader } from '../ui/kit.tsx';
import type { Run } from './desk.ts';

const MAX_AMOUNT = 100_000;
const FIELD = 'h-11 min-w-0 rounded-md border border-border bg-background px-3 text-foreground tabular-nums';

interface Picked {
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

export function Targets({ view, combat, picked, run, onDone }: {
  readonly view: DmView
  readonly combat: Combat
  readonly picked: ReadonlySet<CombatantId>
  readonly run: Run
  readonly onDone: () => void
}) {
  const { t } = useI18n();
  const [same, setSame] = useState('');
  const [own, setOwn] = useState<Readonly<Record<string, string>>>({});
  const [due, setDue] = useState<readonly { readonly name: string, readonly dc: number }[]>([]);
  const targets = pickedTargets(view, combat, picked);
  const amounts = targets.map((p) => ({ ...p, amount: amountOf(own[p.id] ?? same) }));
  const ready = amounts.length > 0 && amounts.every((a) => a.amount !== null);

  const send = async (type: 'damageTargets' | 'healTargets'): Promise<void> => {
    if (!ready) return;
    const list = amounts.map((a) => ({ target: a.target, amount: a.amount ?? 0 }));
    // Concentration is read on the state before the damage.
    const saves = type === 'damageTargets' ? concentrationDue(view.state, list) : [];
    const sent = await run(type, { combat: combat.id, targets: list });
    if (!sent) return;
    setDue(saves.map((s) => ({ name: view.state.characters[s.character]?.name ?? '?', dc: s.dc })));
    setSame('');
    setOwn({});
    onDone();
  };

  return (
    <Panel>
      <PanelHeader title={t('fight.targets')} />
      <div className="flex flex-col gap-3 p-4">
        {due.length > 0 && (
          <ul className="m-0 flex list-none flex-col gap-1 rounded-md border border-border bg-sunken p-3 text-sm" role="status">
            {due.map((d) => (
              <li key={d.name}>{t('fight.concentrationDue', { name: d.name, dc: d.dc })}</li>
            ))}
          </ul>
        )}
        {targets.length === 0 ? (
          <p className="m-0 text-muted-foreground">{t('fight.pickTargets')}</p>
        ) : (
          <>
            <label className="m-0 flex flex-col gap-1 text-sm text-muted-foreground">
              {t('fight.sameAmount')}
              <input className={`${FIELD} w-28`} type="number" min={0} max={MAX_AMOUNT} value={same} onChange={(e) => setSame(e.target.value)} />
            </label>
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {targets.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-2">
                  <span className="min-w-0 flex-1 break-words">{p.name}</span>
                  <input
                    className={`${FIELD} w-24`}
                    type="number"
                    min={0}
                    max={MAX_AMOUNT}
                    aria-label={t('fight.amountOf', { name: p.name })}
                    placeholder={same}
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
            </div>
          </>
        )}
      </div>
    </Panel>
  );
}
