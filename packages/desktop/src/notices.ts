// What is new since the last look: requests to decide and devices asking to join.

/** The tab of the program's window a notice opens. */
export type Notice = 'requests' | 'join';

export interface Attention {
  readonly requests: readonly string[]
  readonly waiting: readonly string[]
}

export function newNotices(seen: ReadonlySet<string>, now: Attention): { readonly notices: Notice[], readonly seen: ReadonlySet<string> } {
  const requests = now.requests.map((key) => `requests:${key}`);
  const waiting = now.waiting.map((key) => `join:${key}`);
  const notices: Notice[] = [];
  if (requests.some((key) => !seen.has(key))) notices.push('requests');
  if (waiting.some((key) => !seen.has(key))) notices.push('join');
  return { notices, seen: new Set([...requests, ...waiting]) };
}
