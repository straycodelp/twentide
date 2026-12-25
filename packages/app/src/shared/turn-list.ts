// What a character can do with an action, a bonus action or a reaction, the likeliest first.
import type { AttackSheet } from '@twentide/core';
import type { Activation } from './activation.ts';

export type TurnItem =
  | { readonly kind: 'attack', readonly attack: AttackSheet }
  | { readonly kind: 'spell', readonly id: string, readonly caster: string | null }
  | { readonly kind: 'feature', readonly id: string };

export interface TurnSources {
  readonly attacks: readonly AttackSheet[]
  /** Features, traits and feats. */
  readonly features: readonly string[]
  readonly spells: readonly { readonly id: string, readonly caster: string | null }[]
  /** The best of the classes that cast; null for who casts with none. */
  readonly spellAttackBonus: number | null
  readonly takes: (id: string) => readonly Activation[]
  /** A spell's level. */
  readonly level: (id: string) => number
  /** Whether a spell deals damage or heals. */
  readonly harms: (id: string) => boolean
  /** Whether something can pay for a spell now. */
  readonly payable: (id: string) => boolean
}

/** With this mastery the second light weapon strikes within the Attack action. */
const NICK = /\/mastery-nick$/;

export const takenBy = (attack: AttackSheet): Activation => (attack.offHand && !NICK.test(attack.mastery ?? '') ? 'bonus' : 'action');

type Spell = Extract<TurnItem, { kind: 'spell' }>;

/**
 * With an action, who casts better than they strike leads with a cantrip, the strongest spells
 * and the others that take a slot; the rest with their weapons. With the rest, weapons, then features, then spells.
 */
export function turnList(activation: Activation, sources: TurnSources): TurnItem[] {
  const { takes, level, harms, payable, spellAttackBonus } = sources;
  const attacks = sources.attacks.filter((a) => takenBy(a) === activation);
  const weapons = attacks.map((attack): TurnItem => ({ kind: 'attack', attack }));
  const features = sources.features.filter((id) => takes(id).includes(activation)).map((id): TurnItem => ({ kind: 'feature', id }));
  const spells = sources.spells
    .filter((s) => takes(s.id).includes(activation))
    .map((s): Spell => ({ kind: 'spell', ...s }))
    .toSorted((a, b) => level(a.id) - level(b.id));
  const usable = spells.filter((s) => payable(s.id));
  const spent = spells.filter((s) => !payable(s.id));
  if (activation !== 'action') return [...weapons, ...features, ...usable, ...spent];
  const cantrip = usable.find((s) => level(s.id) === 0 && harms(s.id));
  const strong = usable.filter((s) => level(s.id) > 0 && harms(s.id)).toSorted((a, b) => level(b.id) - level(a.id));
  const magic = [...(cantrip ? [cantrip] : []), ...strong];
  const casts = spellAttackBonus !== null && attacks.every((a) => a.attackBonus < spellAttackBonus);
  // The pack does not say of every spell that it harms: a mage casts it before striking with a staff all the same.
  const others = casts ? usable.filter((s) => level(s.id) > 0 && !harms(s.id)).toReversed() : [];
  const led = casts ? [...magic, ...others, ...weapons] : [...weapons, ...magic];
  const rest = usable.filter((s) => !magic.includes(s) && !others.includes(s));
  const cantrips = rest.filter((s) => level(s.id) === 0 && harms(s.id));
  return [...led, ...cantrips, ...features, ...rest.filter((s) => !cantrips.includes(s)), ...spent];
}
