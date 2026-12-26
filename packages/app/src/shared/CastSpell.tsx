// Casting one spell: what pays for it, whether it holds concentration, an effect on the party, a costly component.
import { Sparkles } from 'lucide-react';
import { useState } from 'react';
import { type Character, type DerivedSheet } from '@twentide/core';
import { concentrationId, effectId } from '../ids.ts';
import { Btn, Overlay, Switch, Warning } from '../ui/kit.tsx';
import { useI18n, type Translate } from '../i18n/index.ts';
import { resourceName } from './class-numbers.tsx';
import { FIELD } from '../ui/field.ts';
import { EffectFields, MAX_ROUNDS, whole, type Lasts } from './EffectFields.tsx';
import { useContent } from './content-context.ts';
import type { Party } from './EffectsPanel.tsx';
import { SpellFeatures, useSpellFeatures } from './SpellFeatures.tsx';
import { PayWays, slotOf, slotWays, type Way } from './PayWays.tsx';
import type { Send } from './Play.tsx';
import { RichText } from './RichText.tsx';
import { rollOf, RollText } from './RollText.tsx';
import { isCostly } from './spell-roll.ts';

const COINS = ['pp', 'gp', 'ep', 'sp', 'cp'] as const;
const MAX_COINS = 1_000_000;

/** Who casts, and where. */
export interface CastContext {
  readonly character: Character
  readonly sheet: DerivedSheet
  readonly send: Send
  readonly disabled?: boolean | undefined
  readonly party: readonly Party[]
  /** The fight the author sees, null when none. */
  readonly combat: string | null
  readonly onDone: () => void
}

interface Props extends CastContext {
  readonly spell: string
  /** The class that casts it; null for a spell a feature gives. */
  readonly caster: string | null
  /** The counter picked to pay at first, even with nothing left; absent for the first way there is. */
  readonly counter?: string | undefined
}

export function CastSpell({ character, sheet, spell, caster, counter, send, disabled, party, combat, onDone }: Props) {
  const { t, locale } = useI18n();
  const content = useContent();
  const { nameOf, descOf, spell: factsOf, duration: durationOf } = content;
  const facts = factsOf(spell);
  const proposed = durationOf(spell);
  const beside = useSpellFeatures(character, sheet);
  const ways = facts === null ? [] : waysToCast(character, sheet, spell, facts, t, (id) => nameOf(id, locale));
  const [pick, setPick] = useState(counter === undefined ? '' : `use:${counter}`);
  const [concentrate, setConcentrate] = useState(true);
  const [withEffect, setWithEffect] = useState(facts?.affects === true);
  const [targets, setTargets] = useState<readonly string[]>([character.id]);
  const [rounds, setRounds] = useState(() => String(proposed?.rounds ?? ''));
  const [lasts, setLasts] = useState<Lasts>(proposed?.lasts ?? 'removed');
  const [coins, setCoins] = useState<Record<(typeof COINS)[number], string>>({ pp: '', gp: '', ep: '', sp: '', cp: '' });

  if (facts === null) return null;
  const way = ways.find((w) => w.key === pick) ?? ways[0];
  const duration = whole(rounds, 1, MAX_ROUNDS, null);
  const spend = Object.fromEntries(COINS.map((c) => [c, whole(coins[c], 0, MAX_COINS, 0)]));
  const spendsCoins = COINS.some((c) => (spend[c] ?? 0) > 0);
  const use = way?.pay && 'use' in way.pay ? String(way.pay['use']) : null;
  const slot = slotOf(sheet, way) ?? facts.level;
  const valid = way !== undefined && !beside.short(use) && (rounds === '' || duration !== null) && COINS.every((c) => spend[c] !== null) && (!withEffect || targets.length > 0);

  const cast = (): void => {
    if (!way) return;
    send('castSpell', {
      character: character.id,
      spell,
      class: caster,
      pay: way.pay,
      concentration: facts.concentration && concentrate ? concentrationId() : null,
      effect: withEffect ? { targets: Object.fromEntries(targets.map((id) => [id, effectId()])), duration: duration === null ? null : { rounds: duration, at: proposed?.at ?? 'start' }, lasts } : null,
      coins: spendsCoins ? spend : null,
      combat,
      with: beside.chosen,
    });
    onDone();
  };

  const text = descOf(spell, locale);
  const costly = isCostly(content.entry(spell)?.text['en']?.['material']);
  // Where the pack gives no numbers to roll, the text is what says it: it starts open.
  const untold = rollOf(content, character, sheet, spell, slot) === null;
  const endsConcentration = facts.concentration && concentrate && character.concentration !== null && character.concentration.spell !== spell;
  return (
    <Overlay open onClose={onDone} title={t('cast.title', { spell: nameOf(spell, locale) })}>
      <div className="cast-panel mx-auto flex max-w-md flex-col gap-4">
        {ways.length === 0 ? (
          <p className="m-0 text-sm text-muted-foreground">{t('cast.noWay')}</p>
        ) : (
          <PayWays name={spell} title={t('cast.pay')} ways={ways} picked={way?.key} onPick={setPick} />
        )}
        <RollText character={character} sheet={sheet} spell={spell} slot={slot} />
        <SpellFeatures character={character} beside={beside} />
        {beside.short(use) && <Warning>{t('use.short')}</Warning>}
        {facts.concentration && <Switch checked={concentrate} onChange={setConcentrate} label={t('cast.concentrate')} />}
        {endsConcentration && character.concentration && <Warning>{t('cast.endsConcentration', { spell: nameOf(character.concentration.spell, locale) })}</Warning>}
        <Switch checked={withEffect} onChange={setWithEffect} label={t('cast.effect')} />
        {withEffect && <EffectFields party={party} targets={targets} onTargets={setTargets} rounds={rounds} onRounds={setRounds} lasts={lasts} onLasts={setLasts} />}
        {costly && <details className="rounded-md border border-border p-3">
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
        </details>}
        {text && (
          <details className="rounded-md border border-border p-3" open={untold}>
            <summary className="cursor-pointer text-sm font-medium">{t('cast.text')}</summary>
            <RichText text={text} className="mt-2 text-sm text-muted-foreground" />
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
export function waysToCast(
  character: Character,
  sheet: DerivedSheet,
  spell: string,
  facts: { readonly level: number, readonly ritual: boolean },
  t: Translate,
  nameOf: (id: string) => string,
): Way[] {
  if (facts.level === 0) return [{ key: 'free', label: t('cast.free'), pay: null }];
  const ways: Way[] = sheet.grantedSpells.some((g) => g.spell === spell && g.atWill) ? [{ key: 'free', label: t('cast.atWill'), pay: null }] : [];
  ways.push(...slotWays(character, sheet, facts.level, t));
  for (const resource of sheet.resources) {
    if (resource.spell === spell || resource.casts?.includes(spell) === true) ways.push({ key: `use:${resource.id}`, label: t('cast.use', { name: resourceName(t, nameOf, resource) }), pay: { use: resource.id } });
  }
  if (facts.ritual) ways.push({ key: 'ritual', label: t('cast.ritual'), pay: { ritual: true } });
  return ways;
}
