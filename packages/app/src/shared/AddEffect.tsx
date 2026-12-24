// The form that puts an effect on one or several characters.
import { X } from 'lucide-react';
import { useState } from 'react';
import type { Character } from '@twentide/core';
import { concentrationId, effectId } from '../ids.ts';
import { useI18n, type MessageKey } from '../i18n/index.ts';
import { Btn, IconBtn } from '../ui/kit.tsx';
import { useContent } from './content-context.ts';
import type { Party } from './EffectsPanel.tsx';
import { EntryPicker } from './EntryPicker.tsx';
import type { Send } from './Play.tsx';

const DICE = [4, 6, 8, 10, 12] as const;
const ROLLS = ['attack', 'save', 'check'] as const;
const LASTS = ['shortRest', 'longRest', 'removed'] as const;
const TARGETS = ['ac', 'attack', 'damage', 'save', 'check', 'initiative', 'speed', 'spellAttack', 'spellDc', 'hpMax'] as const;
const DEFENSES = ['resistance', 'immunity', 'vulnerability'] as const;
const DAMAGE = ['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder'] as const;
const MAX_ROUNDS = 14_400;
const MAX_MODIFIER = 100;
const ON_AN_ITEM = /^srd52:spell\/(magic-weapon|shillelagh)$/;

type Kind = 'entry' | 'die' | 'custom';
type Row = { kind: 'modifier', target: (typeof TARGETS)[number], value: string } | { kind: 'defense', defense: (typeof DEFENSES)[number], damage: (typeof DAMAGE)[number] };

function toggle<T>(list: readonly T[], item: T): readonly T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

const whole = (text: string, min: number, max: number): number | null => {
  const n = Number(text);
  return text.trim() !== '' && Number.isInteger(n) && n >= min && n <= max ? n : null;
};

interface Props {
  readonly character: Character
  readonly party: readonly Party[]
  readonly isDm: boolean
  readonly send: Send
  readonly disabled: boolean | undefined
  /** The fight the author sees, so an effect for a fight already over is refused. */
  readonly combat: string | null
  /** Called once the effect is sent. */
  readonly onDone: () => void
}

export function AddEffect({ character, party, isDm, send, disabled, combat, onDone }: Props) {
  const { t, locale } = useI18n();
  const { nameOf, duration: durationOf } = useContent();
  const mine = party.filter((p) => p.mine);
  const [kind, setKind] = useState<Kind>('entry');
  const [entry, setEntry] = useState('');
  const [level, setLevel] = useState('');
  const [instance, setInstance] = useState('');
  const [die, setDie] = useState<(typeof DICE)[number]>(4);
  const [sign, setSign] = useState<1 | -1>(1);
  const [on, setOn] = useState<readonly (typeof ROLLS)[number][]>(['attack', 'save']);
  const [spent, setSpent] = useState(false);
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [rows, setRows] = useState<readonly Row[]>([]);
  const [targets, setTargets] = useState<readonly string[]>([character.id]);
  const [cause, setCause] = useState(() => (mine.some((p) => p.id === character.id) ? character.id : (mine[0]?.id ?? '')));
  const [concentration, setConcentration] = useState(false);
  const [rounds, setRounds] = useState('');
  const [at, setAt] = useState<'start' | 'end'>('start');
  const [lasts, setLasts] = useState<(typeof LASTS)[number]>('removed');

  /** A spell brings the duration of its text. */
  const pickEntry = (id: string): void => {
    setEntry(id);
    const proposed = durationOf(id);
    if (!proposed) return;
    setRounds(String(proposed.rounds ?? ''));
    setAt(proposed.at);
    setLasts(proposed.lasts);
  };

  const isSpell = entry.includes(':spell/');
  const needsItem = kind === 'entry' && ON_AN_ITEM.test(entry);
  const duration = whole(rounds, 1, MAX_ROUNDS);
  const modifiers = rows.flatMap((r) => (r.kind === 'modifier' ? [whole(r.value, -MAX_MODIFIER, MAX_MODIFIER)] : []));
  const valid =
    targets.length > 0 &&
    (isDm || cause !== '') &&
    (rounds.trim() === '' || duration !== null) &&
    (kind === 'custom' ? name.trim() !== '' && rows.length > 0 && modifiers.every((m) => m !== null) : entry !== '') &&
    (kind !== 'die' || on.length > 0) &&
    (!needsItem || (instance !== '' && targets.length === 1));

  const submit = (): void => {
    const source =
      kind === 'custom'
        ? { kind: 'custom', name: name.trim(), note: note.trim(), changes: rows.map((r) => (r.kind === 'modifier' ? { kind: 'modifier', target: r.target, value: Number(r.value) } : r)) }
        : kind === 'die'
          ? { kind: 'die', entry, die, sign, on, spent }
          : { kind: 'entry', entry, ...(level && { level: Number(level) }), ...(needsItem && { instance }) };
    const holds = concentration && cause !== '' && kind !== 'custom' && isSpell;
    // Concentration starts first, so that the effect can name it.
    if (holds) send('startConcentration', { character: cause, spell: entry, id: concentrationId() });
    send('addEffect', {
      targets: Object.fromEntries(targets.map((id) => [id, effectId()])),
      effect: { source, cause: cause === '' ? null : { character: cause }, concentration: holds, duration: duration === null ? null : { rounds: duration, at }, lasts },
      combat,
    });
    setEntry('');
    setName('');
    setNote('');
    setRows([]);
    setConcentration(false);
    onDone();
  };

  const items = Object.entries(character.inventory);

  return (
    <div className="effect-form">
      <label>
        {t('fx.kind')}
        <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
          {(['entry', 'die', 'custom'] as const).map((k) => (
            <option key={k} value={k}>
              {t(`fx.kind.${k}` as MessageKey)}
            </option>
          ))}
        </select>
      </label>

      {kind !== 'custom' && <EntryPicker kinds={kind === 'entry' ? ['spell', 'feature', 'item'] : ['spell', 'feature']} value={entry} onChange={pickEntry} />}
      {kind === 'entry' && isSpell && (
        <label>
          {t('fx.level')}
          <select value={level} onChange={(e) => setLevel(e.target.value)}>
            <option value="">{t('common.none')}</option>
            {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      )}
      {needsItem && (
        <label>
          {t('fx.onItem')}
          <select value={instance} onChange={(e) => setInstance(e.target.value)}>
            <option value="">{t('common.none')}</option>
            {items.map(([id, item]) => (
              <option key={id} value={id}>
                {nameOf(item.entry, locale)}
              </option>
            ))}
          </select>
        </label>
      )}

      {kind === 'die' && (
        <div className="row">
          <select value={sign} aria-label={t('fx.sign')} onChange={(e) => setSign(Number(e.target.value) === 1 ? 1 : -1)}>
            <option value={1}>+</option>
            <option value={-1}>−</option>
          </select>
          <select value={die} aria-label={t('fx.die')} onChange={(e) => setDie(DICE.find((d) => d === Number(e.target.value)) ?? 4)}>
            {DICE.map((d) => (
              <option key={d} value={d}>{`d${d}`}</option>
            ))}
          </select>
          {ROLLS.map((r) => (
            <label key={r} className="check-label">
              <input type="checkbox" checked={on.includes(r)} onChange={() => setOn(toggle(on, r))} />
              {t(`fx.roll.${r}` as MessageKey)}
            </label>
          ))}
          <label className="check-label">
            <input type="checkbox" checked={spent} onChange={(e) => setSpent(e.target.checked)} />
            {t('fx.spent')}
          </label>
        </div>
      )}

      {kind === 'custom' && (
        <>
          {!isDm && <p className="text-sm text-muted-foreground">{t('fx.customAsks')}</p>}
          <label>
            {t('fx.name')}
            <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
          </label>
          <label>
            {t('fx.note')}
            <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
          </label>
          {rows.map((r, i) => (
            <div className="row" key={i}>
              {r.kind === 'modifier' ? (
                <>
                  <select value={r.target} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...r, target: TARGETS.find((x2) => x2 === e.target.value) ?? 'ac' } : x)))}>
                    {TARGETS.map((x) => (
                      <option key={x} value={x}>
                        {t(`fx.target.${x}` as MessageKey)}
                      </option>
                    ))}
                  </select>
                  <input className="w-28" type="number" inputMode="numeric" aria-label={t('fx.value')} value={r.value} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...r, value: e.target.value } : x)))} />
                </>
              ) : (
                <>
                  <select value={r.defense} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...r, defense: DEFENSES.find((d) => d === e.target.value) ?? 'resistance' } : x)))}>
                    {DEFENSES.map((d) => (
                      <option key={d} value={d}>
                        {t(`sheet.${d}` as MessageKey)}
                      </option>
                    ))}
                  </select>
                  <select value={r.damage} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...r, damage: DAMAGE.find((d) => d === e.target.value) ?? 'fire' } : x)))}>
                    {DAMAGE.map((d) => (
                      <option key={d} value={d}>
                        {t(`damage.${d}` as MessageKey)}
                      </option>
                    ))}
                  </select>
                </>
              )}
              <IconBtn label={t('fx.removeRow')} onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                <X className="size-4" />
              </IconBtn>
            </div>
          ))}
          <div className="row">
            <Btn size="sm" variant="outline" onClick={() => setRows([...rows, { kind: 'modifier', target: 'ac', value: '1' }])}>
              {t('fx.addBonus')}
            </Btn>
            <Btn size="sm" variant="outline" onClick={() => setRows([...rows, { kind: 'defense', defense: 'resistance', damage: 'fire' }])}>
              {t('fx.addDefense')}
            </Btn>
          </div>
        </>
      )}

      <fieldset>
        <legend>{t('fx.targets')}</legend>
        <div className="row">
          {party.map((p) => (
            <label key={p.id} className="check-label">
              <input type="checkbox" checked={targets.includes(p.id)} onChange={() => setTargets(toggle(targets, p.id))} />
              {p.name}
            </label>
          ))}
        </div>
      </fieldset>

      {kind !== 'custom' && (
        <label>
          {t('fx.cause')}
          <select value={cause} onChange={(e) => setCause(e.target.value)}>
            {isDm && <option value="">{t('fx.noCause')}</option>}
            {(isDm ? party : mine).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {kind !== 'custom' && isSpell && cause !== '' && (
        <label className="check-label">
          <input type="checkbox" checked={concentration} onChange={(e) => setConcentration(e.target.checked)} />
          {t('fx.concentrationHolds')}
        </label>
      )}

      <div className="grid grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] items-end gap-2">
        <label>
          {t('fx.roundsLabel')}
          <input type="number" inputMode="numeric" min={1} max={MAX_ROUNDS} value={rounds} onChange={(e) => setRounds(e.target.value)} />
        </label>
        <label>
          {t('fx.atLabel')}
          <select value={at} onChange={(e) => setAt(e.target.value === 'end' ? 'end' : 'start')}>
            <option value="start">{t('fx.at.start')}</option>
            <option value="end">{t('fx.at.end')}</option>
          </select>
        </label>
        <label>
          {t('fx.lastsLabel')}
          <select value={lasts} onChange={(e) => setLasts(LASTS.find((l) => l === e.target.value) ?? 'removed')}>
            {LASTS.map((l) => (
              <option key={l} value={l}>
                {t(`fx.lasts.${l}` as MessageKey)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="text-sm text-muted-foreground">{t('fx.durationHint')}</p>
      <Btn variant="primary" className="w-full" disabled={disabled || !valid} onClick={submit}>
        {t('common.add')}
      </Btn>
    </div>
  );
}
