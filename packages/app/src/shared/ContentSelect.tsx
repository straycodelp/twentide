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
  const { idsOfKind, nameOf } = useContent();
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      {allowNone && <option value="">{t('common.none')}</option>}
      {idsOfKind(kind).map((id) => (
        <option key={id} value={id}>
          {nameOf(id, locale)}
        </option>
      ))}
    </select>
  );
}
