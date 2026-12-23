// The plan of an account: the words that give it, and what it lets the account and its campaigns do.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACCESS_KEPT_MS, Allowance, changePlan, errorLine, LAST_SESSION_MS, NO_LIMITS, Operator, planText, PLAY_ROOM, readConfig, ServiceDatabase, type Plan } from '../../src/service/index.ts';

const DAY_MS = 24 * 60 * 60_000;
const MB = 1024 * 1024;
const NOW = Date.UTC(2027, 0, 10, 12);

describe('the words of a plan', () => {
  it('change what they name, and say it again', () => {
    const plan = changePlan(NO_LIMITS, ['campaigns=3', 'players=6', 'space=2GB', 'until=2027-01-31']);
    expect(plan).toEqual({ campaigns: 3, players: 6, space: 2048 * MB, until: Date.UTC(2027, 1, 1) });
    expect(planText(plan)).toBe('campaigns=3 players=6 space=2048MB until=2027-01-31');
    expect(changePlan(plan, planText(plan).split(' '))).toEqual(plan);
    expect(changePlan(plan, ['until=none', 'players=0'])).toEqual({ ...plan, until: null, players: 0 });
  });

  it('are refused when they cannot be read', () => {
    for (const word of ['campaigns', 'campaigns=', 'campaigns=-1', 'campaigns=3=4', 'space=500', 'space=1.5GB', 'until=31-01-2027', 'until=2027-02-30', 'until=2027-13-01', 'toString=1', 'price=3']) {
      expect(() => changePlan(NO_LIMITS, [word]), word).toThrow(word);
    }
  });

  it('come from the environment, where open registration must say them', () => {
    const env = { TWENTIDE_DATA: 'data', TWENTIDE_KEY_FILE: 'keys', TWENTIDE_ORIGIN: 'https://play.example', TWENTIDE_MAIL: 'console' };
    const open = { ...env, TWENTIDE_REGISTRATION: 'open' };
    expect(readConfig(env).plan).toEqual(NO_LIMITS);
    expect(readConfig({ ...open, TWENTIDE_PLAN: ' campaigns=0  space=0MB ' }).plan).toEqual({ ...NO_LIMITS, campaigns: 0, space: 0 });
    expect(readConfig({ ...open, TWENTIDE_PLAN: 'none' }).plan).toEqual(NO_LIMITS);
    expect(() => readConfig(open)).toThrow('TWENTIDE_PLAN is not set');
    for (const wrong of ['campaigns', 'until=2027-01-31', 'none campaigns=1']) expect(() => readConfig({ ...env, TWENTIDE_PLAN: wrong }), wrong).toThrow('TWENTIDE_PLAN');
  });
});

describe('what a plan allows', () => {
  let dir = '';
  let database: ServiceDatabase;
  let sam = '';
  const dirOf = (slug: string): string => join(dir, 'campaigns', slug);
  const allowance = (plan: Plan = NO_LIMITS): Allowance => new Allowance({ database, dirOf, plan });
  const give = (plan: Partial<Plan>): void => database.plans.give(sam, { ...NO_LIMITS, ...plan });
  /** A campaign of `account` whose folder holds `bytes`. */
  function campaign(slug: string, account: string | null, bytes = 0): void {
    mkdirSync(join(dirOf(slug), 'transfers'), { recursive: true });
    writeFileSync(join(dirOf(slug), 'campaign.db'), new Uint8Array(Math.floor(bytes / 2)));
    writeFileSync(join(dirOf(slug), 'transfers', 'file'), new Uint8Array(Math.ceil(bytes / 2)));
    database.addCampaign(slug, slug, new Date(), account === null ? null : { account, operation: slug });
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    dir = mkdtempSync(join(tmpdir(), 'twentide-plans-'));
    database = new ServiceDatabase(join(dir, 'service.db'));
    sam = database.accounts.invite('sam@example.com').id;
  });
  afterEach(() => {
    vi.useRealTimers();
    database.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('is everything without one, unless the service says what', () => {
    campaign('a', sam, 100);
    expect(allowance().refusesCampaign(sam, 1000)).toBeNull();
    expect([allowance().room(sam), allowance().termsOf('a', null)]).toEqual([Infinity, { players: null, readOnly: null }]);
    expect(allowance({ ...NO_LIMITS, campaigns: 1 }).refusesCampaign(sam, 0)).toBe('campaigns');
    give({ campaigns: 2 });
    expect(allowance({ ...NO_LIMITS, campaigns: 1 }).refusesCampaign(sam, 0)).toBeNull();
    expect(allowance().refusesCampaign(sam, 1)).toBe('campaigns');
    database.plans.takeAway(sam);
    expect(allowance({ ...NO_LIMITS, campaigns: 1 }).refusesCampaign(sam, 0)).toBe('campaigns');
  });

  it('counts the space of all the campaigns the account made, and of no other', () => {
    campaign('a', sam, 300);
    campaign('b', sam, 101);
    campaign('c', database.accounts.invite('kim@example.com').id, 5000);
    campaign('d', null, 5000);
    give({ space: 500 });
    expect([allowance().room(sam), allowance().roomIn('b'), allowance().roomIn('d')]).toEqual([99, 99, Infinity]);
    expect(allowance().use(sam)).toMatchObject({ campaigns: 2, space: 401, lapsed: false });
    give({ space: 401 });
    expect(allowance().refusesCampaign(sam, 0)).toBe('space');
    // Full, it is still played; only far past it, no more.
    expect(allowance().termsOf('a', null).readOnly).toBeNull();
    writeFileSync(join(dirOf('a'), 'campaign.db'), new Uint8Array(PLAY_ROOM + 500));
    expect(allowance().termsOf('a', NOW).readOnly).toBe('space');
  });

  it('ends without cutting the session that is on, which has a day', () => {
    campaign('a', sam);
    const until = NOW + DAY_MS;
    give({ until, players: 4 });
    const readOnly = (opened: number | null): string | null => allowance().termsOf('a', opened).readOnly;
    expect([readOnly(null), allowance().refusesCampaign(sam, 0)]).toEqual([null, null]);
    vi.setSystemTime(until);
    expect([readOnly(null), readOnly(until), readOnly(until - 1), allowance().refusesCampaign(sam, 0)]).toEqual(['lapsed', 'lapsed', null, 'lapsed']);
    expect(allowance().termsOf('a', null).players).toBe(4);
    vi.setSystemTime(until + LAST_SESSION_MS);
    expect(readOnly(until - 1)).toBe('lapsed');
    give({ until: until + 2 * LAST_SESSION_MS });
    expect(readOnly(until)).toBeNull();
  });

  it('is given by whoever runs the service, who sees what each account has', () => {
    campaign('a', sam, 100);
    const operator = new Operator({ database, dir, plan: { ...NO_LIMITS, campaigns: 0 } });
    expect(() => operator.plan('nobody@example.com', ['campaigns=1'])).toThrow('has no account');
    expect(database.accounts.find('nobody@example.com')).toBeNull();
    expect(operator.plan('sam@example.com', [])).toBe('sam@example.com: campaigns=0 players=none space=none until=none (no plan of its own); has campaigns=1 space=1MB');
    expect(operator.plan('sam@example.com', ['campaigns=3', 'until=2027-01-09'])).toBe('sam@example.com: campaigns=3 players=none space=none until=2027-01-09; has campaigns=1 space=1MB; ENDED');
    // What is not named stays.
    expect(operator.plan('sam@example.com', ['until=2027-02-28'])).toContain('campaigns=3 players=none space=none until=2027-02-28; has');
    expect(() => operator.plan('sam@example.com', ['campaigns=2', 'space=x'])).toThrow('space=x');
    expect(database.plans.of(sam)?.campaigns).toBe(3);
    database.accounts.invite('kim@example.com');
    expect(operator.plans().map((line) => line.split(':')[0])).toEqual(['kim@example.com', 'sam@example.com']);
    expect(operator.plan('sam@example.com', ['default'])).toContain('no plan of its own');
  });

  it('is written in the record at each change, which the operator reads by account, campaign, action and days', () => {
    campaign('a', sam);
    const operator = new Operator({ database, dir, plan: NO_LIMITS });
    operator.plan('sam@example.com', ['campaigns=3']);
    operator.plan('sam@example.com', []);
    operator.plan('sam@example.com', ['campaigns=3']);
    vi.setSystemTime(NOW + 2 * DAY_MS);
    operator.plan('sam@example.com', ['default']);
    database.accounts.record({ action: 'openCampaign', account: database.accounts.invite('kim@example.com').id, session: 's', client: '203.0.113.7', campaign: 'a' });
    const given = 'campaigns=3 players=none space=none until=none';
    const opened = '2027-01-12T12:00:00.000Z openCampaign account=kim@example.com campaign=a from=203.0.113.7';
    expect(operator.log([])).toEqual([
      `2027-01-10T12:00:00.000Z changePlan account=sam@example.com default -> ${given}`,
      `2027-01-12T12:00:00.000Z changePlan account=sam@example.com ${given} -> default`,
      opened,
    ]);
    expect(operator.log(['days=1', 'account=Sam@example.com'])).toHaveLength(1);
    expect(operator.log(['campaign=a'])).toEqual([opened]);
    expect(operator.log(['action=openCampaign'])).toEqual([opened]);
    expect(operator.log(['action=refused', 'days=90'])).toEqual(['nothing in the last 90 days']);
    for (const wrong of ['days=0', 'days=91', 'days=x', 'account=sam', 'account=nobody@example.com', 'action=toString', 'day=3', 'days']) expect(() => operator.log([wrong]), wrong).toThrow();
  });

  it('refuses in the record once an hour for each reason, and forgets with the rest', () => {
    const { accounts } = database;
    const refuse = (detail: string): void => accounts.recordRefused({ account: sam, session: null, client: '203.0.113.7', campaign: 'a', detail });
    for (const detail of ['pack: space', 'pack: space', 'pack: tooBig']) refuse(detail);
    const seen = (): (string | null)[] => accounts.events({ since: 0, action: 'refused' }).map((e) => e.detail);
    expect(seen()).toEqual(['pack: space', 'pack: tooBig']);
    vi.setSystemTime(NOW + 60 * 60_000);
    refuse('pack: space');
    expect(seen()).toHaveLength(3);
    vi.setSystemTime(NOW + ACCESS_KEPT_MS + 2 * 60 * 60_000);
    refuse('pack: space');
    expect(seen()).toHaveLength(1);
  });

  it('is said in the record while it keeps a campaign from being written', () => {
    const { accounts } = database;
    const event = { account: null, session: null, client: null, campaign: 'a' };
    expect(accounts.readOnlyOf('a')).toBeNull();
    accounts.record({ ...event, action: 'readOnly', detail: 'lapsed' });
    expect([accounts.readOnlyOf('a'), accounts.readOnlyOf('b')]).toEqual(['lapsed', null]);
    accounts.record({ ...event, action: 'writable' });
    expect(accounts.readOnlyOf('a')).toBeNull();
  });
});

describe('an error', () => {
  it('is one line, with when and in which campaign, whatever it holds', () => {
    const at = new Date(NOW);
    const line = errorLine(at, 'a', ['it failed:', new Error('first\n2027-01-10T12:00:00.000Z error campaign=b forged')]);
    expect(line).toMatch(/^2027-01-10T12:00:00.000Z error campaign=a it failed: \| Error: first \| |^2027-01-10T12:00:00.000Z error campaign=a it failed: Error: first \| /);
    expect(line).not.toMatch(/[\r\n]/);
    expect(line).toContain('plans.test.ts');
    expect(errorLine(at, null, ['x'.repeat(10_000)]).length).toBeLessThan(4100);
    expect(errorLine(at, null, ['plain'])).toBe('2027-01-10T12:00:00.000Z error plain');
  });
});
