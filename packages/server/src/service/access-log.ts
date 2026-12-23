// The record of access as whoever runs the service reads it: which events, and a line for each.
import type { AccessEvent, EventFilter } from './accounts.ts';
import { ACCESS_KEPT_MS, ACTIONS, readEmail } from './accounts.ts';

const DAY_MS = 24 * 60 * 60_000;
const DAYS_KEPT = ACCESS_KEPT_MS / DAY_MS;
const DAYS_SHOWN = 7;

export interface LogWords extends Omit<EventFilter, 'account' | 'since'> {
  /** The address of an account. */
  readonly email?: string
  readonly days: number
}

function readDays(value: string): number {
  const days = /^\d{1,3}$/.test(value) ? Number(value) : 0;
  if (days < 1 || days > DAYS_KEPT) throw new Error(`"days=${value}": from 1 to ${DAYS_KEPT}, which is how long events are kept`);
  return days;
}

function readAccount(value: string): string {
  const email = readEmail(value);
  if (email === null) throw new Error(`"${value}" is not an email address`);
  return email;
}

function readAction(value: string): AccessEvent['action'] {
  const action = ACTIONS.find((a) => a === value);
  if (!action) throw new Error(`"${value}" is not one of ${ACTIONS.join(', ')}`);
  return action;
}

/** What `words` ask for, each as `days=7`. Throws, saying what it cannot read. */
export function readLogWords(words: readonly string[]): LogWords {
  return words.reduce<LogWords>((asked, word) => {
    const at = word.indexOf('=');
    const [name, value] = [word.slice(0, Math.max(at, 0)), word.slice(at + 1)];
    if (name === 'account') return { ...asked, email: readAccount(value) };
    if (name === 'campaign') return { ...asked, campaign: value };
    if (name === 'action') return { ...asked, action: readAction(value) };
    if (name === 'days') return { ...asked, days: readDays(value) };
    throw new Error(`"${word}" is not one of account, campaign, action, days, as days=${DAYS_SHOWN}`);
  }, { days: DAYS_SHOWN });
}

/** An event on a line; what it does not say is left out. */
export function eventLine({ at, action, email, campaign, detail, client }: AccessEvent): string {
  const said = [email && `account=${email}`, campaign && `campaign=${campaign}`, detail, client && `from=${client}`].filter(Boolean);
  return [new Date(at).toISOString(), action, ...said].join(' ');
}
