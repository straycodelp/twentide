// The QR stays good across a short stop, and only then.
import { describe, expect, it } from 'vitest';
import { canonicalJson, ManualClock, MemoryStorage, SeededRandom } from '@twentide/core';
import { keepSecret, openingSecret, SECRET_KEPT_MS } from '../src/join-secret.ts';
import { unsealed, type KeySealer } from '../src/sealer.ts';

const reversing: KeySealer = { kind: 'reversing', seal: async (b) => b.toReversed(), open: async (b) => b.toReversed() };
const ports = (sealer: KeySealer = reversing) => ({ storage: new MemoryStorage(), clock: new ManualClock(1000), random: new SeededRandom(1), sealer });

describe('the secret of the QR', () => {
  it('is kept for a table that is back within minutes, sealed, and used once', async () => {
    const p = ports();
    const secret = await openingSecret(p);
    await keepSecret(secret, p);
    expect(canonicalJson(await p.storage.get('joinSecret'))).not.toContain(secret);
    await p.clock.advance(SECRET_KEPT_MS);
    expect(await openingSecret(p)).toBe(secret);
    // After a crash nothing was kept: the next opening makes a new one.
    expect(await openingSecret(p)).not.toBe(secret);
  });

  it('is new after a longer stop, and where the kept one cannot be opened', async () => {
    const late = ports();
    const first = await openingSecret(late);
    await keepSecret(first, late);
    await late.clock.advance(SECRET_KEPT_MS + 1);
    expect(await openingSecret(late)).not.toBe(first);

    const moved = ports();
    const second = await openingSecret(moved);
    await keepSecret(second, moved);
    expect(await openingSecret({ ...moved, sealer: unsealed })).not.toBe(second);
  });
});
