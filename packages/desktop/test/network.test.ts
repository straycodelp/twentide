// When the program warns about the network its table listens on.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { NetworkWatch } from '../src/network.ts';

const dir = mkdtempSync(join(tmpdir(), 'twentide-network-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('a public network', () => {
  it('is warned about until the DM trusts it, also after a restart', async () => {
    let profile = { name: 'Hotel', category: 'Public' };
    const watch = new NetworkWatch(dir, async () => profile);
    await watch.check('10.0.0.2');
    expect(watch.warns).toBe(true);
    watch.trust();
    expect(watch.warns).toBe(false);
    const again = new NetworkWatch(dir, async () => profile);
    await again.check('10.0.0.2');
    expect(again.warns).toBe(false);
    profile = { name: 'Station', category: 'Public' };
    expect(await again.check('10.0.0.2')).toBe(true);
    expect(again.warns).toBe(true);
  });

  it('is not one the system calls private, nor one it knows nothing about', async () => {
    const watch = new NetworkWatch(dir, async (address) => (address === '192.168.137.1' ? null : { name: 'Home', category: 'Private' }));
    await watch.check('192.168.1.2');
    expect(watch.warns).toBe(false);
    await watch.check('192.168.137.1');
    expect(watch.warns).toBe(false);
  });
});
