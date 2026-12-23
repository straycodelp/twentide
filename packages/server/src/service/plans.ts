// The plan of an account: how many campaigns it may make, how many players each may have, how much space they take in
// all, and until when. The service ends no plan by itself and asks for no payment: whoever runs it gives them.
import type { DatabaseSync } from 'node:sqlite';
import { Statements } from './statements.ts';

const DAY_MS = 24 * 60 * 60_000;
const MB = 1024 * 1024;
const UNITS: Readonly<Record<string, number>> = { MB, GB: 1024 * MB };

export const PLANS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS plans (
    account TEXT NOT NULL PRIMARY KEY REFERENCES accounts (id) ON DELETE CASCADE,
    campaigns INTEGER,
    players INTEGER,
    space INTEGER,
    until INTEGER
  ) WITHOUT ROWID;
`;

/** In each, null is no limit. */
export interface Plan {
  readonly campaigns: number | null
  /** For each campaign, the DM not counted. */
  readonly players: number | null
  /** Bytes, for all the campaigns together. */
  readonly space: number | null
  /** The first moment it no longer holds. */
  readonly until: number | null
}

export const NO_LIMITS: Plan = { campaigns: null, players: null, space: null, until: null };

/** What a plan keeps an account from doing. */
export type PlanLimit = 'campaigns' | 'space' | 'lapsed';

/** The plan of the account does not let it do this. */
export class PlanRefused extends Error {
  override readonly name = 'PlanRefused';
  readonly limit: PlanLimit;

  constructor(limit: PlanLimit) {
    super(`the plan of the account does not allow it: ${limit}`);
    this.limit = limit;
  }
}

function readCount(text: string): number | null {
  if (!/^\d{1,6}$/.test(text)) return null;
  return Number(text);
}

function readSpace(text: string): number | null {
  const [, digits, unit = ''] = /^(\d{1,6})(MB|GB)$/i.exec(text) ?? [];
  const bytes = UNITS[unit.toUpperCase()];
  return digits === undefined || bytes === undefined ? null : Number(digits) * bytes;
}

/** A day is counted whole, in UTC. */
function readUntil(text: string): number | null {
  const at = /^\d{4}-\d{2}-\d{2}$/.test(text) ? Date.parse(`${text}T00:00:00Z`) : Number.NaN;
  // `Date.parse` takes 30 February for a day of March.
  return Number.isNaN(at) || new Date(at).toISOString().slice(0, 10) !== text ? null : at + DAY_MS;
}

const READERS: Readonly<Record<keyof Plan, { readonly read: (text: string) => number | null, readonly like: string }>> = {
  campaigns: { read: readCount, like: '3' },
  players: { read: readCount, like: '6' },
  space: { read: readSpace, like: '500MB' },
  until: { read: readUntil, like: '2027-12-31, its last day' },
};

const isField = (name: string): name is keyof Plan => Object.hasOwn(READERS, name);

/** `plan` with what `words` say, each as `campaigns=3`; `none` is no limit. Throws, saying what it cannot read. */
export function changePlan(plan: Plan, words: readonly string[]): Plan {
  return words.reduce((changed, word) => {
    const [name = '', value = '', ...rest] = word.split('=');
    if (!isField(name) || rest.length > 0) throw new Error(`"${word}" is not one of ${Object.keys(READERS).join(', ')}, as campaigns=3`);
    const read = value === 'none' ? null : READERS[name].read(value);
    if (read === null && value !== 'none') throw new Error(`"${word}": it is given as ${name}=${READERS[name].like}, or ${name}=none`);
    return { ...changed, [name]: read };
  }, plan);
}

/** A plan in the words that give it. */
export function planText({ campaigns, players, space, until }: Plan): string {
  const bytes = space === null ? 'none' : `${Math.round(space / MB)}MB`;
  return `campaigns=${campaigns ?? 'none'} players=${players ?? 'none'} space=${bytes} until=${until === null ? 'none' : new Date(until - DAY_MS).toISOString().slice(0, 10)}`;
}

export class Plans {
  readonly #sql: Statements;

  constructor(db: DatabaseSync) {
    this.#sql = new Statements(db);
  }

  /** The plan given to `account`; null when it has none of its own. */
  of(account: string): Plan | null {
    return (this.#sql.get('SELECT campaigns, players, space, until FROM plans WHERE account = ?', account) as unknown as Plan | undefined) ?? null;
  }

  give(account: string, { campaigns, players, space, until }: Plan): void {
    this.#sql.run('INSERT INTO plans (account, campaigns, players, space, until) VALUES (?, ?, ?, ?, ?) ON CONFLICT (account) DO UPDATE SET campaigns = excluded.campaigns, players = excluded.players, space = excluded.space, until = excluded.until', account, campaigns, players, space, until);
  }

  /** The account goes back to what an account without a plan may do. */
  takeAway(account: string): void {
    this.#sql.run('DELETE FROM plans WHERE account = ?', account);
  }
}
