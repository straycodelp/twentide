import { LOCALES, useI18n, type Locale } from '../i18n/index.ts';

/** The language alone: what a first screen needs. */
export function LanguagePicker() {
  const { locale, setLocale, t } = useI18n();
  return (
    <label className="language">
      <span className="visually-hidden">{t('common.language')}</span>
      <select value={locale} onChange={(e) => setLocale(e.target.value as Locale)}>
        {Object.keys(LOCALES).map((l) => (
          <option key={l} value={l}>
            {l.toUpperCase()}
          </option>
        ))}
      </select>
    </label>
  );
}
