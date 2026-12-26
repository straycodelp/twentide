// A monster's whole stat block, to read at the table: what to roll stands above each action's text.
import { useI18n } from '../i18n/index.ts';
import { cn } from '../ui/cn.ts';
import { badgeClass } from '../ui/kit.tsx';
import { useContent } from './content-context.ts';
import type { Line } from './entry-facts.ts';
import { RichText } from './RichText.tsx';
import { statBlockOf, type AbilityScore, type Action, type Section } from './stat-block.ts';

export function Facts({ lines }: { readonly lines: readonly Line[] }) {
  if (lines.length === 0) return null;
  return (
    <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
      {lines.map((line) => (
        <div key={line.key} className="contents">
          <dt className="font-semibold">{line.label}</dt>
          <dd className="m-0 wrap-break-word">{line.value}</dd>
        </div>
      ))}
    </dl>
  );
}

const signed = (n: number): string => (n < 0 ? String(n) : `+${n}`);

function Abilities({ scores }: { readonly scores: readonly AbilityScore[] }) {
  const { t } = useI18n();
  if (scores.length === 0) return null;
  return (
    <dl className="m-0 grid grid-cols-3 gap-2 text-center sm:grid-cols-6">
      {scores.map(({ ability, score, modifier, save }) => (
        <div key={ability} className="rounded-md bg-sunken py-1">
          <dt className="text-xs text-muted-foreground">{`${t(`ability.${ability as 'str'}`)} ${score}`}</dt>
          <dd className="m-0 font-serif text-xl font-semibold tabular-nums">{signed(modifier)}</dd>
          <dd className={cn('m-0 text-xs tabular-nums', save === modifier ? 'text-muted-foreground' : 'font-semibold')}>{`${t('stat.save')} ${signed(save)}`}</dd>
        </div>
      ))}
    </dl>
  );
}

function ActionText({ action }: { readonly action: Action }) {
  return (
    <li className="flex flex-col gap-1.5">
      <h4 className="m-0 text-base font-semibold">{action.name}</h4>
      {action.chips.length > 0 && (
        <p className="m-0 flex flex-wrap gap-1.5">
          {action.chips.map((chip, i) => (
            <span key={i} className={cn(badgeClass(chip.strong ? 'accent' : 'neutral'), 'tabular-nums', chip.strong && 'font-semibold')}>
              {chip.text}
            </span>
          ))}
        </p>
      )}
      {action.text !== '' && <RichText text={action.text} />}
      <Facts lines={action.spells} />
    </li>
  );
}

function SectionList({ section }: { readonly section: Section }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="m-0 border-b border-border pb-1 font-serif text-lg font-semibold">{section.title}</h3>
      <ul className="m-0 flex list-none flex-col gap-4 p-0">
        {section.actions.map((action) => (
          <ActionText key={action.key} action={action} />
        ))}
      </ul>
    </section>
  );
}

/** Nothing for an id that no pack has as a monster. */
export function StatBlock({ id, brief = false }: { readonly id: string, /** Only what it can do, for its turn. */ readonly brief?: boolean }) {
  const { t, locale, unit, distance } = useI18n();
  const content = useContent();
  const block = statBlockOf(content, id, { t, locale, unit, distance });
  if (block === null) return null;
  return (
    <article className="stat-block flex flex-col gap-4 text-left">
      {!brief && block.subtitle !== '' && <p className="m-0 text-muted-foreground italic">{block.subtitle}</p>}
      {!brief && (
        <>
          <Facts lines={block.defences} />
          <Abilities scores={block.abilities} />
          <Facts lines={block.traits} />
        </>
      )}
      {block.sections.map((section) => (
        <SectionList key={section.id} section={section} />
      ))}
    </article>
  );
}
