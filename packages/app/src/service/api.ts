// What the pages of the service ask it over HTTP. The session is a cookie the scripts never see.
import { toBase64Url } from '@twentide/core';
import type { Locale } from '../i18n/index.ts';

export interface Campaign {
  readonly slug: string
  readonly name: string
  readonly created: string
  /** A new device of a player's account enters without asking the DM. */
  readonly admitsKnown: boolean
  /** It would not open now: the others of its account that are in use take every place. */
  readonly crowdedOut: boolean
  /** When it is to be deleted; null when it is not. */
  readonly deletion: number | null
}

/** A campaign the account plays in. */
export interface PlayingIn {
  readonly slug: string
  readonly name: string
  /** Who the account is there. */
  readonly player: string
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

/** What the account may do and has; in each, null is no limit. */
export interface AccountPlan {
  readonly campaigns: { readonly used: number, readonly max: number | null }
  /** In each campaign, the DM not counted. */
  readonly players: number | null
  /** In bytes, for all the campaigns together. */
  readonly space: { readonly used: number, readonly max: number | null }
  /** The first moment it no longer holds. */
  readonly until: number | null
  readonly lapsed: boolean
}

/** Whether the plan leaves room for one more campaign; the service has the last word. */
export const mayMake = ({ campaigns, lapsed }: AccountPlan): boolean => !lapsed && (campaigns.max === null || campaigns.used < campaigns.max);

export interface Account {
  readonly email: string
  readonly campaigns: readonly Campaign[]
  readonly playing: readonly PlayingIn[]
  /** The campaigns the account was unlinked from. */
  readonly unlinked: readonly string[]
  readonly plan: AccountPlan
  readonly sessions: readonly Session[]
  /** When the account is to be deleted; null when it is not. */
  readonly deletion: number | null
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
const KNOWN = ['email', 'tooMany', 'wrong', 'signedOut', 'full', 'tooManyOpen', 'campaigns', 'space', 'lapsed', 'name', 'dmName', 'backup'] as const;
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

/** Asks for the email that signs in, in `language`; `request` is what its code is typed with, in this browser. */
export const startSignIn = (email: string, language: Locale): Promise<{ readonly request: string }> => ask('sign-in', { email, language });
export const signInWithCode = (request: string, code: string): Promise<unknown> => ask('sign-in/code', { request, code });
export const signInWithLink = (token: string): Promise<unknown> => ask('sign-in/link', { token });
/** The address of the account a link opens. Asking does not use the link. */
export const whoseLink = async (token: string): Promise<string> => (await ask<{ readonly email: string }>('sign-in/link/whose', { token })).email;
export const signOut = (): Promise<unknown> => ask('sign-out', {});
export const closeSession = (session: string): Promise<unknown> => ask('sessions/close', { session });
export const closeOtherSessions = (): Promise<unknown> => ask('sessions/close', { others: true });

/** Has the account deleted in some days, with the campaigns it is the DM of. `email`, its address as typed, confirms it. */
export const askDeletion = (email: string, language: Locale): Promise<unknown> => ask('account/delete', { email, language });
export const keepAccount = (): Promise<unknown> => ask('account/keep', {});

/** Asked again with the same `operation`, the same campaign is found rather than a second one made. */
export const createCampaign = (operation: string, name: string, dmName: string): Promise<{ readonly slug: string }> => ask('campaigns', { operation, name, dmName });

/** Makes a campaign from the backup sent as `backup` (see files.ts), once for each `operation`. */
export const importCampaign = (operation: string, backup: string): Promise<{ readonly slug: string }> => ask('campaigns/import', { operation, backup });
/** The link to a campaign the account plays in, as it is now, and the name of the player. */
export const invitationTo = (campaign: string): Promise<{ readonly invitation: string, readonly name: string }> => ask('campaigns/invitation', { campaign });
/** The account is no longer the player it was in the campaign, until it is let in again from a device already there. */
export const unlinkCampaign = (campaign: string): Promise<unknown> => ask('campaigns/unlink', { campaign });
export const relinkCampaign = (campaign: string): Promise<unknown> => ask('campaigns/relink', { campaign });
/** Has the campaign deleted in some days; once it waits, `now` has it go at once. */
export const deleteCampaign = (campaign: string, now = false): Promise<unknown> => ask('campaigns/delete', { campaign, now });
export const keepCampaign = (campaign: string): Promise<unknown> => ask('campaigns/keep', { campaign });
export const setAdmitKnown = (campaign: string, admit: boolean): Promise<unknown> => ask('campaigns/admit-known', { campaign, admit });

export const newOperation = (): string => toBase64Url(crypto.getRandomValues(new Uint8Array(16)));
