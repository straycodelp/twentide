import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { describeStorage } from '../../core/test/storage-contract.ts';
import { SqliteStorage } from '../src/storage.ts';
import { factsOf } from '../../core/test/facts.ts';

describeStorage('SQLite storage', async () => new SqliteStorage(':memory:'));

describe('SQLite storage on disk', () => {
  const dir = mkdtempSync(join(tmpdir(), 'twentide-storage-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('keeps everything across a reopening', async () => {
    const path = join(dir, 'campaign.db');
    const first = new SqliteStorage(path);
    const fact = { epoch: 'E1', seq: 1, prev: 'p', sv: 1, time: 1, kind: 'system', system: { type: 'clamp' }, status: 'accepted', effects: [], sig: 's' } as const;
    await first.append(fact);
    await first.put('k', { a: 1 });
    first.close();
    const second = new SqliteStorage(path);
    expect(await second.lastFact()).toEqual(fact);
    expect(await second.get('k')).toEqual({ a: 1 });
    second.close();
  });

  it('loses no acknowledged fact when the process is killed in the middle of writing', { timeout: 30_000 }, async () => {
    const path = join(dir, 'killed.db');
    const fixtures = new URL('./fixtures/', import.meta.url);
    const child = spawn(process.execPath, ['--import', new URL('extensionless.mjs', fixtures).href, fileURLToPath(new URL('append-until-killed.ts', fixtures)), path]);
    let acknowledged = 0;
    let errors = '';
    child.stderr.on('data', (chunk: Buffer) => (errors += chunk.toString()));
    await new Promise<void>((done, fail) => {
      child.stdout.on('data', (chunk: Buffer) => {
        const lines = chunk.toString().trim().split('\n');
        acknowledged = Number(lines.at(-1));
        // Killed while appending, with no warning: as a power cut is to the database.
        if (acknowledged >= 200) {
          child.kill('SIGKILL');
          done();
        }
      });
      child.once('exit', () => fail(new Error(`the writer stopped by itself: ${errors}`)));
    });
    await new Promise((done) => child.once('exit', done));

    const reopened = new SqliteStorage(path);
    const facts = await factsOf(reopened);
    reopened.close();
    expect(facts.length).toBeGreaterThanOrEqual(acknowledged);
    expect(facts.map((f) => f.seq)).toEqual(facts.map((_, i) => i + 1));
  });
});
