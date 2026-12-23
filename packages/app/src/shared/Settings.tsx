import type { ReactNode } from 'react';
import { LOCALES, UNITS, useI18n, type Locale } from '../i18n/index.ts';
import { MODES, MOTIONS, SIZES, useAppearance } from '../theme/appearance.tsx';
import { THEME_IDS } from '../theme/themes.ts';
import { PageHeader, Panel, PanelHeader, Segmented } from '../ui/kit.tsx';
import { useContent } from './content-context.ts';

/** The program's own window opens no other page: there the licences are in the program's folder. */
const LICENCES_SERVED = typeof location !== 'undefined' && location.protocol.startsWith('http');

/** What a device chooses for itself: the language, the units of distance and how the screens look. */
export function Settings({ children }: { readonly children?: ReactNode }) {
  const { locale, setLocale, unit, setUnit, t } = useI18n();
  const { appearance, set } = useAppearance();
  const { attribution } = useContent();
  return (
    <section className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader title={t('dm.tab.settings')} />
      {children}
      <Panel className="flex flex-col gap-5 p-5">
        <Choice label={t('common.language')} value={locale} options={Object.keys(LOCALES) as Locale[]} name={(l) => l.toUpperCase()} onChange={setLocale} />
        <Choice label={t('common.units')} value={unit} options={UNITS} name={(u) => t(u === 'ft' ? 'common.unitFeet' : 'common.unitMetres')} onChange={setUnit} hint={t('common.unitsHint')} />
      </Panel>
      <Panel>
        <PanelHeader title={t('appearance.title')} />
        <div className="flex flex-col gap-5 p-5">
          <Choice label={t('appearance.theme')} value={appearance.theme} options={THEME_IDS} name={(id) => t(`theme.${id}`)} onChange={(theme) => set({ theme })} />
          <Choice label={t('appearance.mode')} value={appearance.mode} options={MODES} name={(id) => t(`mode.${id}`)} onChange={(mode) => set({ mode })} />
          <Choice label={t('appearance.size')} value={appearance.size} options={SIZES} name={(id) => t(`textSize.${id}`)} onChange={(size) => set({ size })} />
          <Choice label={t('appearance.motion')} value={appearance.motion} options={MOTIONS} name={(id) => t(`motion.${id}`)} onChange={(motion) => set({ motion })} hint={t('appearance.hint')} />
        </div>
      </Panel>
      <Panel>
        <PanelHeader title={t('credits.title')} />
        <div className="flex flex-col gap-3 p-5 text-sm leading-relaxed text-muted-foreground">
          <p className="m-0">{t('credits.program')}</p>
          <p className="m-0">{t('credits.version', { version: __APP_VERSION__ })}</p>
          {attribution.map((line) => (
            <p key={line} className="m-0 whitespace-pre-line wrap-anywhere">{line}</p>
          ))}
          {LICENCES_SERVED && (
            <a href="licenses.md" target="_blank" rel="noreferrer" className="self-start underline">
              {t('credits.libraries')}
            </a>
          )}
        </div>
      </Panel>
    </section>
  );
}

interface ChoiceProps<T extends string> {
  readonly label: string
  readonly value: T
  readonly options: readonly T[]
  readonly name: (option: T) => string
  readonly onChange: (option: T) => void
  readonly hint?: string
}

function Choice<T extends string>({ label, value, options, name, onChange, hint }: ChoiceProps<T>) {
  return (
    <div className="flex flex-col items-start gap-1.5">
      <span className="text-sm font-semibold">{label}</span>
      <Segmented label={label} value={value} options={options.map((id) => ({ id, label: name(id) }))} onChange={onChange} />
      {hint && <p className="m-0 text-sm text-muted-foreground">{hint}</p>}
    </div>
  );
}
