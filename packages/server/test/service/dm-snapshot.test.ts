import { expect, it } from 'vitest';
import type { DeskSnapshot } from '../../src/bridge.ts';
import { forBrowser, OUTBOX_TOLD } from '../../src/service/dm-channel.ts';

const snapshot = (over: Partial<DeskSnapshot>): DeskSnapshot => ({ failure: null, outbox: [], ...over }) as DeskSnapshot;

it('tells a browser no path of the server', () => {
  const told = forBrowser(snapshot({ failure: { folder: '/data/campaigns/abc', detail: "cannot open '/data/campaigns/abc/campaign.db'" } }));
  expect(told.failure).toEqual({ folder: null, detail: "cannot open '…/campaign.db'" });
});

it('tells the end of the outbox', () => {
  const outbox = Array.from({ length: OUTBOX_TOLD + 5 }, (_, i) => ({ command: String(i), type: 'rest', status: 'accepted' as const }));
  expect(forBrowser(snapshot({ outbox })).outbox[0]?.command).toBe('5');
});
