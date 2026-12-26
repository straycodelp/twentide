// The fights the DM prepares. Launching one puts it into combat, where there is one at a time.
import { useState } from 'react';
import { Map as MapIcon, Pencil, Plus, Rocket } from 'lucide-react';
import { encountersOf, type CampaignState, type DmView, type Encounter } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import { Badge, Btn, EmptyState, Overlay, PageHeader, Panel, Warning } from '../ui/kit.tsx';
import type { Run } from './desk.ts';
import { EncounterForm } from './EncounterForm.tsx';
import { enteringOf } from './npcs.ts';
import { launchArgs } from './launch.ts';
import { PickCharacters, usePickedCharacters } from './PickCharacters.tsx';

function Launch({ view, encounter, run, onLaunched }: { readonly view: DmView, readonly encounter: Encounter, readonly run: Run, readonly onLaunched: () => void }) {
  const { t } = useI18n();
  const { ready, out } = enteringOf(view.state.characters, encounter);
  const choice = usePickedCharacters(view, ready.map((c) => c.character));
  const [busy, setBusy] = useState(false);
  const launch = async (): Promise<void> => {
    setBusy(true);
    const started = await run('startCombat', launchArgs(encounter, choice.picked, view.state.characters));
    setBusy(false);
    if (started) onLaunched();
  };
  return (
    <div className="flex flex-col gap-4">
      <PickCharacters {...choice} />
      {out.length > 0 && <Warning>{t('enc.staysOut', { names: out.join(', ') })}</Warning>}
      <Btn variant="primary" className="self-end" disabled={busy || choice.picked.length + ready.length + encounter.monsters.length === 0} onClick={() => void launch()}>
        <Rocket className="size-4" aria-hidden /> {t('enc.launch')}
      </Btn>
    </div>
  );
}

function Card({ encounter, characters, live, busy, run, onEdit, onLaunch, onFight }: {
  readonly encounter: Encounter
  readonly characters: CampaignState['characters']
  /** It is the fight now in combat. */
  readonly live: boolean
  /** Some fight is on. */
  readonly busy: boolean
  readonly run: Run
  readonly onEdit: () => void
  readonly onLaunch: () => void
  readonly onFight: () => void
}) {
  const { t } = useI18n();
  return (
    <Panel className="encounter flex flex-col gap-3 p-5">
      <div className="flex items-start justify-between gap-2">
        <h3 className="m-0 min-w-0 font-serif text-2xl font-semibold wrap-break-word">{encounter.name}</h3>
        {live ? <Badge tone="success">{t('enc.live')}</Badge> : encounter.concluded && <Badge>{t('enc.concluded')}</Badge>}
      </div>
      {encounter.monsters.length + encounter.characters.length === 0 ? (
        <p className="m-0 text-muted-foreground">{t('enc.noMonsters')}</p>
      ) : (
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
          {encounter.monsters.map((m, i) => (
            <li key={i}>
              <Badge tone={m.reveal === 'hidden' ? 'pending' : 'neutral'}>
                {m.count > 1 ? `${m.count} × ${m.name}` : m.name}
                {m.reveal === 'hidden' && ` (${t('fight.hidden')})`}
              </Badge>
            </li>
          ))}
          {encounter.characters.map((c) => (
            <li key={c.character}>
              <Badge tone={c.reveal === 'hidden' ? 'pending' : 'neutral'}>
                {characters[c.character]?.name ?? '?'}
                {c.reveal === 'hidden' && ` (${t('fight.hidden')})`}
              </Badge>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-auto flex flex-wrap items-center gap-2">
        {live ? (
          <Btn variant="outline" onClick={onFight}>
            {t('enc.goToFight')}
          </Btn>
        ) : (
          <Btn variant={encounter.concluded || busy ? 'outline' : 'primary'} disabled={busy} onClick={onLaunch}>
            <Rocket className="size-4" aria-hidden /> {t(encounter.concluded ? 'enc.relaunch' : 'enc.launch')}
          </Btn>
        )}
        <Btn size="sm" variant="outline" onClick={onEdit}>
          <Pencil className="size-4" aria-hidden /> {t('enc.edit')}
        </Btn>
        <ConfirmButton label={t('enc.remove')} question={t('enc.removeConfirm', { name: encounter.name })} onConfirm={() => void run('removeEncounter', { encounter: encounter.id })} />
      </div>
    </Panel>
  );
}

export function Encounters({ view, run, onFight }: { readonly view: DmView, readonly run: Run, readonly onFight: () => void }) {
  const { t } = useI18n();
  // Those still to fight come first.
  const encounters = encountersOf(view.state).toSorted((a, b) => Number(a.concluded ?? false) - Number(b.concluded ?? false));
  const [editing, setEditing] = useState<Encounter | 'new' | null>(null);
  const [launching, setLaunching] = useState<Encounter | null>(null);
  const { combat } = view.state;
  const create = (
    <Btn variant="primary" onClick={() => setEditing('new')}>
      <Plus className="size-4" aria-hidden /> {t('enc.new')}
    </Btn>
  );
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('dm.tab.encounters')} sub={t('enc.sub')} action={encounters.length > 0 && create} />
      {combat && encounters.some((e) => e.id !== combat.encounter) && <Warning>{t('enc.oneAtATime')}</Warning>}
      {encounters.length === 0 ? (
        <EmptyState icon={<MapIcon className="size-8" aria-hidden />} title={t('enc.none')} text={t('enc.noneText')} action={create} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {encounters.map((e) => (
            <Card key={e.id} encounter={e} characters={view.state.characters} live={combat?.encounter === e.id} busy={combat !== null} run={run} onEdit={() => setEditing(e)} onLaunch={() => setLaunching(e)} onFight={onFight} />
          ))}
        </div>
      )}
      <Overlay open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? t('enc.new') : t('enc.edit')}>
        {editing && <EncounterForm view={view} encounter={editing === 'new' ? null : editing} run={run} onDone={() => setEditing(null)} />}
      </Overlay>
      <Overlay open={launching !== null} onClose={() => setLaunching(null)} title={launching?.name ?? ''}>
        {launching && <Launch view={view} encounter={launching} run={run} onLaunched={onFight} />}
      </Overlay>
    </div>
  );
}
