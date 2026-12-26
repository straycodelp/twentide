import { X } from 'lucide-react';
import { useState } from 'react';
import { isNpc, type CampaignState } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { Badge, Btn, IconBtn, Overlay } from '../ui/kit.tsx';
import type { Run } from './desk.ts';
import { NewCharacter } from './NewCharacter.tsx';

/** The characters a player has, each with a way to take it back, and the others that can be given to them. With none in the campaign, the way to make one. */
export function PlayerCharacters({ person, name, state, run }: { readonly person: string, readonly name: string, readonly state: CampaignState, readonly run: Run }) {
  const { t } = useI18n();
  const [creating, setCreating] = useState(false);
  const characters = Object.values(state.characters).filter((c) => !c.archived && !isNpc(c));
  const theirs = characters.filter((c) => c.owner === person);
  const others = characters.filter((c) => c.owner !== person);
  const assign = (character: string, to: string | null): void => void run('assignCharacter', { character, person: to });
  return (
    <div className="flex w-full flex-wrap items-center gap-2">
      {theirs.map((c) => (
        <Badge key={c.id} className="pr-1">
          {c.name}
          <IconBtn label={t('dm.members.unassign', { character: c.name, player: name })} className="size-6" onClick={() => assign(c.id, null)}>
            <X className="size-3.5" />
          </IconBtn>
        </Badge>
      ))}
      {others.length > 0 && (
        <select className="h-9 min-w-0 rounded-md border border-edge bg-background px-2 text-sm text-foreground" aria-label={t('dm.members.assignTo', { player: name })} value="" onChange={(e) => assign(e.target.value, person)}>
          <option value="" disabled>
            {t('dm.members.assign')}
          </option>
          {others.map((c) => {
            const owner = c.owner === null ? undefined : state.members[c.owner]?.name;
            return (
              <option key={c.id} value={c.id}>
                {owner ? t('dm.members.takenBy', { character: c.name, player: owner }) : c.name}
              </option>
            );
          })}
        </select>
      )}
      {characters.length === 0 && (
        <>
          <span className="text-sm text-muted-foreground">{t('dm.members.noCharacters')}</span>
          <Btn size="sm" variant="outline" aria-label={t('dm.members.createFor', { player: name })} onClick={() => setCreating(true)}>
            {t('dm.members.create')}
          </Btn>
        </>
      )}
      <Overlay open={creating} onClose={() => setCreating(false)} title={t('dm.chars.new')}>
        <NewCharacter state={state} run={run} player={person} onClose={() => setCreating(false)} />
      </Overlay>
    </div>
  );
}
