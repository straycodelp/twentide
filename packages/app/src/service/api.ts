// What the pages of the service ask it over HTTP. The session is a cookie the scripts never see.
import { toBase64Url } from '@twentide/core';

export interface Campaign {
  readonly slug: string
  readonly name: string
  readonly created: string
}

export interface Session {
  readonly id: string
  /** What the browser said it is. */
  readonly device: string
  /** The address it signed in from; null when it is no longer known. */
  readonly from: string | null
  readonly created: number
  readonly used: number
  readonly current: boolean
}

export interface Account {
  readonly email: string
  readonly campaigns: readonly Campaign[]
  readonly sessions: readonly Session[]
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

/** The refusals a page has words for; the rest is a failure. */
const KNOWN = ['email', 'tooMany', 'wrong', 'signedOut', 'full', 'campaigns', 'name', 'dmName', 'backup'] as const;
export type Problem = (typeof KNOWN)[number] | 'failed' | 'unreachable';

export function problemOf(failure: unknown): Problem {
  if (!(failure instanceof ApiError)) return 'unreachable';
  return KNOWN.find((code) => code === failure.code) ?? 'failed';
}

async function ask<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api/${path}`, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const value = (await response.json().catch(() => ({}))) as { readonly error?: unknown };
  if (!response.ok) throw new ApiError(response.status, typeof value.error === 'string' ? value.error : 'failed');
  return value as T;
}

/** The account signed in, or null. */
export async function getAccount(): Promise<Account | null> {
  try {
    return await ask<Account>('account');
  } catch (failure) {
    if (failure instanceof ApiError && failure.status === 401) return null;
    throw failure;
  }
}

/** Asks for the email that signs in; `request` is what its code is typed with, in this browser. */
export const startSignIn = (email: string): Promise<{ readonly request: string }> => ask('sign-in', { email });
export const signInWithCode = (request: string, code: string): Promise<unknown> => ask('sign-in/code', { request, code });
export const signInWithLink = (token: string): Promise<unknown> => ask('sign-in/link', { token });
export const signOut = (): Promise<unknown> => ask('sign-out', {});
export const closeSession = (session: string): Promise<unknown> => ask('sessions/close', { session });
export const closeOtherSessions = (): Promise<unknown> => ask('sessions/close', { others: true });

/** Asked again with the same `operation`, the same campaign is found rather than a second one made. */
export const createCampaign = (operation: string, name: string, dmName: string): Promise<{ readonly slug: string }> => ask('campaigns', { operation, name, dmName });

/** Makes a campaign from the backup sent as `backup` (see files.ts), once for each `operation`. */
export const importCampaign = (operation: string, backup: string): Promise<{ readonly slug: string }> => ask('campaigns/import', { operation, backup });

export const newOperation = (): string => toBase64Url(crypto.getRandomValues(new Uint8Array(16)));
