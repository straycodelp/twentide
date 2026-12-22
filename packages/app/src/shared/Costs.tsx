// What using a feature takes from its counters, and what is left of them.
import { usesLeft, type Character, type Cost } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { resourceName } from './class-numbers.tsx';
import { useContent } from './content-context.ts';

export function Costs({ character, costs }: { readonly character: Character, readonly costs: readonly Cost[] }) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  if (costs.length === 0) return <p className="m-0 text-sm text-muted-foreground">{t('use.noCost')}</p>;
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0 text-sm text-muted-foreground">
      {costs.map(({ resource, amount }) => (
        <li key={resource.id}>{t('use.cost', { n: amount, pool: resourceName(t, (id) => nameOf(id, locale), resource), left: usesLeft(character, resource) })}</li>
      ))}
    </ul>
  );
}
