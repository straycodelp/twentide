// A monster of the fight, read: its stat block, or what was typed for it when no pack has one.
import type { Combat, CombatantId } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { useContent } from '../shared/content-context.ts';
import { StatBlock, Facts } from '../shared/StatBlock.tsx';
import { Overlay } from '../ui/kit.tsx';

function Typed({ ac, maxHp, known }: { readonly ac: number | null, readonly maxHp: number | null, readonly known: boolean }) {
  const { t } = useI18n();
  const lines = [
    ...(ac === null ? [] : [{ key: 'ac', label: t('fight.ac'), value: String(ac) }]),
    ...(maxHp === null ? [] : [{ key: 'hp', label: t('fight.hp'), value: String(maxHp) }]),
  ];
  return (
    <div className="flex flex-col gap-3">
      <Facts lines={lines} />
      <p className="m-0 text-muted-foreground">{t(known ? 'stat.gone' : 'stat.typed')}</p>
    </div>
  );
}

export function MonsterRead({ combat, id, onClose }: { readonly combat: Combat, readonly id: CombatantId | null, readonly onClose: () => void }) {
  const { entry } = useContent();
  const monster = id === null ? undefined : combat.combatants[id];
  if (monster?.kind !== 'monster') return null;
  const found = monster.monster !== null && entry(monster.monster)?.kind === 'monster';
  return (
    <Overlay open onClose={onClose} title={monster.name} reading>
      {found && monster.monster !== null ? <StatBlock id={monster.monster} /> : <Typed ac={monster.ac} maxHp={monster.maxHp} known={monster.monster !== null} />}
    </Overlay>
  );
}
