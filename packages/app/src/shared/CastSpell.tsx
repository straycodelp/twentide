// Casting one spell: what pays for it, whether it holds concentration, an effect on the party, a costly component.
import { Sparkles } from 'lucide-react';
import { useState } from 'react';
import type { Character, DerivedSheet } from '@twentide/core';
import { concentrationId, effectId } from '../ids.ts';
import { cn } from '../ui/cn.ts';
import { Btn, Overlay, Switch, Warning } from '../ui/kit.tsx';
import { useI18n, type MessageKey, type Translate } from '../i18n/index.ts';
import { resourceName } from './class-numbers.tsx';
import { useContent } from './content-context.ts';
import type { Party } from './EffectsPanel.tsx';
import type { Send } from './Play.tsx';

const COINS = ['pp', 'gp', 'ep', 'sp', 'cp'] as const;
const LASTS = ['shortRest', 'longRest', 'removed'] as const;
const MAX_LEVEL = 9;
const MAX_ROUNDS = 14_400;
const MAX_COINS = 1_000_000;
const FIELD = 'h-11 min-w-0 rounded-md border border-border bg-background px-3 text-foreground';

interface Way {
  readonly key: string
  readonly label: string
  readonly pay: Record<string, unknown> | null
}

interface Props {
  readonly character: Character
  readonly sheet: DerivedSheet
  readonly spell: string
  /** The class that casts it; null for a spell a feature gives. */
  readonly caster: string | null
  readonly send: Send
  readonly disabled?: boolean | undefined
  readonly party: readonly Party[]
  /** The fight the author sees, null when none. */
  readonly combat: string | null
  readonly onDone: () => void
}

/** A whole number from `min` to `max`, or null; an empty text is `empty`. */
function whole(text: string, min: number, max: number, empty: number | null): number | null {
  if (text.trim() === '') return empty;
  const n = Number(text);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

const toggle = (list: readonly string[], id: string): readonly string[] => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

export function CastSpell({ character, sheet, spell, caster, send, disabled, party, combat, onDone }: Props) {
  const { t, locale } = useI18n();
  const { nameOf, descOf, spell: factsOf } = useContent();
  const facts = factsOf(spell);
  const ways = facts === null ? [] : waysToCast(character, sheet, spell, facts, t, (id) => nameOf(id, locale));
  const [pick, setPick] = useState('');
  const [concentrate, setConcentrate] = useState(true);
  const [withEffect, setWithEffect] = useState(false);
  const [targets, setTargets] = useState<readonly string[]>([character.id]);
  const [rounds, setRounds] = useState('');
  const [lasts, setLasts] = useState<(typeof LASTS)[number]>('removed');
  const [coins, setCoins] = useState<Record<(typeof COINS)[number], string>>({ pp: '', gp: '', ep: '', sp: '', cp: '' });

  if (facts === null) return null;
  const way = ways.find((w) => w.key === pick) ?? ways[0];
  const duration = whole(rounds, 1, MAX_ROUNDS, null);
  const spend = Object.fromEntries(COINS.map((c) => [c, whole(coins[c], 0, MAX_COINS, 0)]));
  const spendsCoins = COINS.some((c) => (spend[c] ?? 0) > 0);
  const valid = way !== undefined && (rounds.trim() === '' || duration !== null) && COINS.every((c) => spend[c] !== null) && (!withEffect || targets.length > 0);

  const cast = (): void => {
    if (!way) return;
    send('castSpell', {
      character: character.id,
      spell,
      class: caster,
      pay: way.pay,
      concentration: facts.concentration && concentrate ? concentrationId() : null,
      effect: withEffect ? { targets: Object.fromEntries(targets.map((id) => [id, effectId()])), duration: duration === null ? null : { rounds: duration, at: 'start' }, lasts } : null,
      coins: spendsCoins ? spend : null,
      combat,
    });
    onDone();
  };

  const text = descOf(spell, locale);
  const endsConcentration = facts.concentration && concentrate && character.concentration !== null && character.concentration.spell !== spell;
  return (
    <Overlay open onClose={onDone} title={t('cast.title', { spell: nameOf(spell, locale) })}>
      <div className="cast-panel mx-auto flex max-w-md flex-col gap-4">
        {ways.length === 0 ? (
          <p className="m-0 text-sm text-muted-foreground">{t('cast.noWay')}</p>
        ) : (
          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
            <legend className="mb-1 p-0 text-sm font-semibold text-foreground">{t('cast.pay')}</legend>
            {ways.map((w) => (
              <label key={w.key} className={cn('m-0 flex min-h-12 cursor-pointer flex-row items-center gap-3 rounded-md border px-3 text-base', w.key === way?.key ? 'border-primary bg-primary/10' : 'border-border')}>
                <input type="radio" className="size-5 min-h-0 accent-primary" name={`pay-${spell}`} checked={w.key === way?.key} onChange={() => setPick(w.key)} />
                {w.label}
              </label>
            ))}
          </fieldset>
        )}
        {facts.concentration && <Switch checked={concentrate} onChange={setConcentrate} label={t('cast.concentrate')} />}
        {endsConcentration && character.concentration && <Warning>{t('cast.endsConcentration', { spell: nameOf(character.concentration.spell, locale) })}</Warning>}
        <Switch checked={withEffect} onChange={setWithEffect} label={t('cast.effect')} />
        {withEffect && (
          <div className="flex flex-col gap-3 rounded-md border border-border p-3">
            <div className="flex flex-wrap gap-2">
              {party.map((p) => (
                <label key={p.id} className="m-0 flex min-h-9 cursor-pointer flex-row items-center gap-2 text-base">
                  <input type="checkbox" className="size-5 min-h-0 accent-primary" checked={targets.includes(p.id)} onChange={() => setTargets(toggle(targets, p.id))} />
                  {p.name}
                </label>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <label className="m-0 flex w-28 flex-col gap-1 text-sm text-muted-foreground">
                {t('fx.roundsLabel')}
                <input className={`${FIELD} w-full`} type="number" inputMode="numeric" min={1} max={MAX_ROUNDS} value={rounds} onChange={(e) => setRounds(e.target.value)} />
              </label>
              <label className="m-0 flex min-w-0 flex-1 flex-col gap-1 text-sm text-muted-foreground">
                {t('fx.lastsLabel')}
                <select className={`${FIELD} w-full`} value={lasts} onChange={(e) => setLasts(LASTS.find((l) => l === e.target.value) ?? 'removed')}>
                  {LASTS.map((l) => (
                    <option key={l} value={l}>
                      {t(`fx.lasts.${l}` as MessageKey)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
        )}
        <details className="rounded-md border border-border p-3">
          <summary className="cursor-pointer text-sm font-medium">{t('cast.components')}</summary>
          <p className="mt-2 mb-3 text-sm text-muted-foreground">{t('cast.componentsHint')}</p>
          <div className="flex flex-wrap gap-3">
            {COINS.map((c) => (
              <label key={c} className="m-0 flex flex-col gap-1 text-sm text-muted-foreground">
                {t(`coin.${c}`)}
                <input className={`${FIELD} w-24`} type="number" inputMode="numeric" min={0} max={MAX_COINS} value={coins[c]} onChange={(e) => setCoins({ ...coins, [c]: e.target.value })} />
              </label>
            ))}
          </div>
        </details>
        {text && (
          <details className="rounded-md border border-border p-3">
            <summary className="cursor-pointer text-sm font-medium">{t('cast.text')}</summary>
            <p className="mt-2 mb-0 text-sm leading-relaxed whitespace-pre-line text-muted-foreground">{text}</p>
          </details>
        )}
        <Btn variant="primary" className="min-h-14 text-lg" disabled={disabled || !valid} onClick={cast}>
          <Sparkles className="size-5" aria-hidden /> {t('cast.button')}
        </Btn>
      </div>
    </Overlay>
  );
}

/** What can pay for the spell now: nothing for one given at will, a slot of its level or higher, a Pact slot, a use of a feature, a ritual. */
function waysToCast(
  character: Character,
  sheet: DerivedSheet,
  spell: string,
  facts: { readonly level: number, readonly ritual: boolean },
  t: Translate,
  nameOf: (id: string) => string,
): Way[] {
  if (facts.level === 0) return [{ key: 'free', label: t('cast.free'), pay: null }];
  const ways: Way[] = [];
  for (let level = facts.level; level <= MAX_LEVEL; level++) {
    const left = (sheet.spellSlots[level - 1] ?? 0) - (character.slots.used[String(level)] ?? 0);
    if (left > 0) ways.push({ key: `slot:${level}`, label: t('cast.slot', { level: String(level), left: String(left) }), pay: { slot: level } });
  }
  const pact = sheet.pactSlots;
  if (pact && pact.level >= facts.level && pact.count - character.slots.pactUsed > 0) {
    ways.push({ key: 'pact', label: t('cast.pact', { level: String(pact.level), left: String(pact.count - character.slots.pactUsed) }), pay: { pact: true } });
  }
  for (const resource of sheet.resources) {
    if (resource.spell === spell) ways.push({ key: `use:${resource.id}`, label: t('cast.use', { name: resourceName(t, nameOf, resource) }), pay: { use: resource.id } });
  }
  if (facts.ritual) ways.push({ key: 'ritual', label: t('cast.ritual'), pay: { ritual: true } });
  return ways;
}
