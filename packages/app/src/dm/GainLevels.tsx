// A level for several characters at once, usually the whole party at the end of a session: one command, one undo.
import { useState } from 'react';
import { TrendingUp } from 'lucide-react';
import { isNpc, levelsDue, type Character } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { useContent } from '../shared/content-context.ts';
import { Btn, Overlay } from '../ui/kit.tsx';
import type { PartyAction } from './CharacterActions.tsx';
import { apart } from './npcs.ts';
import type { Run } from './desk.ts';

const MAX_LEVEL = 20;
const totalLevel = (c: Character): number => c.classes.reduce((sum, k) => sum + k.levels, 0);

/** The characters that can still level up. */
export const canLevel = (characters: readonly Character[]): Character[] => characters.filter((c) => !c.archived && totalLevel(c) < MAX_LEVEL && c.classes.length > 0);

function Choose({ characters, run, onClose, onlyDue }: { readonly characters: readonly Character[], readonly run: Run, readonly onClose: () => void, readonly onlyDue: boolean }) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const [off, setOff] = useState<ReadonlySet<string>>(new Set(characters.filter((c) => isNpc(c) || (onlyDue && levelsDue(c) === 0)).map((c) => c.id)));
  // A multiclass character names the class, one by one; the others take the class they have.
  const [classes, setClasses] = useState<Readonly<Record<string, string>>>({});
  const [busy, setBusy] = useState(false);
  const levels = characters.flatMap((c) => (off.has(c.id) ? [] : [{ character: c.id, class: classes[c.id] ?? c.classes[0]?.class ?? '' }]));
  const go = async (): Promise<void> => {
    setBusy(true);
    const sent = await run('gainLevels', { levels });
    setBusy(false);
    if (sent) onClose();
  };
  return (
    <div className="flex flex-col gap-4">
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {characters.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-3">
            <label className="m-0 flex min-h-11 min-w-40 flex-1 flex-row items-center gap-2 text-base text-foreground">
              <input
                type="checkbox"
                className="size-5 min-h-0 accent-primary"
                checked={!off.has(c.id)}
                onChange={(e) => setOff(new Set(e.target.checked ? [...off].filter((x) => x !== c.id) : [...off, c.id]))}
              />
              {c.name}
              <span className="text-sm text-muted-foreground">{t('sheet.level', { level: totalLevel(c) })}{isNpc(c) && ` · ${t('party.npc')}`}</span>
            </label>
            {c.classes.length > 1 && (
              <select
                aria-label={t('dm.chars.class')}
                value={classes[c.id] ?? c.classes[0]?.class}
                onChange={(e) => setClasses({ ...classes, [c.id]: e.target.value })}
              >
                {c.classes.map((k) => (
                  <option key={k.class} value={k.class}>
                    {nameOf(k.class, locale)}
                  </option>
                ))}
              </select>
            )}
          </li>
        ))}
      </ul>
      <div className="flex justify-end gap-2">
        <Btn variant="outline" onClick={onClose}>
          {t('common.cancel')}
        </Btn>
        <Btn variant="primary" disabled={busy || levels.length === 0} onClick={() => void go()}>
          {t('level.partyGo', { count: levels.length })}
        </Btn>
      </div>
    </div>
  );
}

/** `experience`: the campaign counts points, so the level of those who are due is offered first. */
export function useGainLevels(characters: readonly Character[], run: Run, experience: boolean): PartyAction {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const { party, npcs } = apart(canLevel(characters));
  const eligible = [...party, ...npcs];
  const due = experience && party.some((c) => levelsDue(c) > 0);
  return {
    icon: <TrendingUp className="size-4" aria-hidden />,
    label: t(due ? 'level.partyDue' : 'level.party'),
    disabled: eligible.length === 0,
    start: () => setOpen(true),
    dialog: (
      <Overlay open={open} onClose={() => setOpen(false)} title={t('level.party')}>
        <Choose characters={eligible} run={run} onClose={() => setOpen(false)} onlyDue={due} />
      </Overlay>
    ),
  };
}
