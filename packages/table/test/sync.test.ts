// The client's sync engine against a real table: counters, pacing, restored copies, prediction, and many
// clients with drops and reconnects.
import { afterEach, describe, expect, it } from 'vitest';
import {
  commandKey,
  OUTBOX_MAX_AGE_MS,
  predict,
  type ClientState,
  type Command,
  type Connection,
  type PlayerView,
  type Predictor,
  type SigningKeyPair,
  type TableClient,
} from '@twentide/core';
import {
  admit,
  ALICE,
  alice,
  campaign as open,
  character,
  entryOf,
  handlers,
  HERO,
  key,
  pub,
  type Room,
  rules,
  until,
} from './room.ts';

let room: Room | null = null;
afterEach(async () => {
  await room?.close();
  room = null;
});

/** For the tests that run hundreds of commands through the table. */
const LONG = 30_000;

const settle = async (turns = 5): Promise<void> => {
  for (let i = 0; i < turns; i++) await new Promise((done) => setImmediate(done));
};

/** Lets the table's clock run, a second at a time, until `check` holds. */
async function drain(r: Room, check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 600; i++) {
    if (check()) return;
    await r.clock.advance(1000);
    await settle(20);
  }
  throw new Error(`timed out waiting for ${what}`);
}

const predictor: Predictor = (view, command) => predict(view, command, handlers, rules);
const unanswered = (client: TableClient): number => client.state.outbox.filter((e) => !e.dropped && e.result?.status !== 'accepted').length;
const notes = (client: TableClient, value: string) => client.submit('setText', { character: HERO, field: 'notes', value });

/** A campaign where Alice's phone holds the character `HERO`. */
async function withHero(): Promise<{ room: Room, dm: TableClient, phone: TableClient }> {
  const opened = await open();
  room = opened.room;
  const { room: r, dm } = opened;
  const phone = await admit(r, dm, alice, ALICE);
  await r.accepted(dm, 'createCharacter', character(HERO, 'Vex'));
  await r.accepted(dm, 'assignCharacter', { character: HERO, person: ALICE });
  await until(() => (phone.view as PlayerView | null)?.me.characters.length === 1, 'the character');
  return { room: r, dm, phone };
}

/** A new client of the same device, as an app started again from what it saved. */
function restart(r: Room, device: SigningKeyPair, state: ClientState, extra: Parameters<Room['client']>[1] = {}): TableClient {
  return r.client(device, { ...extra, state });
}

describe('command ids', () => {
  it('never gives two commands the same id', async () => {
    const { room: r, phone } = await withHero();
    const commands = await Promise.all(Array.from({ length: 10 }, (_, i) => notes(phone, `note ${i}`)));
    expect(new Set(commands.map((c) => commandKey(c))).size).toBe(10);
    await drain(r, () => unanswered(phone) === 0, 'the outcomes');
  });

  it('an app started fifty times still joins', async () => {
    const { room: r, phone } = await withHero();
    await phone.close();
    let state = phone.state;
    for (let i = 0; i < 50; i++) {
      const again = restart(r, alice, state);
      expect(await r.join(again)).toBe('member');
      await until(() => again.view !== null, 'the view');
      await again.close();
      state = again.state;
    }
    const last = restart(r, alice, state);
    await r.join(last);
    expect((await r.send(last, 'setText', { character: HERO, field: 'notes', value: 'still here' })).result?.status).toBe('accepted');
  }, LONG);

  it('an app that signs offline at each of fifty starts delivers every command, in order', async () => {
    const { room: r, phone } = await withHero();
    await phone.close();
    let state = phone.state;
    const signed: Command[] = [];
    for (let i = 0; i < 50; i++) {
      const again = restart(r, alice, state);
      signed.push(await notes(again, `start ${i}`));
      state = again.state;
    }
    const back = restart(r, alice, state);
    await r.join(back);
    await drain(r, () => unanswered(back) === 0, 'every command');
    expect(back.state.outbox.every((e) => e.result?.status === 'accepted')).toBe(true);
    expect(await r.table.read((s) => s.characters[HERO]?.text['notes'])).toBe('start 49');
  }, LONG);
});

describe('the outbox', () => {
  it('a phone offline for sixty days sends its whole outbox without being rate limited', async () => {
    const { room: r, phone } = await withHero();
    // Some answers were lost: those commands come back as duplicates.
    for (let i = 0; i < 5; i++) await r.send(phone, 'setText', { character: HERO, field: 'notes', value: `online ${i}` });
    const lost: ClientState = { ...phone.state, outbox: phone.state.outbox.map(({ result: _result, ...e }) => e) };
    await phone.close();
    const away = restart(r, alice, lost);
    const step = Math.floor((OUTBOX_MAX_AGE_MS - 24 * 3600_000) / 200);
    for (let i = 0; i < 200; i++) {
      await notes(away, `day ${Math.floor((i * step) / (24 * 3600_000))} #${i}`);
      await r.clock.advance(step);
    }
    await settle();
    await r.join(away);
    await drain(r, () => unanswered(away) === 0, 'the whole outbox');
    expect(away.state.outbox.filter((e) => e.dropped)).toEqual([]);
    expect(away.state.outbox).toHaveLength(205);
    expect(await r.table.read((s) => s.characters[HERO]?.text['notes'])).toBe('day 58 #199');
  }, LONG);

  it('a device restored from an older copy loses nothing and applies nothing twice', async () => {
    const { room: r, phone } = await withHero();
    await phone.close();
    await until(() => !phone.connected, 'the disconnection');
    const sent = await notes(phone, 'before the copy');
    const copy = phone.state;
    await r.join(phone);
    await drain(r, () => unanswered(phone) === 0, 'the outcome');
    await r.send(phone, 'setText', { character: HERO, field: 'notes', value: 'after the copy' });
    await phone.close();

    const restored = restart(r, alice, copy);
    const offline = await restored.submit('setText', { character: HERO, field: 'backstory', value: 'written after the restore' });
    await r.join(restored);
    await drain(r, () => unanswered(restored) === 0, 'the outcomes');

    expect(entryOf(restored, commandKey(sent))?.result?.status).toBe('accepted');
    expect(entryOf(restored, commandKey(offline))?.result?.status).toBe('accepted');
    expect(await r.storage.commandFacts(commandKey(sent))).toHaveLength(1);
    const hero = await r.table.read((s) => s.characters[HERO]?.text);
    expect(hero).toMatchObject({ notes: 'after the copy', backstory: 'written after the restore' });
  });
});

describe('a command no table could take', () => {
  it('is refused before it is kept, and the ones after it go on', async () => {
    const { room: r, phone } = await withHero();
    const before = phone.state.outbox.length;
    await expect(phone.submit('x'.repeat(65), {})).rejects.toMatchObject({ code: 'unreadable' });
    await expect(phone.submit('setText', { character: HERO }, { base: { epoch: 'E1', seq: 0 } })).rejects.toMatchObject({ code: 'unreadable' });
    await expect(notes(phone, 'x'.repeat(1024 * 1024))).rejects.toMatchObject({ code: 'tooBig' });
    expect(phone.state.outbox).toHaveLength(before);
    expect((await r.send(phone, 'setText', { character: HERO, field: 'notes', value: 'fine' })).result?.status).toBe('accepted');
  });

  it('is dropped when an older build kept it, and the connection holds', async () => {
    const { room: r, phone } = await withHero();
    await phone.close();
    const away = restart(r, alice, phone.state);
    const good = await notes(away, 'kept');
    const [entry] = away.state.outbox.slice(-1);
    if (!entry) throw new Error('no command');
    const bad = { ...entry, command: { ...entry.command, id: { ...entry.command.id, nonce: 'B'.repeat(22) }, base: { epoch: 'E1', seq: 0 } } };
    const back = restart(r, alice, { ...away.state, outbox: [...away.state.outbox.slice(0, -1), bad, entry] });
    expect(await r.join(back)).toBe('member');
    await drain(r, () => entryOf(back, commandKey(good))?.result !== undefined, 'the good one');
    expect(entryOf(back, commandKey(bad.command))?.dropped).toBe('unreadable');
    expect(back.connected).toBe(true);
  });

  it('is not made of several that fit alone: they go in more messages', async () => {
    const { room: r, phone } = await withHero();
    await phone.close();
    const away = restart(r, alice, phone.state);
    for (let i = 0; i < 4; i++) await notes(away, `${i}${'x'.repeat(400 * 1024)}`);
    await r.join(away);
    // Each has an answer of its own, whatever it is.
    await drain(r, () => away.state.outbox.every((e) => e.result ?? e.dropped), 'the answers');
    expect(away.connected).toBe(true);
  });
});

describe('prediction', () => {
  it("shows the player's own commands at once, and waiting for the DM when they need approval", async () => {
    const { room: r, phone } = await withHero();
    await phone.close();
    const offline = restart(r, alice, phone.state, { predict: predictor });
    const note = await notes(offline, 'Predicted.');
    const level = await offline.submit('gainLevel', { character: HERO, class: 'srd52:class/warlock' });

    const shown = offline.shown;
    expect(shown.status).toEqual({ [commandKey(note)]: 'applied', [commandKey(level)]: 'waiting' });
    expect((shown.view as PlayerView).characters[HERO]).toMatchObject({ text: { notes: 'Predicted.' } });
    expect((offline.view as PlayerView).characters[HERO]).not.toMatchObject({ text: { notes: 'Predicted.' } });

    await r.join(offline);
    await until(() => entryOf(offline, commandKey(note))?.result !== undefined && entryOf(offline, commandKey(level))?.result !== undefined, 'the outcomes');
    expect(offline.shown.status).toEqual({ [commandKey(level)]: 'waiting' });
    expect((offline.shown.view as PlayerView).characters[HERO]).toMatchObject({ text: { notes: 'Predicted.' } });
  });
});

/** Repeatable choices for the simulation. */
function choices(seed: number): (n: number) => number {
  let s = seed >>> 0;
  return (n) => {
    s = (Math.imul(s, 1_664_525) + 1_013_904_223) >>> 0;
    return s % n;
  };
}

/** A connection the test can cut without a `bye`, as when Wi-Fi drops. */
interface Line {
  connection: Connection | null
}

describe('many clients', () => {
  it('ten clients with drops and reconnects end with the table’s state, no command lost or applied twice', async () => {
    const opened = await open();
    room = opened.room;
    const { room: r, dm } = opened;
    const players: { client: TableClient, device: SigningKeyPair, hero: string, line: Line, last: string | null }[] = [];
    for (let i = 0; i < 9; i++) {
      const device = key(120 + i);
      const person = pub(key(100 + i));
      const hero = `chr_sim0000${i}`;
      await r.accepted(dm, 'addMember', { person, name: `Player ${i}` });
      const client = await admit(r, dm, device, person);
      await r.accepted(dm, 'createCharacter', character(hero, `Hero ${i}`));
      await r.accepted(dm, 'assignCharacter', { character: hero, person });
      await r.clock.advance(1000);
      players.push({ client, device, hero, line: { connection: null }, last: null });
    }
    const dial = async (line: Line): Promise<Connection> => {
      const connection = await r.transport.connect();
      line.connection = connection;
      return connection;
    };
    for (const p of players) {
      await p.client.close();
      await until(() => !p.client.connected, 'the first disconnection');
      await p.client.connect(await dial(p.line));
    }

    const pick = choices(7);
    const signed: Command[] = [];
    for (let step = 0; step < 400; step++) {
      const p = players[pick(players.length)];
      if (!p) continue;
      const roll = pick(100);
      if (roll < 60) {
        p.last = `${p.hero} step ${step}`;
        signed.push(await p.client.submit('setText', { character: p.hero, field: 'notes', value: p.last }));
      } else if (roll < 75 && p.client.connected) {
        await p.line.connection?.close();
      } else if (roll < 90 && !p.client.connected) {
        await p.client.connect(await dial(p.line)).catch(() => {});
      } else if (p.client.connected) {
        await p.client.close();
      }
      if (pick(4) === 0) await r.clock.advance(250);
      await settle(pick(4));
    }

    for (const p of players) {
      if (!p.client.connected) await p.client.connect(await dial(p.line));
    }
    await drain(r, () => players.every((p) => unanswered(p.client) === 0), 'every outcome');

    for (const p of players) {
      expect(p.client.state.outbox.every((e) => e.result?.status === 'accepted')).toBe(true);
      const hero = await r.table.read((s) => s.characters[p.hero]?.text['notes']);
      expect(hero).toBe(p.last ?? undefined);
    }
    // Every command signed is in the log exactly once.
    for (const command of signed) {
      const facts = await r.storage.commandFacts(commandKey(command));
      expect(facts.filter((f) => f.command && commandKey(f.command) === commandKey(command))).toHaveLength(1);
    }
    // A view kept by patches equals the full view the table sends now.
    for (const p of players) {
      const kept = p.client.view;
      await p.client.resync();
      await until(() => p.client.view !== kept, 'the full view');
      expect(p.client.view).toEqual(kept);
    }
  }, LONG);
});
