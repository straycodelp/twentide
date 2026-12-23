// The commands of whoever runs the service on the accounts, beside a running service or not. What they say is for them.
import { join } from 'node:path';
import type { Account } from './accounts.ts';
import { Allowance, type PlanUse } from './allowance.ts';
import type { ServiceDatabase } from './database.ts';
import { changePlan, planText, type Plan } from './plans.ts';
import { CAMPAIGNS_DIR } from './service.ts';

const MB = 1024 * 1024;

export interface OperatorOptions {
  readonly database: ServiceDatabase
  /** The folder of the service's data. */
  readonly dir: string
  /** The plan of the accounts that were given none. */
  readonly plan: Plan
}

const useText = ({ plan, campaigns, space, lapsed }: PlanUse, own: boolean): string =>
  `${planText(plan)}${own ? '' : ' (no plan of its own)'}; has campaigns=${campaigns} space=${Math.ceil(space / MB)}MB${lapsed ? '; ENDED' : ''}`;

export class Operator {
  readonly #options: OperatorOptions;
  readonly #allowance: Allowance;

  constructor(options: OperatorOptions) {
    this.#options = options;
    this.#allowance = new Allowance({ ...options, dirOf: (slug) => join(options.dir, CAMPAIGNS_DIR, slug) });
  }

  /** The plan of every account and what it has, a line each. */
  plans(): string[] {
    return this.#options.database.accounts.all().map((account) => this.#line(account));
  }

  /** Changes the plan of `email` as `words` say, `default` to take it away, and returns the plan as it then is; without words it only says it. */
  plan(email: string, words: readonly string[]): string {
    const { accounts, plans } = this.#options.database;
    // Not made here: a mistyped address would have a plan nobody uses.
    const account = accounts.find(email);
    if (!account) throw new Error(`${email} has no account: invite it first`);
    if (words.join() === 'default') plans.takeAway(account.id);
    else if (words.length > 0) plans.give(account.id, changePlan(this.#allowance.planOf(account.id), words));
    return this.#line(account);
  }

  #line({ id, email }: Account): string {
    return `${email}: ${useText(this.#allowance.use(id), this.#options.database.plans.of(id) !== null)}`;
  }
}
