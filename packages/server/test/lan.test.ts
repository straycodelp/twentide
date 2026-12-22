// The table on this machine's networks: where it listens and the links it shows.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import { canonicalBytes, toBase64Url } from '@twentide/core';
import { Lan, type Host, type JoinPayload } from '../src/index.ts';

let machine: string[] = [];
vi.mock('../src/addresses.ts', () => ({ lanAddresses: () => machine }));

const dir = mkdtempSync(join(tmpdir(), 'twentide-lan-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const payload: JoinPayload = { v: 1, table: 'key', secret: 'secret', campaign: { id: 'cmp_1', name: 'The Keep' } };
const host = { joinPayload: () => payload, gateway: { accept: async () => {} } } as unknown as Host;
const network = { warns: true, check: async () => false, trust: vi.fn() };
const hosts = (lan: Lan): string[] => lan.joinUrls.map((url) => new URL(url).hostname);
const reach = (url: string): Promise<boolean> => fetch(url).then(() => true, () => false);

beforeEach(() => {
  machine = [];
});

it('shows a link for each address, the one in use first, and opens again where it was', async () => {
  machine = ['127.0.0.2', '127.0.0.3'];
  const changed = vi.fn();
  const lan = new Lan({ appDir: null, port: 0, network });
  expect([lan.joinUrls, lan.publicNetwork]).toEqual([[], false]);
  await lan.open(host, changed);
  expect(hosts(lan)).toEqual(['127.0.0.2', '127.0.0.3']);
  expect(new URL(lan.joinUrls[0] as string).hash).toBe(`#j=${toBase64Url(canonicalBytes(payload))}`);
  expect(lan.publicNetwork).toBe(true);

  await lan.listenOn('127.0.0.3');
  expect(changed).toHaveBeenCalled();
  const [url] = lan.joinUrls as [string];
  expect(hosts(lan)).toEqual(['127.0.0.3', '127.0.0.2']);
  expect(await reach(url)).toBe(true);
  await lan.close();
  expect(await reach(url)).toBe(false);

  await lan.open(host, changed);
  expect(lan.joinUrls[0]).toBe(url);
  await lan.close();
});

it('shows no link when no phone can reach the machine', async () => {
  const lan = new Lan({ appDir: null, port: 0, network });
  await lan.open(host, () => {});
  expect(lan.joinUrls).toEqual([]);
  await lan.close();
});
