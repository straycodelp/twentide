import { describe, expect, it } from 'vitest';
import { keepalive, ManualClock, MISSED_PINGS, PING_INTERVAL_MS } from '../src/index.ts';

const settle = () => new Promise((done) => setTimeout(done, 0));

function watch() {
  const clock = new ManualClock();
  const calls = { pings: 0, closed: 0 };
  const alive = keepalive(clock, () => calls.pings++, () => calls.closed++);
  const tick = async () => {
    await clock.advance(PING_INTERVAL_MS);
    await settle();
  };
  return { alive, calls, tick };
}

describe('keepalive', () => {
  it('pings after an interval of silence and closes after two pings without an answer', async () => {
    const { calls, tick } = watch();
    expect(MISSED_PINGS).toBe(2);
    await tick();
    expect(calls).toEqual({ pings: 1, closed: 0 });
    await tick();
    expect(calls).toEqual({ pings: 2, closed: 0 });
    await tick();
    expect(calls).toEqual({ pings: 2, closed: 1 });
    await tick();
    expect(calls).toEqual({ pings: 2, closed: 1 });
  });

  it('stays quiet while the other side is heard', async () => {
    const { alive, calls, tick } = watch();
    for (let i = 0; i < 5; i++) {
      alive.heard();
      await tick();
    }
    expect(calls).toEqual({ pings: 0, closed: 0 });
    await tick();
    alive.heard();
    await tick();
    await tick();
    expect(calls).toEqual({ pings: 2, closed: 0 });
  });

  it('does nothing once stopped', async () => {
    const { alive, calls, tick } = watch();
    alive.stop();
    for (let i = 0; i < 4; i++) await tick();
    expect(calls).toEqual({ pings: 0, closed: 0 });
  });
});
