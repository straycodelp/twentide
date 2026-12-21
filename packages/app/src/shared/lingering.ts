// Effects with a duration that no fight counts yet: put before the first turn, they start from it.
import type { ActiveEffect, CharacterId } from '@twentide/core';

export interface Lingering {
  readonly group: string
  readonly what: { readonly entry: string } | { readonly name: string }
  /** The names of those who have it. */
  readonly on: readonly string[]
  readonly rounds: number
  /** Whose concentration holds it, which ends with it. */
  readonly concentrating: CharacterId | null
}

interface Holder {
  readonly name: string
  readonly concentration: { readonly id: string } | null
  readonly effects: Readonly<Record<string, ActiveEffect>>
}

/** One for each casting, on every character that has it. */
export function lingeringOf(characters: Readonly<Record<CharacterId, Holder>>): readonly Lingering[] {
  const waiting = Object.values(characters).flatMap((c) => Object.values(c.effects).flatMap((e) => (e.duration !== null && e.ends === null ? [{ on: c.name, effect: e, rounds: e.duration.rounds }] : [])));
  return [...new Set(waiting.map((w) => w.effect.group))].flatMap((group) => {
    const held = waiting.filter((w) => w.effect.group === group);
    const [first] = held;
    if (!first) return [];
    const { source, cause, concentration } = first.effect;
    const caster = cause !== null && 'character' in cause ? cause.character : null;
    const holds = caster !== null && concentration !== null && Object.hasOwn(characters, caster) && characters[caster]?.concentration?.id === concentration;
    return [{ group, what: source.kind === 'custom' ? { name: source.name } : { entry: source.entry }, on: held.map((w) => w.on), rounds: first.rounds, concentrating: holds ? caster : null }];
  });
}
