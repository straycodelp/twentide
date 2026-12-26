// An entry of the packs to read: its facts line by line, then its text.
import { useI18n } from '../i18n/index.ts';
import { cn } from '../ui/cn.ts';
import { Btn } from '../ui/kit.tsx';
import { useContent } from './content-context.ts';
import { factsOf } from './entry-facts.ts';
import { RichText } from './RichText.tsx';
import { StatBlock } from './StatBlock.tsx';

export function EntryRead({ id, onSee, className }: {
  readonly id: string
  /** Opens another entry named here; without it, those are left out. */
  readonly onSee?: ((id: string) => void) | undefined
  readonly className?: string
}) {
  const { t, locale, unit, distance } = useI18n();
  const content = useContent();
  if (content.entry(id)?.kind === 'monster') {
    return (
      <div className={cn('text-sm', className)}>
        <StatBlock id={id} />
      </div>
    );
  }
  const { lines, parts, links } = factsOf(content, id, { t, locale, unit, distance });
  return (
    <div className={cn('flex flex-col gap-3 text-sm', className)}>
      {lines.length > 0 && (
        <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          {lines.map((line) => (
            <div key={line.key} className="contents">
              <dt className="font-semibold">{line.label}</dt>
              <dd className="m-0 min-w-0 text-muted-foreground">{line.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {parts.map((part, i) => (
        <div key={i}>
          {part.name !== null && <p className="m-0 font-semibold">{part.name}</p>}
          <RichText text={part.text} className="text-muted-foreground" />
        </div>
      ))}
      {lines.length === 0 && parts.length === 0 && (links.length === 0 || !onSee) && <p className="m-0 text-muted-foreground">{t('search.noText')}</p>}
      {onSee && links.map((link) => (
        <div key={link.label} className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">{link.label}</span>
          {link.ids.map((other) => (
            <Btn key={other} size="sm" variant="outline" onClick={() => onSee(other)}>
              {content.nameOf(other, locale)}
            </Btn>
          ))}
        </div>
      ))}
    </div>
  );
}
