import { useI18n } from '../i18n/index.ts';
import { useContent } from './content-context.ts';

/** One entry of a kind, by name. */
export function ContentSelect({ kind, value, onChange, allowNone = false }: {
  readonly kind: string
  readonly value: string
  readonly onChange: (id: string) => void
  readonly allowNone?: boolean
}) {
  const { t, locale } = useI18n();
  const { idsOfKind, nameOf, rules } = useContent();
  const live = rules.resolve(value) ?? value;
  const ids = idsOfKind(kind);
  // What no pack has any more is shown as it is: the first entry would pass for the one chosen.
  const missing = live !== '' && !ids.includes(live);
  return (
    <select value={live} onChange={(e) => onChange(e.target.value)}>
      {allowNone && <option value="">{t('common.none')}</option>}
      {missing && (
        <option value={live} disabled>
          {t('common.missing', { id: live })}
        </option>
      )}
      {ids.map((id) => (
        <option key={id} value={id}>
          {nameOf(id, locale)}
        </option>
      ))}
    </select>
  );
}
