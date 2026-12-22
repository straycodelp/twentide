// The service key: what it seals, for whom, and how it is changed.
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { campaignKeys, parseServiceKeys, ServiceDatabase, serviceSealer, takeLock } from '../../src/service/index.ts';

const dir = mkdtempSync(join(tmpdir(), 'twentide-keys-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const line = (): string => randomBytes(32).toString('base64url');
const plain = new TextEncoder().encode('the seeds of a campaign');

describe('the service key', () => {
  it('opens what it sealed, for that campaign alone', async () => {
    const keys = parseServiceKeys(line());
    const sealed = await serviceSealer(campaignKeys(keys, 'one')).seal(plain);
    expect(Buffer.from(sealed).includes(Buffer.from(plain))).toBe(false);
    expect(await serviceSealer(campaignKeys(keys, 'one')).open(sealed)).toEqual(plain);
    await expect(serviceSealer(campaignKeys(keys, 'two')).open(sealed)).rejects.toThrow();
  });

  it('refuses what was changed or cut', async () => {
    const sealer = serviceSealer(parseServiceKeys(line()));
    const sealed = await sealer.seal(plain);
    for (const at of [0, 1, 10, 25, sealed.length - 1]) {
      const changed = sealed.map((byte, i) => (i === at ? byte ^ 1 : byte));
      await expect(sealer.open(changed), `byte ${at}`).rejects.toThrow();
    }
    await expect(sealer.open(sealed.subarray(0, 20))).rejects.toThrow('not sealed by this service');
  });

  it('is changed by writing a new one above it', async () => {
    const [old, fresh] = [line(), line()];
    const before = await serviceSealer(parseServiceKeys(old)).seal(plain);
    const both = serviceSealer(parseServiceKeys(`${fresh}\r\n${old}\n`));
    expect(await both.open(before)).toEqual(plain);
    const after = await both.seal(plain);
    expect(await serviceSealer(parseServiceKeys(fresh)).open(after)).toEqual(plain);
    await expect(serviceSealer(parseServiceKeys(fresh)).open(before)).rejects.toThrow('is missing');
  });

  it('is not guessed from a file that holds something else', () => {
    expect(() => parseServiceKeys(' \n')).toThrow('no service key');
    expect(() => parseServiceKeys('short')).toThrow('line 1');
    expect(() => parseServiceKeys(`${line()}\n${'!'.repeat(43)}`)).toThrow('line 2');
  });
});

describe('the data of the service', () => {
  it('is not opened without the key used until now', () => {
    const database = new ServiceDatabase(':memory:');
    database.useKeys(['a']);
    database.useKeys(['b', 'a']);
    expect(() => database.useKeys(['a'])).toThrow('the service key b');
    database.close();
  });

  it('is held by one process at a time', () => {
    const path = join(dir, 'lock.db');
    const lock = takeLock(path, 0);
    expect(() => takeLock(path, 0)).toThrow('another process');
    lock.release();
    takeLock(path, 0).release();
  });
});
