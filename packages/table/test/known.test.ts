// A connection passed on by somebody who knows which player is on it.
import { describe, expect, it, vi } from 'vitest';
import type { TableClient } from '@twentide/core';
import type { Vouched } from '../src/index.ts';
import { ALICE, alice, admit, campaign, dmKey, pub, SECRET, stranger, until, type Room } from './room.ts';

async function joinVouched(r: Room, client: TableClient, vouched: Vouched): Promise<'member' | 'waiting'> {
  const here = r.transport.connect();
  // Taken before the room's own loop would: this connection is vouched for.
  return client.connect(await accepted(r, here, vouched));
}

async function accepted(r: Room, here: ReturnType<Room['transport']['connect']>, vouched: Vouched): ReturnType<Room['transport']['connect']> {
  const accept = r.gateway.accept.bind(r.gateway);
  vi.spyOn(r.gateway, 'accept').mockImplementationOnce((connection) => accept(connection, vouched));
  return here;
}

describe('a connection of a known player', () => {
  it('lets a new device in without the DM, who never sees it waiting', async () => {
    const { room: r, dm } = await campaign();
    const seen: number[] = [];
    r.gateway.onWaiting(() => seen.push(r.gateway.waiting.length));
    const joined = vi.fn();
    const phone = r.client(alice, { secret: SECRET });
    await joinVouched(r, phone, { admit: async (device) => void (await r.accepted(dm, 'admitDevice', { device, person: ALICE })), joined });
    await until(() => phone.view !== null, 'the view');
    expect(phone.admission).toBe('member');
    expect(seen.filter((n) => n > 0)).toEqual([]);
    expect(joined.mock.calls).toEqual([[ALICE, 'Alice']]);
  });

  it('is told of as admitted only once it is, whoever it is of', async () => {
    const { room: r, dm } = await campaign();
    const admitted = vi.fn();
    const phone = r.client(alice, { secret: SECRET });
    await joinVouched(r, phone, { admitted, joined: vi.fn() });
    await until(() => r.gateway.waiting.length === 1, 'the waiting list');
    expect(admitted).not.toHaveBeenCalled();
    await r.accepted(dm, 'admitDevice', { device: pub(alice), person: ALICE });
    await until(() => phone.view !== null, 'the view');
    expect(admitted).toHaveBeenCalledTimes(1);
    const again = vi.fn();
    await joinVouched(r, r.client(dmKey), { admitted: again, joined: vi.fn() });
    await until(() => again.mock.calls.length === 1, 'the DM admitted');
  });

  it('still asks for the invitation', async () => {
    const { room: r } = await campaign();
    const letIn = vi.fn();
    await expect(joinVouched(r, r.client(stranger), { admit: letIn, joined: vi.fn() })).rejects.toMatchObject({ code: 'refused' });
    expect(letIn).not.toHaveBeenCalled();
  });

  it('waits for the DM when it is not admitted, and is told of once it is', async () => {
    const { room: r, dm } = await campaign();
    const joined = vi.fn();
    const phone = r.client(alice, { secret: SECRET });
    await joinVouched(r, phone, { admit: async () => {}, joined });
    await until(() => r.gateway.waiting.length === 1, 'the waiting list');
    expect(joined).not.toHaveBeenCalled();
    await r.accepted(dm, 'admitDevice', { device: pub(alice), person: ALICE });
    await until(() => phone.view !== null, 'the view');
    expect(joined.mock.calls).toEqual([[ALICE, 'Alice']]);
  });

  it('tells of a device already admitted, and never of the DM', async () => {
    const { room: r, dm } = await campaign();
    const phone = await admit(r, dm, alice, ALICE);
    const letIn = vi.fn();
    const joined = vi.fn();
    expect(await joinVouched(r, r.client(alice, { state: phone.state }), { admit: letIn, joined })).toBe('member');
    await until(() => joined.mock.calls.length > 0, 'who joined');
    expect(await joinVouched(r, r.client(dmKey), { admit: letIn, joined })).toBe('member');
    await until(() => r.clients.at(-1)?.view !== null, 'the DM view');
    expect(joined.mock.calls).toEqual([[ALICE, 'Alice']]);
    expect(letIn).not.toHaveBeenCalled();
  });
});
