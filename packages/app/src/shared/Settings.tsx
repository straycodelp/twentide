import { LOCALES, UNITS, useI18n, type Locale, type Unit } from '../i18n/index.ts';
import { MODES, MOTIONS, SIZES, useAppearance } from '../theme/appearance.tsx';
import { THEME_IDS } from '../theme/themes.ts';

/** What a device chooses for itself: the language, the units of distance and how the screens look. */
export function Settings() {
  const { locale, setLocale, unit, setUnit, t } = useI18n();
  const { appearance, set } = useAppearance();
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
      <div className="card">
        <h3>{t('appearance.title')}</h3>
        <Choice label={t('appearance.theme')} value={appearance.theme} options={THEME_IDS} name={(id) => t(`theme.${id}`)} onChange={(theme) => set({ theme })} />
        <Choice label={t('appearance.mode')} value={appearance.mode} options={MODES} name={(id) => t(`mode.${id}`)} onChange={(mode) => set({ mode })} />
        <Choice label={t('appearance.size')} value={appearance.size} options={SIZES} name={(id) => t(`textSize.${id}`)} onChange={(size) => set({ size })} />
        <Choice label={t('appearance.motion')} value={appearance.motion} options={MOTIONS} name={(id) => t(`motion.${id}`)} onChange={(motion) => set({ motion })} />
        <p className="muted small">{t('appearance.hint')}</p>
      </div>
    </section>
  );
}

interface ChoiceProps<T extends string> {
  readonly label: string
  readonly value: T
  readonly options: readonly T[]
  readonly name: (option: T) => string
  readonly onChange: (option: T) => void
}

function Choice<T extends string>({ label, value, options, name, onChange }: ChoiceProps<T>) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o} value={o}>
            {name(o)}
          </option>
        ))}
      </select>
    </label>
  );
}
