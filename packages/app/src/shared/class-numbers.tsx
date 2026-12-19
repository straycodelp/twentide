// The numbers a class and its features give: names of counters, dice, difficulty classes and costs.
import type { DerivedSheet, ResourceSheet } from '@twentide/core';
import { useI18n, type Translate } from '../i18n/index.ts';
import { SectionTitle } from '../ui/kit.tsx';
import { slugText } from './outcome.ts';

/** A counter by its name: the entry it belongs to, or what the class counts. */
export function resourceName(t: Translate, nameOf: (id: string) => string, resource: Pick<ResourceSheet, 'id' | 'kind' | 'entry'>): string {
  if (resource.entry !== undefined) return nameOf(resource.entry);
  const name = slugText(t, 'resource', resource.kind);
  return name === resource.kind ? nameOf(resource.id.replace(/^reserve:/, '')) : name;
}

/** Sneak attack dice, a martial arts die, a save DC: what is looked up in the middle of a turn. */
export function ClassNumbers({ sheet }: { readonly sheet: DerivedSheet }) {
  const { t } = useI18n();
  if (sheet.facts.length === 0 && sheet.critRange >= 20) return null;
  const value = (kind: string, params: Readonly<Record<string, string | number>>): string => {
    if (kind === 'bardicDie') return `d${params['die']}`;
    if (kind === 'rageDamage') return `+${params['n']}`;
    return String(params['dice'] ?? params['dc'] ?? params['cr'] ?? params['levels'] ?? params['feet'] ?? '');
  };
  return (
    <div>
      <SectionTitle>{t('play.classNumbers')}</SectionTitle>
      <dl className="m-0 grid grid-cols-2 gap-2 sm:grid-cols-3">
        {sheet.facts.map((f) => (
          <Figure key={f.kind} label={slugText(t, 'fact', f.kind)} value={value(f.kind, f.params)} />
        ))}
        {sheet.critRange < 20 && <Figure label={t('fact.critRange')} value={`${sheet.critRange}–20`} />}
      </dl>
    </div>
  );
}

function Figure({ label, value }: { readonly label: string, readonly value: string }) {
  return (
    <div className="flex min-h-20 flex-col justify-between gap-1 rounded-lg border border-border bg-sunken px-3 py-2">
      <dt className="text-sm leading-tight text-muted-foreground">{label}</dt>
      <dd className="m-0 font-serif text-2xl leading-none font-semibold tabular-nums">{value}</dd>
    </div>
  );
}
