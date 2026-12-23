// What was picked and waits to be confirmed. Each has an id of its own: two windows on one campaign confirm each what it
// was shown.
import { randomBytes } from 'node:crypto';

const ID_BYTES = 16;
const KEPT = 16;

export class Picks<T> {
  readonly #what: string;
  readonly #kept = new Map<string, T>();

  /** `what` names it in the errors. */
  constructor(what: string) {
    this.#what = what;
  }

  add(picked: T): string {
    const id = randomBytes(ID_BYTES).toString('base64url');
    this.#kept.set(id, picked);
    const [oldest] = this.#kept.keys();
    if (this.#kept.size > KEPT && oldest !== undefined) this.#kept.delete(oldest);
    return id;
  }

  /** Throws when it was not picked, or was confirmed already. */
  get(id: unknown): T {
    const found = typeof id === 'string' ? this.#kept.get(id) : undefined;
    if (found === undefined) throw new Error(`no ${this.#what} was picked`);
    return found;
  }

  delete(id: unknown): void {
    if (typeof id === 'string') this.#kept.delete(id);
  }
}
