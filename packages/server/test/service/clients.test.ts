// Who connects, as the limits count it.
import { describe, expect, it } from 'vitest';
import { clientAddress, clientOf, Clients, proxyList } from '../../src/service/index.ts';

describe('the address of a client', () => {
  const proxies = proxyList(['127.0.0.1', '172.16.0.0/12', 'fd00::/8']);

  it('is the one connected, whatever it says, unless it is a proxy of ours', () => {
    expect(clientAddress('203.0.113.7', '198.51.100.1', proxies)).toBe('203.0.113.7');
    expect(clientAddress('127.0.0.1', '198.51.100.1', proxyList([]))).toBe('127.0.0.1');
    expect(clientAddress('127.0.0.1', undefined, proxies)).toBe('127.0.0.1');
  });

  it('is the last the proxies name, not what the client wrote before it', () => {
    expect(clientAddress('::ffff:172.18.0.2', '1.1.1.1, 203.0.113.7', proxies)).toBe('203.0.113.7');
    expect(clientAddress('127.0.0.1', '1.1.1.1, 203.0.113.7, 172.18.0.2', proxies)).toBe('203.0.113.7');
    expect(clientAddress('fd00::1', '2001:db8::7', proxies)).toBe('2001:db8::7');
    expect(clientAddress('127.0.0.1', '203.0.113.7, unknown', proxies)).toBe('127.0.0.1');
  });

  it('counts the addresses of one IPv6 network as one client', () => {
    expect(clientOf('2001:db8:0:1::5')).toBe(clientOf('2001:0db8::1:aaaa:bbbb:cccc:dddd'));
    expect(clientOf('2001:db8:0:1::5')).not.toBe(clientOf('2001:db8:0:2::5'));
    expect(clientOf('fe80::1%eth0')).toBe('fe80:0:0:0::/64');
    expect(clientOf('64:ff9b::203.0.113.7')).toBe('64:ff9b:0:0::/64');
    expect(clientOf('203.0.113.7')).toBe('203.0.113.7');
  });

  it('refuses a proxy that is not an address or a network', () => {
    for (const bad of ['caddy', '10.0.0.0/33', '10.0.0.0/8/8', '10.0.0.0/', '']) expect(() => proxyList([bad]), bad).toThrow('is not an address');
  });
});

describe('the limits of a client', () => {
  const limits = { connections: 4, clientConnections: 3, clientPerMinute: 6 };

  it('are on the connections open, of one address and of all', () => {
    const clients = new Clients(limits);
    expect([1, 2, 3, 4].map(() => clients.enter('a', 0))).toEqual([null, null, null, 429]);
    expect([clients.enter('b', 0), clients.enter('b', 0)]).toEqual([null, 503]);
    clients.leave('a');
    expect(clients.enter('b', 0)).toBeNull();
  });

  it('are on the new connections, which come back with time', () => {
    const clients = new Clients(limits);
    const comeAndGo = (now: number): number | null => {
      const refused = clients.enter('a', now);
      if (refused === null) clients.leave('a');
      return refused;
    };
    for (let i = 0; i < 6; i++) expect(comeAndGo(0)).toBeNull();
    expect(comeAndGo(9000)).toBe(429);
    expect(comeAndGo(10_000)).toBeNull();
    expect(comeAndGo(10_000)).toBe(429);
  });

  it('forget who is gone, and never who is connected', () => {
    const clients = new Clients(limits);
    clients.enter('gone', 0);
    clients.leave('gone');
    clients.enter('here', 0);
    clients.enter('new', 200_000);
    expect(clients.size).toBe(2);
  });
});
