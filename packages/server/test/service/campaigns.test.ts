// Which campaigns are open, with processes that only pretend.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Campaigns, type CampaignLimits, type Hold, type WorkerProcess } from '../../src/service/index.ts';

class Fake {
  readonly socket: string;
  readonly pid = 1;
  readonly ready: Promise<void>;
  readonly invitation: string | null;
  readonly gone: Promise<boolean>;
  open!: () => void;
  end!: (asked: boolean) => void;

  constructor(slug: string, opens = true) {
    this.socket = slug;
    this.invitation = opens ? `link ${slug}` : null;
    this.gone = new Promise((done) => (this.end = done));
    this.ready = new Promise((done, fail) => {
      this.open = () => done();
      void this.gone.then(() => fail(new Error('ended')));
    });
    this.ready.catch(() => {});
  }

  async stop(): Promise<void> {
    this.end(true);
    await this.gone;
  }
}

let started: Fake[] = [];
function campaigns(limits: Partial<CampaignLimits> = {}, opens = true, makerOf: (slug: string) => string | null = () => null): Campaigns {
  return new Campaigns(
    (slug) => {
      const fake = new Fake(slug);
      started.push(fake);
      if (opens) fake.open();
      return fake as unknown as WorkerProcess;
    },
    { open: 10, openPerAccount: 10, opening: 10, joinMs: 100, idleMs: 1000, brokenMs: 5000, ...limits },
    makerOf,
  );
}
const slugs = (): string[] => started.map((f) => f.socket);
/** A connection whose device is admitted. */
async function enter(all: Campaigns, slug: string): Promise<Hold> {
  const hold = await all.hold(slug);
  hold.admitted();
  return hold;
}
const settle = (): Promise<unknown> => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  started = [];
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

it('gives a campaign that does not open to its DM alone, and keeps it a while for when the DM comes back', async () => {
  const all = new Campaigns(
    (slug) => {
      const fake = new Fake(slug, false);
      started.push(fake);
      fake.open();
      return fake as unknown as WorkerProcess;
    },
    { open: 10, openPerAccount: 10, opening: 10, joinMs: 100, idleMs: 1000, brokenMs: 5000 },
    () => null,
  );
  await expect(all.hold('x')).rejects.toMatchObject({ refusal: 'failing' });
  await settle();
  expect(all.running.size).toBe(0);
  // Not opened again for the next player who tries, and at once for the DM.
  await expect(all.hold('x')).rejects.toMatchObject({ refusal: 'failing' });
  expect(slugs()).toEqual(['x']);
  const dm = await all.hold('x', { asDm: true });
  expect([dm.invitation, slugs()]).toEqual([null, ['x', 'x']]);
  await expect(all.hold('x')).rejects.toMatchObject({ refusal: 'failing' });
  expect(all.running.size).toBe(1);
  dm.release();
  await vi.advanceTimersByTimeAsync(4000);
  // The same process, with what it was doing.
  const back = await all.hold('x', { asDm: true });
  expect(slugs()).toEqual(['x', 'x']);
  back.release();
  await vi.advanceTimersByTimeAsync(4000);
  // A player who tries does not put off its end.
  await expect(all.hold('x')).rejects.toMatchObject({ refusal: 'failing' });
  expect(all.running.size).toBe(1);
  await vi.advanceTimersByTimeAsync(1000);
  expect(all.running.size).toBe(0);
});

describe('the open campaigns', () => {
  it('are opened once for everybody, and closed when nobody has been there for a while', async () => {
    const all = campaigns();
    const [a, b] = await Promise.all([enter(all, 'x'), enter(all, 'x')]);
    expect([a.socket, a.invitation, slugs()]).toEqual(['x', 'link x', ['x']]);
    a.release();
    a.release();
    await vi.advanceTimersByTimeAsync(5000);
    expect(all.running.size).toBe(1);
    b.release();
    await vi.advanceTimersByTimeAsync(999);
    (await all.hold('x')).release();
    await vi.advanceTimersByTimeAsync(999);
    expect(all.running.size).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(all.running.size).toBe(0);
    await all.hold('x');
    expect(slugs()).toEqual(['x', 'x']);
  });

  it('are not kept open by a connection whose device is not admitted', async () => {
    const all = campaigns();
    const silent = await all.hold('x');
    await vi.advanceTimersByTimeAsync(1000);
    expect(all.running.size).toBe(0);
    // It ends with its campaign, and says so after.
    silent.admitted();
    silent.release();
    const admitted = await all.hold('x');
    await vi.advanceTimersByTimeAsync(500);
    admitted.admitted();
    await vi.advanceTimersByTimeAsync(5000);
    expect(all.running.size).toBe(1);
    admitted.release();
    await vi.advanceTimersByTimeAsync(1000);
    expect(all.running.size).toBe(0);
  });

  it('make room by closing the one unused for longest, never one in use', async () => {
    const all = campaigns({ open: 2 });
    const x = await enter(all, 'x');
    const y = await enter(all, 'y');
    await vi.advanceTimersByTimeAsync(500);
    await expect(all.hold('z')).rejects.toMatchObject({ refusal: 'full' });
    y.release();
    await vi.advanceTimersByTimeAsync(10);
    x.release();
    await enter(all, 'z');
    expect([...all.running.keys()]).toEqual(['x', 'z']);
    await enter(all, 'x');
    await expect(all.hold('y')).rejects.toMatchObject({ refusal: 'full' });
  });

  it('make room by closing one where nobody is admitted, once they had the time to be', async () => {
    const all = campaigns({ open: 2 });
    await enter(all, 'x');
    await all.hold('y');
    await expect(all.hold('z')).rejects.toMatchObject({ refusal: 'full' });
    await vi.advanceTimersByTimeAsync(100);
    await all.hold('z');
    expect([...all.running.keys()]).toEqual(['x', 'z']);
  });

  it('are some for each account, which makes room among its own', async () => {
    const all = campaigns({ openPerAccount: 2 }, true, (slug) => (slug.startsWith('-') ? null : (slug[0] ?? null)));
    (await enter(all, 'b1')).release();
    const first = await enter(all, 'a1');
    await enter(all, 'a2');
    await expect(all.hold('a3')).rejects.toMatchObject({ refusal: 'tooManyOpen' });
    await enter(all, 'a1');
    first.release();
    await expect(all.hold('a3')).rejects.toMatchObject({ refusal: 'tooManyOpen' });
    // Those of nobody are not counted, and the others have their own.
    for (const slug of ['-1', '-2', '-3', 'b2']) await enter(all, slug);
    expect([...all.running.keys()]).toEqual(['b1', 'a1', 'a2', '-1', '-2', '-3', 'b2']);
  });

  it('make room for an account by closing its own unused one, not that of another unused for longer', async () => {
    const all = campaigns({ openPerAccount: 2 }, true, (slug) => slug[0] ?? null);
    (await enter(all, 'b1')).release();
    await vi.advanceTimersByTimeAsync(10);
    (await enter(all, 'a1')).release();
    await enter(all, 'a2');
    // The unused one gives its place.
    expect(all.isCrowdedOut('a3')).toBe(false);
    await all.hold('new', { create: { name: 'New', dmName: 'Sam' }, maker: 'a' });
    expect([...all.running.keys()]).toEqual(['b1', 'a2', 'new']);
  });

  it('of an account go to its DM over strangers, then over players with no DM, never over another with its DM', async () => {
    const all = campaigns({ openPerAccount: 3 }, true, (slug) => slug[0] ?? null);
    await enter(all, 'a1');
    await all.hold('a2');
    await all.hold('a2');
    await all.hold('b1');
    const third = await all.hold('a3', { asDm: true });
    // The strangers are on it since a moment ago, and it goes before the one with a player.
    await all.hold('a4', { asDm: true });
    expect([...all.running.keys()]).toEqual(['a1', 'b1', 'a3', 'a4']);
    await all.hold('new', { create: { name: 'New', dmName: 'Sam' }, maker: 'a' });
    expect([...all.running.keys()]).toEqual(['b1', 'a3', 'a4', 'new']);
    expect(['a3', 'a5', 'b2'].map((slug) => all.isCrowdedOut(slug))).toEqual([false, true, false]);
    await expect(all.hold('a5', { asDm: true })).rejects.toMatchObject({ refusal: 'tooManyOpen' });
    await enter(all, 'a3');
    third.release();
    // Its player is still there, and its DM is not.
    expect(all.isCrowdedOut('a5')).toBe(false);
    await expect(all.hold('a5')).rejects.toMatchObject({ refusal: 'tooManyOpen' });
    await all.hold('a5', { asDm: true });
    expect([...all.running.keys()]).toEqual(['b1', 'a4', 'new', 'a5']);
  });

  it('open a few at a time', async () => {
    const all = campaigns({ opening: 1 }, false);
    const both = [all.hold('x'), all.hold('y')];
    await settle();
    expect(slugs()).toEqual(['x']);
    started[0]?.open();
    await settle();
    expect(slugs()).toEqual(['x', 'y']);
    started[1]?.open();
    await Promise.all(both);
  });

  it('leave one that fails alone for longer each time, and the others go on', async () => {
    const all = campaigns();
    const fail = async (): Promise<void> => {
      await all.hold('x');
      started.at(-1)?.end(false);
      await settle();
    };
    await fail();
    await expect(all.hold('x')).rejects.toMatchObject({ refusal: 'failing' });
    await all.hold('y');
    await vi.advanceTimersByTimeAsync(1000);
    await fail();
    await vi.advanceTimersByTimeAsync(1000);
    await expect(all.hold('x')).rejects.toMatchObject({ refusal: 'failing' });
    await vi.advanceTimersByTimeAsync(1000);
    await all.hold('x');
    // One that ran for long starts the count again.
    await vi.advanceTimersByTimeAsync(60_000);
    started.at(-1)?.end(false);
    await vi.advanceTimersByTimeAsync(1000);
    await all.hold('x');
  });

  it('try again later when the system starts no process', async () => {
    let refuse = true;
    const all = new Campaigns(
      (slug) => {
        if (refuse) throw new Error('no more processes');
        const fake = new Fake(slug);
        fake.open();
        return fake as unknown as WorkerProcess;
      },
      { open: 1, openPerAccount: 1, opening: 1, joinMs: 100, idleMs: 1000, brokenMs: 5000 },
      () => null,
    );
    await expect(all.hold('x')).rejects.toMatchObject({ refusal: 'failing' });
    expect(all.running.size).toBe(0);
    refuse = false;
    await vi.advanceTimersByTimeAsync(1000);
    expect((await all.hold('x')).socket).toBe('x');
  });

  it('say that one did not open, and stop with those still waiting for their turn', async () => {
    const all = campaigns({ opening: 1 }, false);
    const x = all.hold('x');
    const y = all.hold('y');
    const refused = [expect(x).rejects.toMatchObject({ refusal: 'failing' }), expect(y).rejects.toMatchObject({ refusal: 'stopping' })];
    await settle();
    await all.stop();
    await Promise.all(refused);
    expect([slugs(), all.running.size]).toEqual([['x'], 0]);
    await expect(all.hold('x')).rejects.toMatchObject({ refusal: 'stopping' });
  });
});
