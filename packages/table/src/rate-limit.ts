// Per-device limit on recorded commands per second. Duplicates are not counted.
export const COMMANDS_PER_SECOND = 30;
const WINDOW_MS = 1000;

export class RateLimiter {
  readonly #limit: number;
  readonly #recent = new Map<string, number[]>();

  constructor(limit = COMMANDS_PER_SECOND) {
    this.#limit = limit;
  }

  /** Counts one command of `device` at `now` and says whether it is within the limit. */
  allow(device: string, now: number): boolean {
    const recent = (this.#recent.get(device) ?? []).filter((at) => at > now - WINDOW_MS);
    if (recent.length >= this.#limit) {
      this.#recent.set(device, recent);
      return false;
    }
    this.#recent.set(device, [...recent, now]);
    this.#forgetIdle(now);
    return true;
  }

  /** Drops the devices with nothing in the window, so the map does not grow with every device ever seen. */
  #forgetIdle(now: number): void {
    if (this.#recent.size < 64) return;
    for (const [device, times] of this.#recent) if (times.every((at) => at <= now - WINDOW_MS)) this.#recent.delete(device);
  }
}
