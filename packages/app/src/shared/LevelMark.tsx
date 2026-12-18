import { useI18n } from '../i18n/index.ts';

/** A spell's level at the start of its row, in a column of its own. */
export function LevelMark({ level }: { readonly level: number }) {
  const { t } = useI18n();
  return (
    <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-md bg-sunken font-serif font-semibold text-muted-foreground tabular-nums">
      <span aria-hidden>{level === 0 ? t('spells.cantripShort') : level}</span>
      <span className="sr-only">{level === 0 ? t('spells.cantrip') : t('spells.level', { level: String(level) })}</span>
    </span>
  );
}
