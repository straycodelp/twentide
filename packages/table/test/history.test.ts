// The history on a phone: in its view as things happen, and further back when it asks.
import { afterEach, describe, expect, it } from 'vitest';
import { HISTORY_PAGE, inOrder, MemoryStorage, type HistoryEntry, type TableClient } from '@twentide/core';
import { HISTORY_PER_SECOND } from '../src/index.ts';
import { admit, ALICE, alice, BOB, bob, campaign, character, HERO, next, playerView, rawJoin, Room, SECRET, stranger, until } from './room.ts';

let room: Room | null = null;
afterEach(async () => {
  await room?.close();
  room = null;
});

const shown = (phone: TableClient): HistoryEntry[] => [...phone.olderHistory, ...inOrder(playerView(phone).history)];

async function table(storage = new MemoryStorage()) {
  const { room: r, dm } = await campaign({}, undefined, storage);
  room = r;
  const phone = await admit(r, dm, alice, ALICE);
  await r.accepted(dm, 'createCharacter', character(HERO, 'Vex'));
  await r.accepted(dm, 'assignCharacter', { character: HERO, person: ALICE });
  const hurt = async (times: number): Promise<void> => {
    for (let i = 0; i < times; i++) {
      await r.accepted(dm, i % 2 ? 'heal' : 'applyDamage', { character: HERO, amount: 1 });
      await r.clock.advance(1000);
    }
  };
  return { r, dm, phone, hurt, storage };
}

describe('the history on a phone', () => {
  it('follows the table, and tells the party without the numbers', async () => {
    const { r, dm, phone } = await table();
    const other = await admit(r, dm, bob, BOB);
    await r.accepted(dm, 'applyDamage', { character: HERO, amount: 2 });
    await until(() => shown(phone).at(-1)?.type === 'applyDamage' && shown(other).at(-1)?.type === 'applyDamage', 'the damage');
    expect(shown(other).at(-1)?.summary).toEqual({ character: HERO });
  });

  it('reaches the first entry page by page, whole even when new ones arrive in between', async () => {
    const { phone, hurt } = await table();
    await hurt(HISTORY_PAGE + 20);
    await until(() => Object.keys(playerView(phone).history).length === HISTORY_PAGE, 'a full view');
    await phone.askHistory();
    await until(() => !phone.askingHistory, 'the page');
    expect(phone.olderHistory.length).toBeGreaterThan(0);
    const before = shown(phone).length;
    await hurt(5);
    await until(() => shown(phone).length === before + 5, 'the new entries');
    const seqs = shown(phone).map((e) => e.at.seq);
    expect(seqs).toEqual([...new Set(seqs)].toSorted((a, b) => a - b));
    expect(phone.moreHistory).toBe(false);
  });

  it('after the program starts again, holds what the open session had', async () => {
    const { r, phone, hurt, storage } = await table();
    await hurt(3);
    await until(() => shown(phone).at(-1)?.type === 'applyDamage', 'the damage');
    const had = shown(phone);
    await r.close();
    room = await Room.open(undefined, {}, storage);
    const again = room.client(alice);
    expect(await room.join(again)).toBe('member');
    await until(() => again.view !== null, 'the view');
    expect(shown(again)).toEqual(had);
  });

  it('is not for a waiting device, and is limited for a member', async () => {
    const { r } = await table();
    const waiting = await rawJoin(r, stranger, SECRET);
    await waiting.send({ p: 1, t: 'history', before: null });
    expect(await next(waiting, 'error')).toMatchObject({ code: 'waiting', history: true });
    const member = await rawJoin(r, alice);
    for (let i = 0; i <= HISTORY_PER_SECOND; i++) await member.send({ p: 1, t: 'history', before: null });
    expect(await next(member, 'history')).toMatchObject({ before: null, more: false });
    expect(await next(member, 'error')).toMatchObject({ code: 'rateLimited', history: true });
  });
});
