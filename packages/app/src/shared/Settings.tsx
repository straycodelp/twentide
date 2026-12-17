import { LOCALES, UNITS, useI18n, type Locale, type Unit } from '../i18n/index.ts';

/** What a device chooses for itself: the language and the units of distance. */
export function Settings() {
  const { locale, setLocale, unit, setUnit, t } = useI18n();
  return (
    <section>
      <h2>{t('common.settings')}</h2>
      <div className="card">
        <label>
          {t('common.language')}
          <select value={locale} onChange={(e) => setLocale(e.target.value as Locale)}>
            {Object.keys(LOCALES).map((l) => (
              <option key={l} value={l}>
                {l.toUpperCase()}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('common.units')}
          <select value={unit} onChange={(e) => setUnit(e.target.value as Unit)}>
            {UNITS.map((u) => (
              <option key={u} value={u}>
                {t(u === 'ft' ? 'common.unitFeet' : 'common.unitMetres')}
              </option>
            ))}
          </select>
        </label>
        <p className="muted small">{t('common.unitsHint')}</p>
      </div>
    </section>
  );
}
