import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { describeStorage } from '../../core/test/storage-contract.ts';
import { SqliteStorage } from '../src/storage.ts';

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
});
