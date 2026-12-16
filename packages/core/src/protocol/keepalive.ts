// Keepalive: a ping after each interval with nothing heard; after two pings
// without an answer the connection is closed, and the client reconnects.
import type { Clock } from '../ports/types.ts';

export const PING_INTERVAL_MS = 15_000;
export const MISSED_PINGS = 2;

export interface Keepalive {
  /** Anything received from the other side. */
  heard(): void
  stop(): void
}

export function keepalive(clock: Clock, ping: () => void, close: () => void): Keepalive {
  let heard = false;
  let stopped = false;
  void (async () => {
    let silent = 0;
    for (;;) {
      await clock.wait(PING_INTERVAL_MS);
      if (stopped) return;
      if (heard) {
        heard = false;
        silent = 0;
        continue;
      }
      if (++silent > MISSED_PINGS) {
        stopped = true;
        close();
        return;
      }
      ping();
    }
  })();
  return {
    heard: () => {
      heard = true;
    },
    stop: () => {
      stopped = true;
    },
  };
}
