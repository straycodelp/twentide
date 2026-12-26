// A monster of the fight: its name, armor class and hit points, and its conditions.
import { useState } from 'react';
import { Pencil, X } from 'lucide-react';
import type { Combat, Combatant, CombatantId, MonsterRevealSetting } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { useContent } from '../shared/content-context.ts';
import { Badge, Btn, IconBtn } from '../ui/kit.tsx';
import { Popover } from '../ui/Popover.tsx';
import type { Run } from './desk.ts';
import { typedNumber } from './AddMonster.tsx';
import { NUMBER_FIELD } from '../ui/field.ts';

const LABEL = 'm-0 flex flex-col gap-1 text-sm text-muted-foreground';
const MAX_AC = 1000;
const MAX_HP = 100_000;

type Monster = Extract<Combatant, { kind: 'monster' }>;

function Numbers({ combat, id, monster, run, close }: { readonly combat: Combat, readonly id: CombatantId, readonly monster: Monster, readonly run: Run, readonly close: () => void }) {
  const { t } = useI18n();
  const [name, setName] = useState(monster.name);
  const [ac, setAc] = useState(monster.ac === null ? '' : String(monster.ac));
  const [hp, setHp] = useState(monster.maxHp === null ? '' : String(monster.maxHp));
  const armor = typedNumber(ac, 0, MAX_AC);
  const points = typedNumber(hp, 1, MAX_HP);
  const valid = name.trim() !== '' && armor !== undefined && points !== undefined;
  const changed = name.trim() !== monster.name || armor !== monster.ac || points !== monster.maxHp;
  const save = async (): Promise<void> => {
    if (!valid || !changed) return;
    const sent = await run('setMonster', {
      combat: combat.id,
      combatant: id,
      ...(name.trim() !== monster.name ? { name: name.trim() } : {}),
      ...(armor !== monster.ac ? { ac: armor } : {}),
      ...(points !== monster.maxHp ? { maxHp: points } : {}),
    });
    if (sent) close();
  };
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <label className={LABEL}>
        {t('fight.monsterName')}
        <input className={NUMBER_FIELD} value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="flex gap-3">
        <label className={LABEL}>
          {t('fight.ac')}
          <input className={`${NUMBER_FIELD} w-24`} type="number" min={0} max={MAX_AC} value={ac} onChange={(e) => setAc(e.target.value)} />
        </label>
        <label className={LABEL}>
          {t('fight.hp')}
          <input className={`${NUMBER_FIELD} w-28`} type="number" min={1} max={MAX_HP} value={hp} onChange={(e) => setHp(e.target.value)} />
        </label>
      </div>
      <Btn type="submit" variant="primary" className="self-start" disabled={!valid || !changed}>
        {t('common.save')}
      </Btn>
    </form>
  );
}

const REVEALS: readonly MonsterRevealSetting[] = ['hidden', 'name', 'band'];

/** What players see of a combatant; it takes effect at once. `bandless`: its hit points are not known. */
export function Reveal({ combat, id, reveal, bandless, run }: { readonly combat: Combat, readonly id: CombatantId, readonly reveal: Combatant['reveal'], readonly bandless: boolean, readonly run: Run }) {
  const { t } = useI18n();
  // 'full' has no choice here yet: a monster set to it shows as the band until it does.
  const shown = reveal === 'full' ? 'band' : reveal;
  return (
    <label className={LABEL}>
      {t('fight.reveal')}
      <select className={NUMBER_FIELD} value={shown} onChange={(e) => void run('revealMonster', { combat: combat.id, combatant: id, reveal: e.target.value })}>
        {REVEALS.map((level) => (
          <option key={level} value={level}>
            {t(`fight.reveal.${level}`)}
          </option>
        ))}
      </select>
      {shown === 'band' && bandless && <span className="text-pending">{t('fight.bandNeedsHp')}</span>}
    </label>
  );
}

function Conditions({ combat, id, monster, run }: { readonly combat: Combat, readonly id: CombatantId, readonly monster: Monster, readonly run: Run }) {
  const { t, locale } = useI18n();
  const { idsOfKind, nameOf, rules } = useContent();
  const held = Object.keys(monster.conditions);
  const on = new Set(held.map((c) => rules.resolve(c)));
  // Exhaustion is a level a monster has none of.
  const free = idsOfKind('condition').filter((c) => !c.endsWith('/exhaustion') && !on.has(c));
  const at = { combat: combat.id, combatant: id };
  return (
    <div className="flex flex-col gap-2">
      <h3 className="m-0 text-sm font-semibold text-muted-foreground">{t('play.conditions')}</h3>
      <div className="flex flex-wrap gap-1.5">
        {held.length === 0 && <span className="text-sm text-muted-foreground">{t('party.none')}</span>}
        {held.map((c) => (
          <Badge key={c} tone="accent">
            {nameOf(c, locale)}
            <IconBtn label={t('play.removeCondition', { name: nameOf(c, locale) })} className="size-6 min-h-0" onClick={() => void run('removeCondition', { ...at, condition: c })}>
              <X className="size-3.5" aria-hidden />
            </IconBtn>
          </Badge>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-1">
        {free.map((c) => (
          <button
            key={c}
            type="button"
            className="min-h-11 rounded-md border-0 bg-transparent px-2 text-left text-sm font-normal text-foreground hover:bg-secondary"
            onClick={() => void run('addCondition', { ...at, condition: c })}
          >
            {nameOf(c, locale)}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The button at the end of a monster's row, and the panel it opens. */
export function MonsterEdit({ combat, id, run }: { readonly combat: Combat, readonly id: CombatantId, readonly run: Run }) {
  const { t } = useI18n();
  const monster = combat.combatants[id];
  if (monster?.kind !== 'monster') return null;
  return (
    <Popover
      title={monster.name}
      align="end"
      trigger={({ toggle }) => (
        <IconBtn label={t('fight.editMonster', { name: monster.name })} onClick={toggle}>
          <Pencil className="size-5" aria-hidden />
        </IconBtn>
      )}
    >
      {(close) => (
        <div className="flex flex-col gap-4">
          <Numbers key={`${monster.name}:${monster.ac}:${monster.maxHp}`} combat={combat} id={id} monster={monster} run={run} close={close} />
          <Reveal combat={combat} id={id} reveal={monster.reveal} bandless={monster.maxHp === null} run={run} />
          <Conditions combat={combat} id={id} monster={monster} run={run} />
        </div>
      )}
    </Popover>
  );
}
