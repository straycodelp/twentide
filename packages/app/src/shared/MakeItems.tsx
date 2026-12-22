// The items a feature makes: how many of each, and what pays for them.
import { useState } from 'react';
import { costOf, usesLeft, type Character, type DerivedSheet, type MakesFacts } from '@twentide/core';
import { itemId } from '../ids.ts';
import { useI18n } from '../i18n/index.ts';
import { Btn, Overlay, Stepper, Switch } from '../ui/kit.tsx';
import { Costs } from './Costs.tsx';
import { useContent } from './content-context.ts';
import { PayWays, slotWays, type Way } from './PayWays.tsx';
import type { Send } from './Play.tsx';
import { RichText } from './RichText.tsx';

/** With nothing to pay, how many can be made at once. */
const MAX_FREE = 20;
const USE = 'use';

export function MakeItems({ character, sheet, feature, facts, send, disabled, onDone }: {
  readonly character: Character
  readonly sheet: DerivedSheet
  readonly feature: string
  readonly facts: MakesFacts
  readonly send: Send
  readonly disabled: boolean | undefined
  readonly onDone: () => void
}) {
  const { t, locale } = useI18n();
  const { nameOf, descOf, idsOfKind } = useContent();
  const [counts, setCounts] = useState<Readonly<Record<string, number>>>({});
  const [pick, setPick] = useState('');
  const [free, setFree] = useState(false);

  const offered = new Set(idsOfKind('item'));
  const items = facts.items.filter((id) => offered.has(id));
  const costs = costOf(character, sheet, feature);
  const payable = Math.min(MAX_FREE, ...costs.map((c) => Math.floor(usesLeft(character, c.resource) / c.amount)));
  const slots = facts.slot === null ? [] : slotWays(character, sheet, facts.slot, t);
  const ways: Way[] = [...(payable > 0 || slots.length === 0 ? [{ key: USE, label: t('make.withUses'), pay: { use: true } }] : []), ...slots];
  const way = ways.find((w) => w.key === pick) ?? ways[0];
  const bySlot = !free && way !== undefined && way.key !== USE;
  const max = free ? MAX_FREE : bySlot ? 1 : payable;
  const total = items.reduce((sum, id) => sum + (counts[id] ?? 0), 0);
  const valid = total > 0 && total <= max;

  /** Another way to pay allows another number: what was counted starts over. */
  const repay = (change: () => void): void => {
    change();
    setCounts({});
  };

  const act = (): void => {
    const made = items.flatMap((item) => ((counts[item] ?? 0) > 0 ? [[itemId(), { item, quantity: counts[item] }] as const] : []));
    send('makeItems', { character: character.id, feature, items: Object.fromEntries(made), pay: free ? null : (way?.pay ?? { use: true }) });
    onDone();
  };

  return (
    <Overlay open onClose={onDone} title={t('make.title', { feature: nameOf(feature, locale) })}>
      <div className="mx-auto flex max-w-md flex-col gap-4">
        {(ways.length > 1 || bySlot) && !free && <PayWays name={feature} title={t('make.pay')} ways={ways} picked={way?.key} onPick={(key) => repay(() => setPick(key))} />}
        {!bySlot && !free && <Costs character={character} costs={costs.map((c) => ({ ...c, amount: c.amount * Math.max(1, total) }))} />}
        {costs.length > 0 && <Switch checked={free} onChange={(on) => repay(() => setFree(on))} label={t('use.free')} />}
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {items.map((id) => {
            const count = counts[id] ?? 0;
            const text = descOf(id, locale);
            return (
              <li key={id} className="rounded-md border border-border p-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="min-w-0 font-medium">{nameOf(id, locale)}</span>
                  <Stepper label={nameOf(id, locale)} value={count} max={Math.max(count, count + max - total)} onChange={(n) => setCounts({ ...counts, [id]: n })} />
                </div>
                {text && <RichText text={text} className="mt-2 text-sm text-muted-foreground" />}
              </li>
            );
          })}
        </ul>
        <p className="m-0 text-sm text-muted-foreground">{t(facts.lasts === 'shortRest' ? 'make.untilShort' : 'make.untilLong')}</p>
        <Btn variant="primary" className="min-h-14 text-lg" disabled={disabled || !valid} onClick={act}>
          {t('make.button')}
        </Btn>
      </div>
    </Overlay>
  );
}
