// Which player of a campaign an account is. It is learned from a device already admitted that is signed in, and lets
// the account's other devices in; the campaign itself knows of no account.
import type { DatabaseSync } from 'node:sqlite';
import { Statements } from './statements.ts';

export const PLAYERS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS players (
    campaign TEXT NOT NULL REFERENCES campaigns (slug) ON DELETE CASCADE,
    account TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
    person TEXT NOT NULL,
    name TEXT NOT NULL,
    PRIMARY KEY (campaign, account)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS players_account ON players (account);
`;

/** The player an account is in a campaign, by the names the campaign gives them. */
export interface Player {
  readonly person: string
  readonly name: string
}

/** A campaign an account plays in. */
export interface PlayingIn {
  readonly slug: string
  readonly name: string
  /** The name of the player. */
  readonly player: string
}

export class Players {
  readonly #sql: Statements;

  constructor(db: DatabaseSync) {
    this.#sql = new Statements(db);
  }

  /** Ties `account` to a player; false when it already was, to them or to another, which stands while that one plays. */
  tie(campaign: string, account: string, { person, name }: Player): boolean {
    return this.#sql.run('INSERT INTO players (campaign, account, person, name) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING', campaign, account, person, name) > 0;
  }

  of(campaign: string, account: string): Player | null {
    return (this.#sql.get('SELECT person, name FROM players WHERE campaign = ? AND account = ?', campaign, account) as unknown as Player | undefined) ?? null;
  }

  /** Forgets the accounts of whoever is not among the players the campaign has now. */
  keep(campaign: string, players: readonly string[]): void {
    this.#sql.run('DELETE FROM players WHERE campaign = ? AND person NOT IN (SELECT value FROM json_each(?))', campaign, JSON.stringify(players));
  }

  /** The campaigns `account` plays in, by name. */
  campaignsOf(account: string): PlayingIn[] {
    return this.#sql.all('SELECT c.slug, c.name, p.name AS player FROM players p JOIN campaigns c ON c.slug = p.campaign WHERE p.account = ? ORDER BY c.name, c.slug', account) as unknown as PlayingIn[];
  }
}
