// Ending a fight: the experience it gives, and which concentrations end with it.
import { useRef, useState } from 'react';
import { MAX_EXPERIENCE, type RemovedMonster } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import type { Fight, Fighter } from './Combat.tsx';
import { useContent } from './content-context.ts';
import { shareOf, worthOf, type Worth } from './fight-worth.ts';
import type { Send } from './Play.tsx';

/** A spell of this many rounds or fewer is over by the time a fight is. */
const FIGHT_LENGTH = 10;
const CHECK = 'size-5 min-h-0 accent-primary';
const ROW = 'm-0 flex min-h-11 cursor-pointer flex-row items-center gap-3 text-base';

/** The monsters taken out of the order, read as the fight is about to end; given where experience is counted. */
export type AskRemoved = () => Promise<readonly RemovedMonster[]>;

type Concentrating = Fighter & { readonly character: string, readonly concentration: string };
const concentrating = (f: Fighter): f is Concentrating => f.character !== null && f.concentration !== undefined;

const flipped = (now: ReadonlySet<string>, id: string, on: boolean): ReadonlySet<string> => new Set(on ? [...now, id] : [...now].filter((x) => x !== id));

const defeatedOf = (worth: readonly Worth[]): string[] => worth.filter((m) => m.defeated).map((m) => m.id);

/** What the monsters are worth, which of them count, and what each character gets: the share, until the DM writes another. */
function useAward(fight: Fight, removed: AskRemoved | undefined) {
  const { monsterXp } = useContent();
  const [worth, setWorth] = useState<readonly Worth[]>([]);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [typed, setTyped] = useState<string | null>(null);
  const [giving, setGiving] = useState(false);
  const asked = useRef(0);
  const characters = [...new Set(fight.fighters.flatMap((f) => (f.character === null ? [] : [f.character])))];
  const { sum, each } = shareOf(worth, ticked, characters.length);
  const amount = typed === null ? each : Number(typed);
  const start = (): void => {
    if (removed === undefined) return;
    const turn = ++asked.current;
    const here = worthOf(fight.fighters, [], monsterXp);
    setWorth(here);
    setTicked(new Set(defeatedOf(here)));
    setTyped(null);
    setGiving(true);
    removed().then(
      (gone) => {
        if (turn !== asked.current) return;
        const all = worthOf(fight.fighters, gone, monsterXp);
        setWorth(all);
        setTicked((now) => new Set([...now, ...defeatedOf(all.filter((m) => m.removed))]));
      },
      // Those still in the order can be ticked, and the amount written by hand.
      (failure: unknown) => console.warn(failure),
    );
  };
  return {
    worth: removed === undefined || characters.length === 0 ? [] : worth,
    ticked,
    tick: (id: string, on: boolean): void => {
      setTicked((now) => flipped(now, id, on));
      setTyped(null);
    },
    sum,
    count: characters.length,
    text: typed ?? String(each),
    write: setTyped,
    giving,
    setGiving,
    valid: Number.isInteger(amount) && amount >= 0 && amount <= MAX_EXPERIENCE,
    targets: amount > 0 ? characters.map((character) => ({ target: { character }, amount })) : [],
    start,
  };
}

function AwardFields({ award }: { readonly award: ReturnType<typeof useAward> }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-1">
      <label className={ROW}>
        <input type="checkbox" className={CHECK} checked={award.giving} onChange={(e) => award.setGiving(e.target.checked)} />
        {t('xp.fightAward')}
      </label>
      {award.giving && (
        <>
          <fieldset className="fight-worth m-0 flex max-h-72 flex-col overflow-y-auto border-0 p-0 pl-8">
            <legend className="mb-1 p-0 text-sm text-muted-foreground">{t('xp.fightDefeated')}</legend>
            {award.worth.map((m) => (
              <label key={m.id} className={ROW}>
                <input type="checkbox" className={CHECK} checked={award.ticked.has(m.id)} onChange={(e) => award.tick(m.id, e.target.checked)} />
                <span className="min-w-0 flex-1">
                  {m.name}
                  {m.removed && <span className="text-sm text-muted-foreground"> · {t('xp.fightRemoved')}</span>}
                </span>
                <span className="text-sm text-muted-foreground">{t('xp.total', { total: m.xp })}</span>
              </label>
            ))}
          </fieldset>
          <label className="m-0 flex min-h-11 flex-row flex-wrap items-center gap-3 pl-8 text-base">
            {t('xp.fightGive', { sum: award.sum, count: award.count })}
            <input type="number" inputMode="numeric" min={0} max={MAX_EXPERIENCE} className="h-11 w-28 rounded-md border border-border bg-background px-3 text-foreground" aria-label={t('xp.fightEach')} aria-invalid={!award.valid} value={award.text} onChange={(e) => award.write(e.target.value)} />
          </label>
        </>
      )}
    </div>
  );
}

export function EndFight({ fight, send, disabled, removed }: { readonly fight: Fight, readonly send: Send, readonly disabled: boolean | undefined, readonly removed?: AskRemoved | undefined }) {
  const { t, locale } = useI18n();
  const { nameOf, duration } = useContent();
  const held = fight.fighters.filter(concentrating);
  const [closing, setClosing] = useState<ReadonlySet<string>>(new Set());
  const award = useAward(fight, removed);
  const proposed = award.worth.length > 0;
  const isShort = (spell: string): boolean => (duration(spell)?.rounds ?? Infinity) <= FIGHT_LENGTH;
  const end = (): void => {
    const concentrations = held.map((f) => f.character).filter((id) => closing.has(id));
    const experience = proposed && award.giving ? award.targets : [];
    send('endCombat', { combat: fight.id, ...(concentrations.length > 0 && { concentrations }), ...(experience.length > 0 && { experience }) });
  };
  return (
    <ConfirmButton
      variant="outline"
      size="md"
      className="min-[52rem]:min-h-14 min-[52rem]:px-6 min-[52rem]:text-lg"
      label={t('fight.end')}
      question={t('fight.endConfirm')}
      disabled={disabled}
      blocked={proposed && award.giving && !award.valid}
      onAsk={() => {
        setClosing(new Set(held.filter((f) => isShort(f.concentration)).map((f) => f.character)));
        award.start();
      }}
      onConfirm={end}
      details={
        (held.length > 0 || proposed) && (
          <div className="flex flex-col gap-3">
            {proposed && <AwardFields award={award} />}
            {held.length > 0 && (
              <fieldset className="m-0 flex flex-col gap-1 border-0 p-0">
                <legend className="mb-1 p-0 text-sm text-muted-foreground">{t('fight.endConcentrations')}</legend>
                {held.map((f) => (
                  <label key={f.character} className={ROW}>
                    <input type="checkbox" className={CHECK} checked={closing.has(f.character)} onChange={(e) => setClosing((now) => flipped(now, f.character, e.target.checked))} />
                    {t('fight.concentrationOf', { name: f.name, spell: nameOf(f.concentration, locale) })}
                  </label>
                ))}
              </fieldset>
            )}
          </div>
        )
      }
    />
  );
}
