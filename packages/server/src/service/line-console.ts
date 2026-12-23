// What goes wrong in the processes of the service, a line for each: when, in which campaign, what, and where in the code.
import { formatWithOptions } from 'node:util';

/** Longer than any stack worth reading. */
const LINE_MAX = 4000;

/** `what`, as `console.error` takes it, on one line: nothing in it can pass for a line of its own. */
export function errorLine(at: Date, campaign: string | null, what: readonly unknown[]): string {
  const text = formatWithOptions({ breakLength: Infinity, colors: false }, ...what);
  const said = text.split(/[\r\n\u2028\u2029]+/).map((part) => part.trim()).filter(Boolean).join(' | ');
  return `${at.toISOString()} error ${campaign === null ? '' : `campaign=${campaign} `}${said.slice(0, LINE_MAX)}`;
}

/** From now on `console.error` writes such lines in this process, whoever calls it. */
export function errorsInLines(campaign: string | null = null): void {
  console.error = (...what: unknown[]) => void process.stderr.write(`${errorLine(new Date(), campaign, what)}\n`);
}
