import { LOCALES, useI18n, UNITS, type Locale, type Unit } from '../i18n/index.ts';

export function LanguagePicker() {
  const { locale, setLocale, unit, setUnit, t } = useI18n();
  return (
    <span className="language">
      <label>
        <span className="visually-hidden">{t('common.language')}</span>
        <select value={locale} onChange={(e) => setLocale(e.target.value as Locale)}>
          {Object.keys(LOCALES).map((l) => (
            <option key={l} value={l}>
              {l.toUpperCase()}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span className="visually-hidden">{t('common.units')}</span>
        <select value={unit} onChange={(e) => setUnit(e.target.value as Unit)}>
          {UNITS.map((u) => (
            <option key={u} value={u}>
              {t(u === 'ft' ? 'common.unitFeet' : 'common.unitMetres')}
            </option>
          ))}
        </select>
      </label>
    </span>
  );
}
