// Conditions put on the combatants picked in the order, or taken from them: characters and monsters alike.
import { Check } from 'lucide-react';
import type { Combat, DmView } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { useContent } from '../shared/content-context.ts';
import { cn } from '../ui/cn.ts';
import { Btn } from '../ui/kit.tsx';
import { Popover } from '../ui/Popover.tsx';
import type { Run } from './desk.ts';
import type { Picked } from './Targets.tsx';

/** The conditions a target has now, with the id they are stored under. */
function heldBy(view: DmView, combat: Combat, { target }: Picked): readonly string[] {
  if ('character' in target) return Object.keys(view.state.characters[target.character]?.conditions ?? {});
  const c = combat.combatants[target.combatant];
  return c?.kind === 'monster' ? Object.keys(c.conditions) : [];
}

export function TargetConditions({ view, combat, targets, run }: { readonly view: DmView, readonly combat: Combat, readonly targets: readonly Picked[], readonly run: Run }) {
  const { t, locale } = useI18n();
  const { idsOfKind, nameOf, rules } = useContent();
  // Exhaustion is a level of its own, not a condition to add.
  const all = idsOfKind('condition').filter((id) => !id.endsWith('/exhaustion'));
  const held = targets.map((p) => ({ ...p, held: heldBy(view, combat, p) }));
  const storedIn = (ids: readonly string[], condition: string): string | undefined => ids.find((id) => rules.resolve(id) === condition);
  /** On all of them it is taken away; otherwise it is put on those without it. One command each, so each can be taken back. */
  const toggle = async (condition: string, on: boolean): Promise<void> => {
    for (const p of held) {
      const stored = storedIn(p.held, condition);
      if (on === (stored === undefined)) continue;
      const whose = 'character' in p.target ? { character: p.target.character } : { combat: combat.id, combatant: p.target.combatant };
      await run(on ? 'removeCondition' : 'addCondition', { ...whose, condition: stored ?? condition });
    }
  };
  return (
    <Popover
      title={t('fight.condition')}
      align="end"
      trigger={({ toggle: open }) => (
        <Btn variant="outline" onClick={open}>
          {t('fight.condition')}
        </Btn>
      )}
    >
      {() => (
        <div className="flex flex-col gap-2">
          <p className="m-0 text-sm text-muted-foreground">{t('fight.conditionOn', { names: targets.map((p) => p.name).join(', ') })}</p>
          <div className="grid grid-cols-2 gap-1">
            {all.map((id) => {
              const on = held.every((p) => storedIn(p.held, id) !== undefined);
              return (
                <button key={id} type="button" aria-pressed={on} className={cn('flex min-h-11 items-center justify-between gap-1 rounded-md border-0 px-2 text-left text-sm font-normal text-foreground hover:bg-secondary', on ? 'bg-secondary font-semibold' : 'bg-transparent')} onClick={() => void toggle(id, on)}>
                  {nameOf(id, locale)}
                  {on && <Check className="size-4 shrink-0 text-success" aria-hidden />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </Popover>
  );
}
