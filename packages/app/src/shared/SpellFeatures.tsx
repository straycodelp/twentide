// The features used in the casting of a spell (Metamagic): each ticked with its cost.
import { useState } from 'react';
import { costOf, usesLeft, type Character, type DerivedSheet } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { Switch } from '../ui/kit.tsx';
import { resourceName } from './class-numbers.tsx';
import { useContent } from './content-context.ts';

export function useSpellFeatures(character: Character, sheet: DerivedSheet) {
  const { rules } = useContent();
  const [picked, setPicked] = useState<Readonly<Record<string, boolean>>>({});
  const offered = [...new Set([...sheet.features, ...sheet.traits, ...sheet.feats])]
    .filter((id) => rules.withSpell(id))
    .map((id) => ({ id, costs: costOf(character, sheet, id) }));
  const chosen = offered.flatMap(({ id }) => (id in picked ? [{ feature: id, pay: picked[id] === true }] : []));
  /** Whether the paid ones, with a use of `counter` that pays for the spell, take more than is left. */
  const short = (counter: string | null): boolean => {
    const costs = offered.flatMap((f) => (picked[f.id] === true ? f.costs : []));
    return sheet.resources.some((r) => {
      const amount = costs.reduce((sum, c) => sum + (c.resource.id === r.id ? c.amount : 0), r.id === counter ? 1 : 0);
      return amount > 0 && usesLeft(character, r) < amount;
    });
  };
  const toggle = (id: string): void => {
    const { [id]: was, ...rest } = picked;
    setPicked(was === undefined ? { ...picked, [id]: true } : rest);
  };
  const setPaid = (id: string, pay: boolean): void => setPicked({ ...picked, [id]: pay });
  return { offered, picked, chosen, short, toggle, setPaid };
}

export function SpellFeatures({ character, beside }: { readonly character: Character, readonly beside: ReturnType<typeof useSpellFeatures> }) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const { offered, picked, toggle, setPaid } = beside;
  if (offered.length === 0) return null;
  return (
    <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
      <legend className="mb-1 p-0 text-sm font-semibold text-foreground">{t('cast.with')}</legend>
      {offered.map(({ id, costs }) => (
        <div key={id} className="rounded-md border border-border px-3 py-1">
          <label className="m-0 flex min-h-11 cursor-pointer flex-row items-center gap-3 text-base">
            <input type="checkbox" className="size-5 min-h-0 accent-primary" checked={id in picked} onChange={() => toggle(id)} />
            <span className="flex-1">{nameOf(id, locale)}</span>
          </label>
          {costs.map(({ resource, amount }) => (
            <p key={resource.id} className="m-0 pl-8 text-sm text-muted-foreground">
              {t('use.cost', { n: amount, pool: resourceName(t, (x) => nameOf(x, locale), resource), left: usesLeft(character, resource) })}
            </p>
          ))}
          {id in picked && costs.length > 0 && <Switch checked={picked[id] === false} onChange={(free) => setPaid(id, !free)} label={t('use.free')} />}
        </div>
      ))}
    </fieldset>
  );
}
