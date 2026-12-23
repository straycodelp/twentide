import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, getAccount, newOperation, problemOf, signInWithCode } from '../src/service/api.ts';

const answer = (status: number, body: unknown): void => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })));
};

afterEach(() => vi.unstubAllGlobals());

describe('what a page asks the service', () => {
  it('gives the account of who is signed in', async () => {
    answer(200, { email: 'sam@example.com', campaigns: [], sessions: [] });
    expect((await getAccount())?.email).toBe('sam@example.com');
  });

  it('gives null to who is not', async () => {
    answer(401, { error: 'signedOut' });
    expect(await getAccount()).toBeNull();
  });

  it('tells a refusal by its word', async () => {
    answer(429, { error: 'tooMany' });
    await expect(signInWithCode('r', '1')).rejects.toEqual(new ApiError(429, 'tooMany'));
  });

  it('sends what changes something as JSON', async () => {
    answer(200, { email: 'sam@example.com' });
    await signInWithCode('r', '123456');
    expect(fetch).toHaveBeenCalledWith('/api/sign-in/code', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"request":"r","code":"123456"}' });
  });

  it('names what went wrong, also with a server that does not answer', () => {
    expect(problemOf(new ApiError(429, 'tooMany'))).toBe('tooMany');
    expect(problemOf(new ApiError(401, 'wrong'))).toBe('wrong');
    expect(problemOf(new ApiError(500, 'failed'))).toBe('failed');
    expect(problemOf(new TypeError('fetch failed'))).toBe('unreachable');
  });

  it('makes an id the service takes', () => {
    expect(newOperation()).toMatch(/^[\w-]{22}$/);
  });
});
