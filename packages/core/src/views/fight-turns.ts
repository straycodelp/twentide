// The round and the turn of a fight each fact happened in, from the facts alone, though the first ones may be missing.
import type { Json } from '../encoding/json.ts';
import type { Fact } from '../log/types.ts';
import type { CampaignState, Combat, Combatant } from '../state/types.ts';

/**
 * A stretch of the log with one turn. What is not known yet is undefined: the next change says what was there before,
 * and the state what is there at the end.
 */
export interface Moment {
  /** Null outside a fight. */
  fight: string | null | undefined
  round: number | undefined
  turn: string | null | undefined
}

/** What is known of a combatant, also after it left. */
export type Fighter = { readonly kind: 'character', readonly character: string, readonly hidden: boolean } | { readonly kind: 'monster', readonly name: string, readonly hidden: boolean };

const fighterOf = (c: Combatant): Fighter => (c.kind === 'character' ? { kind: 'character', character: c.character, hidden: c.reveal === 'hidden' } : { kind: 'monster', name: c.name, hidden: c.reveal === 'hidden' });

export class FightTurns {
  readonly #fighters = new Map<string, Fighter>();
  /** Those with something still unknown, the current one last. */
  #open: Moment[] = [];
  #now: Moment = { fight: undefined, round: undefined, turn: undefined };

  constructor() {
    this.#open.push(this.#now);
  }

  /** Follows `fact`, and says the moment it belongs to: the turn it closes, or the fight it begins. */
  read(fact: Fact): Moment {
    const before = this.#now;
    if (fact.status !== 'accepted') return before;
    for (const e of fact.effects) {
      if (e.path[0] !== 'combat' || e.op === 'add') continue;
      const value = e.op === 'drop' ? null : e.value;
      const [, field, id, part] = e.path;
      if (field === undefined) this.#fight(value as unknown as Combat | null, e.prev as unknown as Combat | null);
      else if (field === 'turn') this.#change({ turn: value as string | null }, { turn: e.prev as string | null });
      else if (field === 'round') this.#change({ round: value as number }, { round: e.prev as number });
      else if (field === 'combatants' && id !== undefined) this.#fighter(id, part, value, e.prev);
    }
    return before.fight === null ? this.#now : before;
  }

  /** What no later fact told is as the state has it now. */
  settle({ combat }: Pick<CampaignState, 'combat'>): void {
    this.#learn(combat);
    this.#fill(combat ? { fight: combat.id, round: combat.round, turn: combat.turn } : { fight: null });
  }

  fighter(id: string): Fighter | undefined {
    return this.#fighters.get(id);
  }

  #fight(value: Combat | null, prev: Combat | null): void {
    this.#learn(prev);
    this.#learn(value);
    const as = (c: Combat | null): Moment => (c ? { fight: c.id, round: c.round, turn: c.turn } : { fight: null, round: undefined, turn: undefined });
    this.#change(as(value), as(prev));
  }

  #learn(combat: Combat | null): void {
    for (const [id, c] of Object.entries(combat?.combatants ?? {})) this.#fighters.set(id, fighterOf(c));
  }

  #fighter(id: string, part: string | undefined, value: Json, prev: Json | null): void {
    const known = this.#fighters.get(id);
    if (part === undefined) {
      const c = (value ?? prev) as unknown as Combatant | null;
      if (c) this.#fighters.set(id, fighterOf(c));
    } else if (known) {
      if (part === 'name' && known.kind === 'monster') this.#fighters.set(id, { ...known, name: String(value) });
      if (part === 'reveal') this.#fighters.set(id, { ...known, hidden: value === 'hidden' });
    }
  }

  #change(to: Partial<Moment>, from: Partial<Moment>): void {
    this.#fill(from);
    this.#now = { ...this.#now, ...to };
    this.#open.push(this.#now);
  }

  #fill(from: Partial<Moment>): void {
    for (const m of this.#open) {
      if (m.fight === undefined) m.fight = from.fight;
      m.round ??= from.round;
      if (m.turn === undefined) m.turn = from.turn;
    }
    this.#open = this.#open.filter((m) => m.fight === undefined || (m.fight !== null && (m.round === undefined || m.turn === undefined)));
  }
}
