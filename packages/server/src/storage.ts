// Storage over SQLite through `node:sqlite`. One database file per campaign; WAL with full sync, so an
// append is durable when it resolves.
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { setImmediate as othersTurn } from 'node:timers/promises';
import { canonicalJson, commandKey, type CommandKey, type EpochId, type Fact, type Json, type LogPoint, type Snapshot, type Storage } from '@twentide/core';

export const SCHEMA_VERSION = 1;
/** How much of the log is read before others get their turn, in characters. */
const PIECE_LENGTH = 1024 * 1024;

/** The database was written by a newer program: nothing is wrong with it. */
export class NewerDatabaseError extends Error {
  override readonly name = 'NewerDatabaseError';
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS facts (
    id INTEGER PRIMARY KEY,
    epoch TEXT NOT NULL,
    seq INTEGER NOT NULL,
    body TEXT NOT NULL,
    UNIQUE (epoch, seq)
  );
  CREATE TABLE IF NOT EXISTS command_facts (
    command TEXT NOT NULL,
    fact INTEGER NOT NULL REFERENCES facts (id),
    PRIMARY KEY (command, fact)
  ) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS snapshot (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    body TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS packs (hash TEXT PRIMARY KEY, bytes BLOB NOT NULL) WITHOUT ROWID;
`;

/** What stands in a database of ours: its tables, each as it was written. */
export function ownSchema(): ReadonlySet<string> {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(SCHEMA);
    return new Set(schemaOf(db));
  } finally {
    db.close();
  }
}

/** The definitions in a database. The indexes SQLite makes by itself have none. */
export const schemaOf = (db: DatabaseSync): string[] => db.prepare('SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL').all().map((row) => String(row['sql']));

interface Statements {
  readonly insertFact: StatementSync
  readonly insertCommand: StatementSync
  readonly putSnapshot: StatementSync
  readonly factId: StatementSync
  readonly factsAfter: StatementSync
  readonly factsBefore: StatementSync
  readonly lastFact: StatementSync
  readonly epochStart: StatementSync
  readonly commandFacts: StatementSync
  readonly snapshot: StatementSync
  readonly get: StatementSync
  readonly put: StatementSync
  readonly getPack: StatementSync
  readonly putPack: StatementSync
}

const parse = <T>(row: unknown, column = 'body'): T => JSON.parse(String((row as Record<string, unknown>)[column])) as T;

export class SqliteStorage implements Storage {
  readonly #db: DatabaseSync;
  readonly #sql: Statements;

  /** Opens or creates the database at `path` (`:memory:` for tests). */
  constructor(path: string) {
    this.#db = new DatabaseSync(path);
    // A file that cannot be read must be let go, so it can be moved aside and restored over.
    try {
      this.#db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;');
      const version = Number((this.#db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version);
      if (version > SCHEMA_VERSION) throw new NewerDatabaseError(`the database was written by a newer version (schema ${version})`);
      this.#db.exec(SCHEMA);
      this.#db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
      const p = (sql: string): StatementSync => this.#db.prepare(sql);
      this.#sql = {
        insertFact: p('INSERT INTO facts (epoch, seq, body) VALUES (?, ?, ?)'),
        insertCommand: p('INSERT OR IGNORE INTO command_facts (command, fact) VALUES (?, ?)'),
        putSnapshot: p('INSERT INTO snapshot (id, body) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET body = excluded.body'),
        factId: p('SELECT id FROM facts WHERE epoch = ? AND seq = ?'),
        factsAfter: p('SELECT id, body FROM facts WHERE id > ? ORDER BY id'),
        factsBefore: p('SELECT body FROM facts ORDER BY id DESC LIMIT ?'),
        lastFact: p('SELECT body FROM facts ORDER BY id DESC LIMIT 1'),
        epochStart: p('SELECT body FROM facts WHERE epoch = ? AND seq = 1'),
        commandFacts: p('SELECT f.body FROM command_facts c JOIN facts f ON f.id = c.fact WHERE c.command = ? ORDER BY f.id'),
        snapshot: p('SELECT body FROM snapshot WHERE id = 1'),
        get: p('SELECT value FROM kv WHERE key = ?'),
        put: p('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value'),
        getPack: p('SELECT bytes FROM packs WHERE hash = ?'),
        putPack: p('INSERT INTO packs (hash, bytes) VALUES (?, ?) ON CONFLICT (hash) DO UPDATE SET bytes = excluded.bytes'),
      };
    } catch (error) {
      this.#db.close();
      throw error;
    }
  }

  async append(fact: Fact, snapshot?: Snapshot): Promise<void> {
    this.#db.exec('BEGIN IMMEDIATE');
    try {
      const { lastInsertRowid } = this.#sql.insertFact.run(fact.epoch, fact.seq, canonicalJson(fact as unknown as Json));
      const keys = new Set<CommandKey>();
      if (fact.command) keys.add(commandKey(fact.command));
      if (fact.resolves) keys.add(fact.resolves);
      for (const key of keys) this.#sql.insertCommand.run(key, lastInsertRowid);
      if (snapshot) this.#sql.putSnapshot.run(canonicalJson(snapshot as unknown as Json));
      this.#db.exec('COMMIT');
    } catch (error) {
      this.#db.exec('ROLLBACK');
      throw error;
    }
  }

  async *facts(after: LogPoint | null): AsyncGenerator<Fact> {
    let from = 0;
    if (after) {
      const row = this.#sql.factId.get(after.epoch, after.seq) as { id: number } | undefined;
      if (!row) throw new Error(`no fact at ${after.epoch}:${after.seq}`);
      from = row.id;
    }
    for (;;) {
      const piece = this.#pieceAfter(from);
      const last = piece.at(-1);
      if (!last) return;
      for (const { body } of piece) yield JSON.parse(body) as Fact;
      from = last.id;
      await othersTurn();
    }
  }

  /** The next facts, as they are written: at least one, when there is any. */
  #pieceAfter(id: number): { readonly id: number, readonly body: string }[] {
    const piece: { readonly id: number, readonly body: string }[] = [];
    let length = 0;
    for (const row of this.#sql.factsAfter.iterate(id)) {
      const { id: at, body } = row as { id: number, body: string };
      piece.push({ id: at, body });
      length += body.length;
      if (length >= PIECE_LENGTH) break;
    }
    return piece;
  }

  async recentFacts({ count, length }: { readonly count: number, readonly length: number }): Promise<Fact[]> {
    const facts: Fact[] = [];
    let left = length;
    for (const row of this.#sql.factsBefore.iterate(count)) {
      const { body } = row as { body: string };
      left -= body.length;
      if (left < 0) break;
      facts.unshift(JSON.parse(body) as Fact);
    }
    return facts;
  }

  async lastFact(): Promise<Fact | null> {
    const row = this.#sql.lastFact.get();
    return row ? parse<Fact>(row) : null;
  }

  async epochStart(epoch: EpochId): Promise<Fact | null> {
    const row = this.#sql.epochStart.get(epoch);
    return row ? parse<Fact>(row) : null;
  }

  async commandFacts(key: CommandKey): Promise<Fact[]> {
    return this.#sql.commandFacts.all(key).map((row) => parse<Fact>(row));
  }

  async readSnapshot(): Promise<Snapshot | null> {
    const row = this.#sql.snapshot.get();
    return row ? parse<Snapshot>(row) : null;
  }

  async get(key: string): Promise<Json> {
    const row = this.#sql.get.get(key);
    return row ? parse<Json>(row, 'value') : null;
  }

  async put(key: string, value: Json): Promise<void> {
    this.#sql.put.run(key, canonicalJson(value));
  }

  /** Writes all of them or none. */
  putAll(entries: Readonly<Record<string, Json>>): void {
    this.#db.exec('BEGIN IMMEDIATE');
    try {
      for (const [key, value] of Object.entries(entries)) this.#sql.put.run(key, canonicalJson(value));
      this.#db.exec('COMMIT');
    } catch (error) {
      this.#db.exec('ROLLBACK');
      throw error;
    }
  }

  async getPack(hash: string): Promise<Uint8Array | null> {
    const row = this.#sql.getPack.get(hash) as { bytes: Uint8Array } | undefined;
    return row ? new Uint8Array(row.bytes) : null;
  }

  async putPack(hash: string, bytes: Uint8Array): Promise<void> {
    this.#sql.putPack.run(hash, bytes);
  }

  /** Forgets the packs but those of `hashes`, and gives their room back to the disk. */
  keepPacks(hashes: readonly string[]): void {
    const { changes } = this.#db.prepare('DELETE FROM packs WHERE hash NOT IN (SELECT value FROM json_each(?))').run(JSON.stringify(hashes));
    if (Number(changes) > 0) this.#db.exec('VACUUM; PRAGMA wal_checkpoint(TRUNCATE);');
  }

  /** The next opening reads the whole log. */
  dropSnapshot(): void {
    this.#db.exec('DELETE FROM snapshot');
  }

  /** A consistent copy of the whole database in a new file at `path`. */
  copyTo(path: string): void {
    this.#db.prepare('VACUUM INTO ?').run(path);
  }

  close(): void {
    this.#db.close();
  }
}
