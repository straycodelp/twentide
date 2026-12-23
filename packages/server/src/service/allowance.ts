// What the plan of an account still lets it do, and so what each campaign it made may do. What is there already is never
// taken away: past a limit nothing is added, and past the end of a plan the campaigns can be read and saved.
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { NO_TERMS, type Terms } from '../terms.ts';
import type { ServiceDatabase } from './database.ts';
import type { Plan, PlanLimit } from './plans.ts';

/** How long a campaign that was open when the plan ended may stay so: longer than any session. */
export const LAST_SESSION_MS = 24 * 60 * 60_000;
/** Bytes past its space at which the campaigns of an account can only be read. Playing takes little, and years to get here. */
export const PLAY_ROOM = 64 * 1024 * 1024;

/** What an account has of what its plan gives. */
export interface PlanUse {
  readonly plan: Plan
  /** Campaigns made. */
  readonly campaigns: number
  /** Bytes they take up. */
  readonly space: number
  readonly lapsed: boolean
}

export interface AllowanceOptions {
  readonly database: ServiceDatabase
  /** The folder of a campaign. */
  readonly dirOf: (slug: string) => string
  /** The plan of the accounts that were given none. */
  readonly plan: Plan
}

/** The bytes of the files in a folder; what goes away while it is counted is not there. */
export function sizeOf(folder: string): number {
  let size = 0;
  try {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      size += entry.isDirectory() ? sizeOf(path) : (statSync(path, { throwIfNoEntry: false })?.size ?? 0);
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  return size;
}

const hasEnded = ({ until }: Plan, now: number): boolean => until !== null && now >= until;

export class Allowance {
  readonly #options: AllowanceOptions;

  constructor(options: AllowanceOptions) {
    this.#options = options;
  }

  planOf(account: string): Plan {
    return this.#options.database.plans.of(account) ?? this.#options.plan;
  }

  use(account: string): PlanUse {
    const plan = this.planOf(account);
    return { plan, campaigns: this.#options.database.madeCount(account), space: this.#spaceOf(account), lapsed: hasEnded(plan, Date.now()) };
  }

  /** What keeps `account` from having one more campaign, with `making` on their way; null when it may. */
  refusesCampaign(account: string, making: number): PlanLimit | null {
    const plan = this.planOf(account);
    if (hasEnded(plan, Date.now())) return 'lapsed';
    if (plan.campaigns !== null && this.#options.database.madeCount(account) + making >= plan.campaigns) return 'campaigns';
    return this.#room(account, plan) > 0 ? null : 'space';
  }

  /** The bytes `account` may still send. */
  room(account: string): number {
    return this.#room(account, this.planOf(account));
  }

  /** The bytes that may be sent to a campaign. The space is of who made it, whoever sends. */
  roomIn(slug: string): number {
    const maker = this.#options.database.makerOf(slug);
    return maker === null ? Infinity : this.room(maker);
  }

  /** What a campaign may do. `opened`: when it was, if it is open; a session is never cut by the end of a plan. */
  termsOf(slug: string, opened: number | null): Terms {
    const maker = this.#options.database.makerOf(slug);
    if (maker === null) return NO_TERMS;
    const plan = this.planOf(maker);
    const now = Date.now();
    const lastSession = plan.until !== null && opened !== null && opened < plan.until && now < plan.until + LAST_SESSION_MS;
    if (hasEnded(plan, now) && !lastSession) return { players: plan.players, readOnly: 'lapsed' };
    return { players: plan.players, readOnly: this.#room(maker, plan) <= -PLAY_ROOM ? 'space' : null };
  }

  #room(account: string, { space }: Plan): number {
    return space === null ? Infinity : space - this.#spaceOf(account);
  }

  #spaceOf(account: string): number {
    const { database, dirOf } = this.#options;
    return database.madeBy(account).reduce((sum, slug) => sum + sizeOf(dirOf(slug)), 0);
  }
}
