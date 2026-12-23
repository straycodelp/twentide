import { describe, expect, it } from 'vitest';
import { routeOf } from '../src/route.ts';

const SLUG = '0123456789abcdef0123456789abcdef';

describe('which app a page is', () => {
  it('is the DM of the PC program wherever its window is', () => {
    expect(routeOf('file:///app/index.html', true)).toEqual({ app: 'program' });
  });

  it('is a player on the local network and at a campaign of a server', () => {
    expect(routeOf('http://192.168.1.5:8787/#join=x', false)).toEqual({ app: 'player' });
    expect(routeOf(`https://play.example/c/${SLUG}/#join=x`, false)).toEqual({ app: 'player' });
  });

  it('is the DM of a campaign of a server when the address asks', () => {
    expect(routeOf(`https://play.example/c/${SLUG}/?dm`, false)).toEqual({ app: 'dm', slug: SLUG });
  });

  it('is signing in and the account at the addresses of the service', () => {
    expect(routeOf('https://play.example/sign-in#t=abc', false)).toEqual({ app: 'signIn' });
    expect(routeOf('https://play.example/campaigns', false)).toEqual({ app: 'campaigns' });
    expect(routeOf('https://play.example/account', false)).toEqual({ app: 'account' });
  });
});
