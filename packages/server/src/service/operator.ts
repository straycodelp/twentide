// The commands of whoever runs the service on the accounts, beside a running service or not. What they say is for them.
import { join } from 'node:path';
import { eventLine, readLogWords } from './access-log.ts';
import type { Account } from './accounts.ts';
import { Allowance, type PlanUse } from './allowance.ts';
import type { ServiceDatabase } from './database.ts';
import { changePlan, planText, type Plan } from './plans.ts';
import { CAMPAIGNS_DIR } from './service.ts';
import { mark } from './unrecorded.ts';

const MB = 1024 * 1024;
const DAY_MS = 24 * 60 * 60_000;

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
    const before = this.#given(account.id);
    if (words.join() === 'default') plans.takeAway(account.id);
    else if (words.length > 0) plans.give(account.id, changePlan(this.#allowance.planOf(account.id), words));
    const after = this.#given(account.id);
    if (after !== before) accounts.record({ action: 'changePlan', account: account.id, session: null, client: null, detail: `${before} -> ${after}` });
    return this.#line(account);
  }

  /** Deletes the account of `email` with the campaigns only it is the DM of, once `words` say yes; until then it only says what would go. */
  remove(email: string, words: readonly string[]): string {
    const { database, dir } = this.#options;
    const account = database.accounts.find(email);
    if (!account) throw new Error(`${email} has no account`);
    if (words.length === 0) {
      const names = database.campaignsOf(account.id).filter(({ slug }) => database.goingWith(account.id).includes(slug)).map(({ slug, name }) => `${name} (${slug})`);
      return `${email} would be deleted, with ${names.length === 0 ? 'no campaign' : `these campaigns: ${names.join(', ')}`}. Nothing brings them back: to do it, delete ${email} yes`;
    }
    if (words.join(' ') !== 'yes') throw new Error(`"${words.join(' ')}": to delete it, delete ${email} yes`);
    const { length } = database.removeAccount(account, (slug) => mark(join(dir, CAMPAIGNS_DIR, slug)));
    database.accounts.record({ action: 'deleteAccount', account: account.id, session: null, client: null, detail: `campaigns=${length}` });
    const said = `${email} is deleted, campaigns: ${length}. Their files go within a minute, or when the service starts.`;
    return this.#clearTraces() ? said : `${said} The address stays in the files of the service database until the service is restarted.`;
  }

  /** False when what was deleted is still in the files. The account is deleted all the same. */
  #clearTraces(): boolean {
    try {
      return this.#options.database.clearTraces();
    } catch (error) {
      console.error(error);
      return false;
    }
  }

  /** What happened, as `words` ask for it, a line each. */
  log(words: readonly string[]): string[] {
    const { accounts } = this.#options.database;
    const { email, days, ...asked } = readLogWords(words);
    const account = email === undefined ? undefined : accounts.find(email);
    if (account === null) throw new Error(`${email} has no account`);
    const found = accounts.events({ ...asked, ...(account && { account: account.id }), since: Date.now() - days * DAY_MS });
    return found.length === 0 ? [`nothing in the last ${days} days`] : found.map(eventLine);
  }

  /** The plan `account` was given, in words. */
  #given(account: string): string {
    const plan = this.#options.database.plans.of(account);
    return plan === null ? 'default' : planText(plan);
  }

  #line({ id, email }: Account): string {
    return `${email}: ${useText(this.#allowance.use(id), this.#options.database.plans.of(id) !== null)}`;
  }
}
