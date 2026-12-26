// Preparing an encounter: its name, its monsters and the NPCs who take part, saved together.
import { useState } from 'react';
import { Eye, EyeOff, Plus, Trash2 } from 'lucide-react';
import { MAX_ENCOUNTER_MONSTERS, MAX_MONSTER_COPIES, type DmView, type Encounter, type EncounterCharacter, type EncounterMonster } from '@twentide/core';
import { encounterId } from '../ids.ts';
import { useI18n } from '../i18n/index.ts';
import { useContent } from '../shared/content-context.ts';
import { EntryPicker } from '../shared/EntryPicker.tsx';
import { ReadStatBlock } from '../shared/ReadStatBlock.tsx';
import { Btn, IconBtn, Stepper } from '../ui/kit.tsx';
import { typedNumber } from './AddMonster.tsx';
import { apart } from './npcs.ts';
import type { Run } from './desk.ts';
import { FIELD } from '../ui/field.ts';

const LABEL = 'm-0 flex flex-col gap-1 text-sm text-muted-foreground';
const MAX_NAME = 100;

/** A number the DM may leave empty: not known, so nothing is computed from it. */
function NumberInput({ label, value, min, max, onChange }: { readonly label: string, readonly value: number | null, readonly min: number, readonly max: number, readonly onChange: (n: number | null) => void }) {
  const [text, setText] = useState(value === null ? '' : String(value));
  return (
    <label className="m-0 flex flex-row items-center gap-1 text-sm text-muted-foreground">
      {label}
      <input
        className={`${FIELD} w-20 tabular-nums`}
        type="number"
        min={min}
        max={max}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          const n = typedNumber(e.target.value, min, max);
          if (n !== undefined) onChange(n);
        }}
      />
    </label>
  );
}

/** Whether it is hidden, and out of the encounter: the end of every row. */
function RowEnd({ name, reveal, onReveal, onRemove }: { readonly name: string, readonly reveal: EncounterMonster['reveal'], readonly onReveal: (reveal: EncounterMonster['reveal']) => void, readonly onRemove: () => void }) {
  const { t } = useI18n();
  const hidden = reveal === 'hidden';
  return (
    <>
      <IconBtn label={t('enc.hide', { name })} aria-pressed={hidden} onClick={() => onReveal(hidden ? 'name' : 'hidden')}>
        {hidden ? <EyeOff className="size-5 text-pending" /> : <Eye className="size-5" />}
      </IconBtn>
      <IconBtn label={t('enc.removeMonster', { name })} onClick={onRemove}>
        <Trash2 className="size-5" />
      </IconBtn>
    </>
  );
}

function MonsterRow({ monster, room, onChange, onRemove }: {
  readonly monster: EncounterMonster
  /** How many more monsters the encounter takes. */
  readonly room: number
  readonly onChange: (monster: EncounterMonster) => void
  readonly onRemove: () => void
}) {
  const { t } = useI18n();
  return (
    <li className="flex flex-wrap items-center gap-2 border-b border-border py-2 last:border-b-0">
      <span className="min-w-32 flex-1 font-medium">{monster.name}</span>
      <NumberInput label={t('fight.ac')} value={monster.ac} max={1000} min={0} onChange={(ac) => onChange({ ...monster, ac })} />
      <NumberInput label={t('fight.hp')} value={monster.maxHp} max={100000} min={1} onChange={(maxHp) => onChange({ ...monster, maxHp })} />
      <Stepper value={monster.count} min={1} max={Math.min(MAX_MONSTER_COPIES, monster.count + room)} onChange={(count) => onChange({ ...monster, count })} label={t('enc.copies', { name: monster.name })} />
      <RowEnd name={monster.name} reveal={monster.reveal} onReveal={(reveal) => onChange({ ...monster, reveal })} onRemove={onRemove} />
    </li>
  );
}

function AddMonster({ disabled, onAdd }: { readonly disabled: boolean, readonly onAdd: (monster: EncounterMonster) => void }) {
  const { t, locale } = useI18n();
  const content = useContent();
  const { nameOf } = content;
  const [name, setName] = useState('');
  const [entry, setEntry] = useState('');
  // A new key empties the search of the manual after a monster is added.
  const [added, setAdded] = useState(0);
  const own = name.trim();
  const final = own || (entry ? nameOf(entry, locale) : '');
  const add = (): void => {
    onAdd({ name: final.slice(0, MAX_NAME), monster: entry || null, count: 1, ...(entry ? content.monsterNumbers(entry) : { ac: null, maxHp: null }), reveal: 'name' });
    setName('');
    setEntry('');
    setAdded(added + 1);
  };
  return (
    <fieldset className="m-0 flex flex-col gap-3 rounded-md border border-border p-3">
      <legend className="px-1 font-serif text-lg font-semibold text-foreground">{t('fight.addMonster')}</legend>
      <div className={LABEL}>
        {t('fight.fromBook')}
        <EntryPicker key={added} label={t('fight.searchMonster')} kinds={['monster']} value={entry} onChange={setEntry} />
        {entry !== '' && <ReadStatBlock id={entry} />}
      </div>
      <label className={LABEL}>
        {t('fight.monsterName')}
        <input className={FIELD} value={name} maxLength={MAX_NAME} placeholder={entry ? nameOf(entry, locale) : ''} onChange={(e) => setName(e.target.value)} />
      </label>
      <Btn variant="outline" className="self-start" disabled={disabled || final === ''} onClick={add}>
        <Plus className="size-4" aria-hidden /> {t('common.add')}
      </Btn>
    </fieldset>
  );
}

export function EncounterForm({ view, encounter, run, onDone }: { readonly view: DmView, readonly encounter: Encounter | null, readonly run: Run, readonly onDone: () => void }) {
  const { t } = useI18n();
  const [id] = useState(() => encounter?.id ?? encounterId());
  const [name, setName] = useState(encounter?.name ?? '');
  const [monsters, setMonsters] = useState<readonly EncounterMonster[]>(encounter?.monsters ?? []);
  const [characters, setCharacters] = useState<readonly EncounterCharacter[]>(encounter?.characters ?? []);
  const known = view.state.characters;
  const free = apart(Object.values(known)).npcs.filter((c) => !c.archived && !characters.some((x) => x.character === c.id));
  const [busy, setBusy] = useState(false);
  const room = MAX_ENCOUNTER_MONSTERS - monsters.reduce((sum, m) => sum + m.count, characters.length);
  const save = async (): Promise<void> => {
    setBusy(true);
    const saved = await run('prepareEncounter', { encounter: id, name: name.trim(), monsters, characters });
    setBusy(false);
    if (saved) onDone();
  };
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <label className={LABEL}>
        {t('enc.name')}
        <input className={FIELD} value={name} maxLength={MAX_NAME} onChange={(e) => setName(e.target.value)} autoFocus />
      </label>
      {monsters.length + characters.length > 0 && (
        <ul className="m-0 list-none p-0">
          {monsters.map((m, i) => (
            <MonsterRow key={i} monster={m} room={room} onChange={(next) => setMonsters(monsters.with(i, next))} onRemove={() => setMonsters(monsters.toSpliced(i, 1))} />
          ))}
          {characters.map((c, i) => (
            <li key={c.character} className="flex flex-wrap items-center gap-2 border-b border-border py-2 last:border-b-0">
              <span className="min-w-32 flex-1 font-medium">{known[c.character]?.name ?? '?'}</span>
              <RowEnd name={known[c.character]?.name ?? '?'} reveal={c.reveal} onReveal={(reveal) => setCharacters(characters.with(i, { ...c, reveal }))} onRemove={() => setCharacters(characters.toSpliced(i, 1))} />
            </li>
          ))}
        </ul>
      )}
      <AddMonster disabled={room <= 0} onAdd={(m) => setMonsters([...monsters, m])} />
      {free.length > 0 && room > 0 && (
        <label className={LABEL}>
          {t('enc.npc')}
          <select className={FIELD} value="" onChange={(e) => setCharacters([...characters, { character: e.target.value, reveal: 'name' }])}>
            <option value="" disabled>
              {t('dm.members.assign')}
            </option>
            {free.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {room <= 0 && <p className="m-0 text-sm text-muted-foreground">{t('enc.full', { n: MAX_ENCOUNTER_MONSTERS })}</p>}
      <Btn type="submit" variant="primary" className="self-end" disabled={busy || name.trim() === ''}>
        {t('common.save')}
      </Btn>
    </form>
  );
}
