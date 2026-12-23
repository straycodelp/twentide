import { expect, it } from 'vitest';
import type { DeskSnapshot } from '../../src/bridge.ts';
import { forBrowser, OUTBOX_TOLD } from '../../src/service/dm-channel.ts';
import { withoutPaths } from '../../src/service/without-paths.ts';

const snapshot = (over: Partial<DeskSnapshot>): DeskSnapshot => ({ failure: null, outbox: [], ...over }) as DeskSnapshot;

it('tells a browser no path of the server', () => {
  const told = forBrowser(snapshot({ failure: { folder: '/data/campaigns/abc', detail: "cannot open '/data/campaigns/abc/campaign.db'" } }));
  expect(told.failure).toEqual({ folder: null, detail: "cannot open '…/campaign.db'" });
});

it('takes the paths out of an error, and nothing else', () => {
  const told = (text: string): string => withoutPaths(text, '/data/campaigns/abc');
  expect(told("ENOENT: no such file or directory, open '/data/campaigns/abc/x.db'")).toBe("ENOENT: no such file or directory, open '…/x.db'");
  expect(told("EACCES: permission denied, copyfile '/srv/my packs/srd.json' -> '/var/x'")).toBe("EACCES: permission denied, copyfile '…' -> '…'");
  expect(told('cannot read C:\\Users\\sam\\a.db or \\\\.\\pipe\\twentide-1, at file:///srv/worker.mjs:3')).toBe('cannot read … or … at …');
  for (const text of ['srd52:species/human: nothing is called and/or', 'the DM’s name must be 1 to 80 characters', '2/3 of https://example.com/a']) expect(told(text)).toBe(text);
  expect(withoutPaths('nothing to hide', '')).toBe('nothing to hide');
});

it('tells the end of the outbox', () => {
  const outbox = Array.from({ length: OUTBOX_TOLD + 5 }, (_, i) => ({ command: String(i), type: 'rest', status: 'accepted' as const }));
  expect(forBrowser(snapshot({ outbox })).outbox[0]?.command).toBe('5');
});
