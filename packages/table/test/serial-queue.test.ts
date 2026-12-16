import { describe, expect, it } from 'vitest';
import { SerialQueue } from '../src/index.ts';

describe('serial queue', () => {
  it('runs one task at a time, to the end, in the order given', async () => {
    const queue = new SerialQueue();
    const events: string[] = [];
    const task = (name: string, turns: number) => async () => {
      events.push(`start ${name}`);
      for (let i = 0; i < turns; i++) await Promise.resolve();
      events.push(`end ${name}`);
      return name;
    };
    const results = await Promise.all([queue.run(task('a', 10)), queue.run(task('b', 1))]);
    expect(results).toEqual(['a', 'b']);
    expect(events).toEqual(['start a', 'end a', 'start b', 'end b']);
  });

  it('a task that fails tells its caller and lets the next one run', async () => {
    const queue = new SerialQueue();
    const failed = queue.run(() => Promise.reject(new Error('boom')));
    const next = queue.run(() => Promise.resolve(1));
    await expect(failed).rejects.toThrow('boom');
    expect(await next).toBe(1);
  });
});
