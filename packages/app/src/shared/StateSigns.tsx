// What weighs on a combatant as a row of signs after the name. The row is tapped to read them in full.
import { useI18n } from '../i18n/index.ts';
import { cn } from '../ui/cn.ts';
import { Popover } from '../ui/Popover.tsx';
import type { Fighter } from './Combat.tsx';
import { useContent } from './content-context.ts';
import { conditionSign, LIFE_SIGNS, SPELL_SIGN, takesOut, type Sign } from './state-signs.ts';
import { effectNames } from './vitals.ts';

interface State {
  readonly name: string
  readonly sign: Sign
}

/** A button over the whole row: its pseudo-element takes the taps, and shows the focus, out to the edges of the row. A button that shrinks as it is pressed would take the pseudo-element with it. */
const TRIGGER = 'flex min-h-11 min-w-0 cursor-pointer content-center flex-wrap items-center gap-x-2 border-0 bg-transparent px-0 py-1 text-left text-base text-foreground after:absolute after:inset-0 hover:not-disabled:filter-none active:not-disabled:transform-none focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring';

/** The name of a combatant with the signs of its states; the name alone when it has none. */
export function NameAndStates({ fighter, onOpen }: { readonly fighter: Fighter, /** What the row opens on, instead of the names of its states. */ readonly onOpen?: (() => void) | undefined }) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const { life, conditions, effects } = fighter;
  const own: readonly State[] = [
    ...(life ? [{ name: t(`death.${life}`), sign: LIFE_SIGNS[life] }] : []),
    ...(conditions ?? []).map((id) => ({ name: nameOf(id, locale), sign: conditionSign(id) })),
  ].toSorted((a, b) => Number(takesOut(b.sign)) - Number(takesOut(a.sign)));
  const spells: readonly State[] = (effects ? effectNames(effects, (entry) => nameOf(entry, locale)) : []).map((name) => ({ name, sign: SPELL_SIGN }));
  const all = [...own, ...spells];
  const name = <span className="font-medium wrap-break-word">{fighter.name}</span>;
  if (all.length === 0 && !onOpen) return name;
  const signs = (
    <span className="flex flex-wrap items-center gap-x-1">
      {own.map((state) => (
        <Glyph key={state.name} state={state} />
      ))}
      {spells.length > 0 && <Glyph state={{ name: spells.map((s) => s.name).join(', '), sign: SPELL_SIGN }} count={spells.length} />}
    </span>
  );
  const said = all.length === 0 ? fighter.name : `${fighter.name}: ${all.map((state) => state.name).join(', ')}`;
  if (onOpen) {
    return (
      <button type="button" data-row className={TRIGGER} aria-expanded={false} aria-label={said} onClick={onOpen}>
        {name}
        {signs}
      </button>
    );
  }
  return (
    <Popover
      title={fighter.name}
      className="static flex min-w-0"
      trigger={({ open, toggle }) => (
        <button type="button" data-row className={TRIGGER} aria-expanded={open} aria-haspopup="dialog" aria-label={said} onClick={toggle}>
          {name}
          {signs}
        </button>
      )}
    >
      {() => (
        <ul className="m-0 list-none p-0">
          {all.map(({ name: word, sign: { icon: Icon, tone } }) => (
            <li key={word} className="flex items-center gap-2.5 py-1 font-medium">
              <Icon className={cn('size-5 shrink-0', tone)} aria-hidden />
              {word}
            </li>
          ))}
        </ul>
      )}
    </Popover>
  );
}

/** Above the button's pseudo-element, so that a pointer resting on the sign reads its name. */
function Glyph({ state, count = 1 }: { readonly state: State, readonly count?: number }) {
  const { icon: Icon, tone } = state.sign;
  return (
    <span className={cn('relative z-1 inline-flex min-h-6 items-center', tone)} title={state.name} aria-hidden>
      <Icon className="size-4.5" />
      {count > 1 && <span className="text-xs font-bold">{count}</span>}
    </span>
  );
}
