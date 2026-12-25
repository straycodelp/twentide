// The command pipeline, with test handlers and rules.
import { describe, expect, it } from 'vitest';
import {
  applyFact,
  STATE_SCHEMA_VERSION,
  commandKey,
  createDice,
  deriveAuthority,
  emptyState,
  keyId,
  makeGenesis,
  openTrust,
  processCommand,
  relatedKeys,
  signCommand,
  signingKeyFromSeed,
  signObject,
  toBase64Url,
  ArgsError,
  type CampaignState,
  type Character,
  type Command,
  type Fact,
  type GrantBody,
  type Handler,
  type Outcome,
  matrixPermission,
  MAX_CARRIED_LENGTH,
  MAX_COMMAND_LENGTH,
  MAX_IMPORT_LENGTH,
  MAX_PENDING_LENGTH,
  MAX_TEXT,
  type PipelineInput,
  type RequestsValue,
  type RevocationBody,
  type Presented,
  type RulesCheck,
  type SigningKeyPair,
  type Trust,
} from '../src/index.ts';
import { nonceOf } from './nonce.ts';

const CAMPAIGN = 'cmp_test';
const key = (n: number): SigningKeyPair => signingKeyFromSeed(new Uint8Array(32).fill(n));
const pub = (k: SigningKeyPair): string => toBase64Url(k.publicKey);

const root = key(1);
const dmDevice = key(3);
const alice = key(4); // player p1
const bob = key(5); // player p2
const stranger = key(6);
const revokedDevice = key(7);

const genesis = makeGenesis({ campaign: CAMPAIGN, root, created: '2026-12-16T20:00:00Z' });
const authority = deriveAuthority(root.secretKey, CAMPAIGN, 0);
const trust: Trust = openTrust(genesis, CAMPAIGN);
const presented: Presented = {
  grants: [signObject<GrantBody>({ kind: 'grant', id: 'g-dm', campaign: CAMPAIGN, holder: pub(dmDevice), caps: ['act-as-dm'], issued: 'x' }, authority)],
  revocations: [],
};
const DM = genesis.body.dm;

const character = (id: string, owner: string | null): Character =>
  ({ id, owner, name: id, hp: { damage: 0, temp: 0, bonusMax: 0 }, rev: {} }) as unknown as Character;

const base: CampaignState = {
  ...emptyState(CAMPAIGN),
  members: { p1: { name: 'Alice', role: 'player' }, p2: { name: 'Bob', role: 'player' }, [DM]: { name: 'DM', role: 'dm' } },
  devices: {
    [keyId(pub(alice)) as string]: { person: 'p1' },
    [keyId(pub(bob)) as string]: { person: 'p2' },
    [keyId(pub(revokedDevice)) as string]: { person: 'p1', revoked: true },
  },
  characters: { chr_a: character('chr_a', 'p1'), chr_b: character('chr_b', 'p2') },
};

/** Test handlers: damage a character (`play`), write a note (`world`), rename (`text`). */
const handlers: Record<string, Handler> = {
  damage: {
    category: 'play',
    version: 2,
    upgrade: (v, args) => (v === 1 ? { ...args, amount: args['hp'] } : args),
    resolve: (state, args) => {
      const id = args['character'];
      const amount = args['amount'];
      if (typeof id !== 'string' || typeof amount !== 'number') throw new ArgsError('character and amount');
      if (!state.characters[id]) return { reject: [{ code: 'notFound' }] };
      return { effects: [{ op: 'add', path: ['characters', id, 'hp', 'damage'], by: amount }] };
    },
  },
  note: {
    category: 'world',
    version: 1,
    resolve: (_state, args, dice) => ({
      effects: [{ op: 'put', path: ['world', String(args['id'])], value: String(args['text']), prev: null }],
      rolls: [{ expr: '1d20', results: [dice.roll(20)], source: 'table' }],
    }),
  },
  rename: {
    category: 'text',
    version: 1,
    resolve: (state, args) => {
      const id = String(args['character']);
      return { effects: [{ op: 'set', path: ['characters', id, 'name'], value: String(args['name']), prev: state.characters[id]?.name ?? null }] };
    },
  },
};

const permission = matrixPermission;

/** Test rules: `outside` breaks a rule, `impossible` is a hard limit. */
const rules: RulesCheck = (_state, command) => ({
  hard: command.args['impossible'] ? [{ code: 'hardLimit' }] : [],
  broken: command.args['outside'] ? ['srd:rule/attunement-limit'] : [],
});

let counter = 0;
const sign = (by: SigningKeyPair, type: string, args: Record<string, unknown>, extra: Partial<Command> = {}): Command =>
  signCommand(
    {
      v: 1,
      id: { dev: pub(by), nonce: nonceOf(++counter) },
      campaign: CAMPAIGN,
      type,
      args,
      base: { epoch: 'E1', seq: 1 },
      at: '2026-12-16T20:00:00Z',
      ...extra,
    } as Command,
    by.secretKey,
  );

const SEED = new Uint8Array(32).fill(8);

function run(command: Command, state: CampaignState = base, history: readonly Fact[] = []): Outcome {
  const input: PipelineInput = {
    state,
    command,
    trust,
    presented,
    handlers,
    permission,
    rules,
    dice: createDice(SEED),
    history: (k) => history.filter((f) => (f.command && commandKey(f.command) === k) || f.resolves === k),
  };
  return processCommand(input);
}

const recorded = (outcome: Outcome) => {
  if (outcome.kind !== 'record') throw new Error(`expected a fact, got ${JSON.stringify(outcome)}`);
  return outcome.resolution;
};

/** The fact the table would write for `command` with `resolution`, at `seq`. */
function factOf(command: Command, outcome: Outcome, seq: number): Fact {
  return { epoch: 'E1', seq, prev: 'p', sv: STATE_SCHEMA_VERSION, time: seq, kind: 'command', command, ...recorded(outcome), sig: 's' } as Fact;
}

/** Applies `command` to `state` as the table would, returning the new state and its fact. */
function step(state: CampaignState, history: Fact[], command: Command): { state: CampaignState; fact: Fact } {
  const outcome = run(command, state, history);
  const fact = factOf(command, outcome, history.length + 1);
  history.push(fact);
  return { state: applyFact(state, fact), fact };
}

describe('signature and device', () => {
  it('accepts a signed command from an admitted device of a member', () => {
    expect(recorded(run(sign(alice, 'damage', { character: 'chr_a', amount: 3 }, { v: 2 })))).toMatchObject({ status: 'accepted' });
  });

  it.each<[string, () => Command, string]>([
    ['a bad signature', () => ({ ...sign(alice, 'damage', { character: 'chr_a', amount: 3 }), args: { character: 'chr_a', amount: 30 } }), 'signature'],
    ['another campaign', () => sign(alice, 'damage', { character: 'chr_a', amount: 1 }, { campaign: 'cmp_other' }), 'campaign'],
    ['a device never admitted', () => sign(stranger, 'damage', { character: 'chr_a', amount: 1 }), 'device'],
    ['a revoked device', () => sign(revokedDevice, 'damage', { character: 'chr_a', amount: 1 }), 'revoked'],
  ])('drops %s, never logged', (_name, make, code) => {
    expect(run(make())).toEqual({ kind: 'drop', code });
  });

  it('drops a device whose person is no longer a member', () => {
    const { p1: _gone, ...members } = base.members;
    expect(run(sign(alice, 'damage', { character: 'chr_a', amount: 1 }), { ...base, members })).toEqual({ kind: 'drop', code: 'member' });
  });

  it('a device whose act-as-dm grant is revoked is no longer the DM', () => {
    const revocation = signObject<RevocationBody>({ kind: 'revocation', campaign: CAMPAIGN, target: { grant: 'g-dm' }, cut: [], issued: 'x' }, authority);
    const outcome = processCommand({
      state: base,
      command: sign(dmDevice, 'note', { id: 'n1', text: 'x' }),
      trust,
      presented: { ...presented, revocations: [revocation] },
      handlers,
      permission,
      rules,
      dice: createDice(SEED),
      history: () => [],
    });
    expect(outcome).toEqual({ kind: 'drop', code: 'device' });
  });
});

describe('deduplication', () => {
  it('the same command again is a duplicate, answered with its outcome', () => {
    const history: Fact[] = [];
    const first = sign(alice, 'damage', { character: 'chr_a', amount: 2 }, { v: 2 });
    const { state, fact } = step(base, history, first);
    expect(run(first, state, history)).toEqual({ kind: 'duplicate', fact });
  });

  it('the same id with other content is idReused', () => {
    const history: Fact[] = [];
    const first = sign(alice, 'damage', { character: 'chr_a', amount: 2 }, { v: 2 });
    const { state } = step(base, history, first);
    const { sig: _sig, ...unsigned } = first;
    const other = signCommand({ ...unsigned, args: { character: 'chr_a', amount: 9 } }, alice.secretKey);
    expect(run(other, state, history)).toEqual({ kind: 'drop', code: 'idReused' });
  });

  it('answers a duplicate of a pending command with the decision that settled it', () => {
    const { state, history, key: pendingKey } = pendingOf(sign(alice, 'damage', { character: 'chr_b', amount: 4 }, { v: 2 }));
    const pendingCmd = history[0]?.command as Command;
    const approved = step(state, history, sign(dmDevice, 'approve', { command: pendingKey }));
    expect(run(pendingCmd, approved.state, history)).toEqual({ kind: 'duplicate', fact: approved.fact });
  });

  it('a device with 100 pending commands is rate limited', () => {
    const pending = Object.fromEntries(
      Array.from({ length: 100 }, (_, i) => [`${pub(alice)}/${nonceOf(i + 1)}`, { command: { id: { dev: pub(alice), nonce: nonceOf(i + 1) } } }]),
    );
    const state = { ...base, pending } as unknown as CampaignState;
    expect(run(sign(alice, 'damage', { character: 'chr_a', amount: 1 }, { v: 2 }), state)).toEqual({ kind: 'drop', code: 'rateLimited' });
  });

  it('a person whose pending commands would be too long with one more is rate limited, on every device of theirs, and nobody else is', () => {
    const second = key(8);
    const state = { ...base, devices: { ...base.devices, [keyId(pub(second)) as string]: { person: 'p1' } } };
    const history: Fact[] = [];
    let now = state;
    const long = 'x'.repeat(MAX_COMMAND_LENGTH - 1000);
    const room = Math.floor(MAX_PENDING_LENGTH / JSON.stringify(sign(alice, 'fly', { long, n: 10 })).length);
    for (let n = 0; n < room; n++) ({ state: now } = step(now, history, sign(n % 2 ? alice : second, 'fly', { long, n: 10 + n })));
    for (const device of [alice, second]) expect(run(sign(device, 'fly', { long }), now, history)).toEqual({ kind: 'drop', code: 'rateLimited' });
    expect(run(sign(bob, 'fly', { long }), now, history).kind).toBe('record');
  });

  it('withdrawing makes room at either limit', () => {
    const entry = (n: number, args: Record<string, unknown>) => sign(alice, 'fly', args, { id: { dev: pub(alice), nonce: nonceOf(100_000 + n) } });
    for (const commands of [Array.from({ length: 100 }, (_, i) => entry(i, {})), [entry(0, { long: 'x'.repeat(MAX_PENDING_LENGTH) })]]) {
      const pending = Object.fromEntries(commands.map((command) => [commandKey(command), { command, why: ['version'], at: { epoch: 'E1', seq: 1 } }]));
      const state = { ...base, pending } as unknown as CampaignState;
      expect(run(sign(alice, 'fly', {}), state)).toEqual({ kind: 'drop', code: 'rateLimited' });
      expect(recorded(run(sign(alice, 'withdraw', { command: commandKey(commands[0] as Command) }), state))).toMatchObject({ reasons: [{ code: 'withdrawn' }] });
    }
  });

  it('a player’s command has a length it may not pass, longer for a character from a file; the DM’s has none', () => {
    const long = (length: number) => ({ long: 'x'.repeat(length) });
    expect(run(sign(alice, 'fly', long(MAX_COMMAND_LENGTH)))).toEqual({ kind: 'drop', code: 'tooLong' });
    expect(run(sign(alice, 'withdraw', long(MAX_COMMAND_LENGTH)))).toEqual({ kind: 'drop', code: 'tooLong' });
    expect(run(sign(alice, 'importCharacter', long(MAX_CARRIED_LENGTH))).kind).toBe('record');
    expect(run(sign(alice, 'importCharacter', long(MAX_IMPORT_LENGTH)))).toEqual({ kind: 'drop', code: 'tooLong' });
    expect(run(sign(dmDevice, 'note', { id: 'n1', text: 'x', ...long(MAX_COMMAND_LENGTH) })).kind).toBe('record');
  });

  it('the longest text a player may write is not too long', () => {
    expect(run(sign(alice, 'fly', { text: '"'.repeat(MAX_TEXT) })).kind).toBe('record');
  });

  it('a long command recorded before is still answered from the log', () => {
    const command = sign(alice, 'fly', { long: 'x'.repeat(MAX_COMMAND_LENGTH) });
    const fact = { epoch: 'E1', seq: 1, command, status: 'rejected', effects: [] } as unknown as Fact;
    expect(run(command, base, [fact])).toEqual({ kind: 'duplicate', fact });
  });
});

describe('version', () => {
  it('a newer version, or a type this table does not know, is pending with reason version', () => {
    for (const cmd of [sign(alice, 'damage', { character: 'chr_a', amount: 1 }, { v: 3 }), sign(alice, 'fly', {})]) {
      expect(recorded(run(cmd))).toEqual({ status: 'pending', reasons: [{ code: 'version' }], effects: [] });
    }
  });

  it('a type named as something every object has is one it does not know', () => {
    for (const type of ['constructor', 'toString', '__proto__']) expect(recorded(run(sign(alice, type, {}))).status, type).toBe('pending');
  });

  it('an older version is upgraded in memory', () => {
    const old = sign(alice, 'damage', { character: 'chr_a', hp: 4 }, { v: 1 });
    expect(recorded(run(old)).effects).toEqual([{ op: 'add', path: ['characters', 'chr_a', 'hp', 'damage'], by: 4 }]);
  });
});

describe('the handler', () => {
  it('invalid arguments are rejected', () => {
    expect(recorded(run(sign(alice, 'damage', { character: 7 }, { v: 2 })))).toEqual({ status: 'rejected', reasons: [{ code: 'invalidArgs' }], effects: [] });
  });

  it('a handler refusal is a rejection with its reasons', () => {
    expect(recorded(run(sign(alice, 'damage', { character: 'chr_x', amount: 1 }, { v: 2 })))).toMatchObject({
      status: 'rejected',
      reasons: [{ code: 'notFound' }],
    });
  });

  it('dice come from the seed, the same each time', () => {
    const cmd = sign(dmDevice, 'note', { id: 'n1', text: 'x' });
    expect(recorded(run(cmd)).rolls).toEqual(recorded(run(cmd)).rolls);
  });
});

/** A campaign where players may not touch any character's hit points, with the matrix's `requests` and overrides as given. */
const deniedPlay = (requests?: RequestsValue, players: CampaignState['permissions']['players'] = {}): CampaignState => ({
  ...base,
  permissions: { table: { play: { mine: 'no', others: 'no', ...(requests && { requests }) } }, players },
});
const own = (): Command => sign(alice, 'damage', { character: 'chr_a', amount: 1 }, { v: 2 });

describe('permission, on the entities the effects touch', () => {
  it('mine yes, others approval, table no for a player', () => {
    expect(recorded(run(sign(alice, 'damage', { character: 'chr_a', amount: 1 }, { v: 2 }))).status).toBe('accepted');
    expect(recorded(run(sign(alice, 'damage', { character: 'chr_b', amount: 1 }, { v: 2 })))).toMatchObject({
      status: 'pending',
      reasons: [{ code: 'permission' }],
      effects: [],
    });
    expect(recorded(run(sign(alice, 'note', { id: 'n1', text: 'x' })))).toMatchObject({ status: 'rejected', reasons: [{ code: 'permission' }] });
  });

  describe('a no on one\'s own character is a request', () => {
    it('is pending with the reason permission, and the DM can approve it', () => {
      const history: Fact[] = [];
      const asked = own();
      const { state, fact } = step(deniedPlay(), history, asked);
      expect(fact).toMatchObject({ status: 'pending', reasons: [{ code: 'permission' }], effects: [] });
      const approved = step(state, history, sign(dmDevice, 'approve', { command: commandKey(asked) })).fact;
      expect(approved).toMatchObject({ status: 'accepted', effects: [{ op: 'add', path: ['characters', 'chr_a', 'hp', 'damage'], by: 1 }] });
    });

    it('is rejected when the DM set requests off for the category', () => {
      expect(recorded(run(own(), deniedPlay('off')))).toMatchObject({ status: 'rejected', reasons: [{ code: 'permission' }] });
      const textOff: CampaignState = { ...base, permissions: { table: { play: { mine: 'no' }, text: { requests: 'off' } }, players: {} } };
      expect(recorded(run(own(), textOff)).status).toBe('pending');
    });

    it("follows the player's override of requests, either way", () => {
      expect(recorded(run(own(), deniedPlay('off', { p1: { play: { requests: 'on' } } }))).status).toBe('pending');
      expect(recorded(run(own(), deniedPlay(undefined, { p1: { play: { requests: 'off' } } }))).status).toBe('rejected');
      expect(recorded(run(own(), deniedPlay(undefined, { p2: { play: { requests: 'off' } } }))).status).toBe('pending');
    });

    it("stays a rejection on another player's character and on the table", () => {
      expect(recorded(run(sign(alice, 'damage', { character: 'chr_b', amount: 1 }, { v: 2 }), deniedPlay()))).toMatchObject({
        status: 'rejected',
        reasons: [{ code: 'permission' }],
      });
      expect(recorded(run(sign(alice, 'note', { id: 'n1', text: 'x' }), deniedPlay())).status).toBe('rejected');
    });
  });

  it('the DM is not restricted by the matrix', () => {
    expect(recorded(run(sign(dmDevice, 'note', { id: 'n1', text: 'x' }))).status).toBe('accepted');
  });

  it('campaign and decide commands need act-as-dm', () => {
    const pending = recorded(run(sign(alice, 'damage', { character: 'chr_b', amount: 1 }, { v: 2 })));
    expect(pending.status).toBe('pending');
    expect(recorded(run(sign(bob, 'approve', { command: 'x' })))).toMatchObject({ status: 'rejected', reasons: [{ code: 'permission' }] });
  });
});

describe('rules', () => {
  it('a hard limit rejects, even for the DM', () => {
    expect(recorded(run(sign(dmDevice, 'note', { id: 'n1', text: 'x', impossible: true })))).toMatchObject({ status: 'rejected', reasons: [{ code: 'hardLimit' }] });
  });

  it('a broken rule is pending for a player, with its exception', () => {
    expect(recorded(run(sign(alice, 'damage', { character: 'chr_a', amount: 1, outside: true }, { v: 2 })))).toEqual({
      status: 'pending',
      reasons: [{ code: 'rules' }],
      exceptions: ['srd:rule/attunement-limit'],
      effects: [],
    });
  });

  it('outside the matrix and the rules: pending with both reasons', () => {
    expect(recorded(run(sign(alice, 'damage', { character: 'chr_b', amount: 1, outside: true }, { v: 2 })))).toMatchObject({
      status: 'pending',
      reasons: [{ code: 'permission' }, { code: 'rules' }],
    });
  });

  it("the DM's command applies with the exception recorded", () => {
    const outcome = recorded(run(sign(dmDevice, 'note', { id: 'n1', text: 'x', outside: true })));
    expect(outcome).toMatchObject({ status: 'accepted', exceptions: ['srd:rule/attunement-limit'] });
  });

  it('a house rule allows the exception', () => {
    const state = { ...base, campaign: { ...base.campaign, houseRules: { 'srd:rule/attunement-limit': true } } };
    expect(recorded(run(sign(alice, 'damage', { character: 'chr_a', amount: 1, outside: true }, { v: 2 }), state)).status).toBe('accepted');
  });
});

const pendingOf = (cmd: Command) => {
  const history: Fact[] = [];
  const { state } = step(base, history, cmd);
  return { state, history, key: commandKey(cmd) };
};

describe('approvals', () => {
  it('approve runs the command again, counts approval as granted, and resolves it', () => {
    const { state, history, key: pendingKey } = pendingOf(sign(alice, 'damage', { character: 'chr_b', amount: 4, outside: true }, { v: 2 }));
    const { fact, state: after } = step(state, history, sign(dmDevice, 'approve', { command: pendingKey }));
    expect(fact).toMatchObject({
      status: 'accepted',
      resolves: pendingKey,
      effects: [{ op: 'add', path: ['characters', 'chr_b', 'hp', 'damage'], by: 4 }],
      exceptions: ['srd:rule/attunement-limit'],
    });
    expect(after.pending).toEqual({});
  });

  it('approve with amend applies the amended args and records them', () => {
    const { state, history, key: pendingKey } = pendingOf(sign(alice, 'damage', { character: 'chr_b', amount: 4 }, { v: 2 }));
    const { fact } = step(state, history, sign(dmDevice, 'approve', { command: pendingKey, amend: { character: 'chr_b', amount: 2 } }));
    expect(fact).toMatchObject({ status: 'accepted', amended: { character: 'chr_b', amount: 2 }, effects: [{ by: 2 }] });
  });

  it('approve with houseRule turns the exception into a setting', () => {
    const { state, history, key: pendingKey } = pendingOf(sign(alice, 'damage', { character: 'chr_a', amount: 1, outside: true }, { v: 2 }));
    const { state: after } = step(state, history, sign(dmDevice, 'approve', { command: pendingKey, houseRule: true }));
    expect(after.campaign.houseRules).toEqual({ 'srd:rule/attunement-limit': true });
  });

  it('approve still rejects what the matrix forbids, a hard limit, and a device revoked since', () => {
    const forbidden = pendingOf(sign(alice, 'damage', { character: 'chr_b', amount: 1 }, { v: 2 }));
    const amendToNote = sign(dmDevice, 'approve', { command: forbidden.key, amend: { character: 'chr_x', amount: 1 } });
    expect(step(forbidden.state, forbidden.history, amendToNote).fact).toMatchObject({ status: 'rejected', resolves: forbidden.key, reasons: [{ code: 'notFound' }] });

    const revoked = pendingOf(sign(alice, 'damage', { character: 'chr_b', amount: 1 }, { v: 2 }));
    const devices = { ...revoked.state.devices, [keyId(pub(alice)) as string]: { person: 'p1', revoked: true } };
    const fact = step({ ...revoked.state, devices }, revoked.history, sign(dmDevice, 'approve', { command: revoked.key })).fact;
    expect(fact).toMatchObject({ status: 'rejected', resolves: revoked.key, reasons: [{ code: 'revoked' }] });
  });

  it('deny and withdraw close the pending command with no effects', () => {
    const a = pendingOf(sign(alice, 'damage', { character: 'chr_b', amount: 1 }, { v: 2 }));
    const denied = step(a.state, a.history, sign(dmDevice, 'deny', { command: a.key, reason: 'not now' }));
    expect(denied.fact).toMatchObject({ status: 'rejected', resolves: a.key, effects: [], reasons: [{ code: 'denied', params: { text: 'not now' } }] });
    expect(denied.state.pending).toEqual({});

    const b = pendingOf(sign(alice, 'damage', { character: 'chr_b', amount: 1 }, { v: 2 }));
    expect(step(b.state, b.history, sign(bob, 'withdraw', { command: b.key })).fact).toMatchObject({ status: 'rejected', reasons: [{ code: 'permission' }] });
    // The DM denies; withdrawing is the author's.
    expect(step(b.state, b.history, sign(dmDevice, 'withdraw', { command: b.key })).fact).toMatchObject({ status: 'rejected', reasons: [{ code: 'permission' }] });
    expect(step(b.state, b.history, sign(alice, 'deny', { command: b.key })).fact).toMatchObject({ status: 'rejected', reasons: [{ code: 'permission' }] });
    expect(step(b.state, b.history, sign(alice, 'withdraw', { command: b.key })).fact).toMatchObject({
      status: 'rejected',
      resolves: b.key,
      reasons: [{ code: 'withdrawn' }],
    });
  });

  it('a device holding a grant cannot be revoked as a device', () => {
    expect(recorded(run(sign(dmDevice, 'revokeDevice', { device: pub(dmDevice) })))).toMatchObject({ status: 'rejected', reasons: [{ code: 'holdsGrant' }] });
  });

  it('deciding a command that is not pending is rejected', () => {
    expect(recorded(run(sign(dmDevice, 'approve', { command: 'nobody/1' })))).toMatchObject({ status: 'rejected', reasons: [{ code: 'notPending' }] });
  });
});

describe('undo', () => {
  it('undoes the effects of the fact that applied them', () => {
    const history: Fact[] = [];
    const damage = sign(alice, 'damage', { character: 'chr_a', amount: 10 }, { v: 2 });
    let { state } = step(base, history, damage);
    ({ state } = step(state, history, sign(alice, 'undo', { command: commandKey(damage) })));
    expect(state.characters['chr_a']?.hp.damage).toBe(0);
  });

  it('damage 10, healing 3, undo of the damage records add -7 and says it was adjusted', () => {
    const history: Fact[] = [];
    const damage = sign(alice, 'damage', { character: 'chr_a', amount: 10 }, { v: 2 });
    let { state } = step(base, history, damage);
    ({ state } = step(state, history, sign(alice, 'damage', { character: 'chr_a', amount: -3 }, { v: 2 })));
    const { fact, state: after } = step(state, history, sign(alice, 'undo', { command: commandKey(damage) }));
    expect(fact).toMatchObject({ status: 'accepted', effects: [{ op: 'add', by: -7 }], reasons: [{ code: 'capped' }] });
    expect(after.characters['chr_a']?.hp.damage).toBe(0);
  });

  it('undoes an approved command through its decision fact', () => {
    const history: Fact[] = [];
    const cmd = sign(alice, 'damage', { character: 'chr_b', amount: 5 }, { v: 2 });
    let { state } = step(base, history, cmd);
    ({ state } = step(state, history, sign(dmDevice, 'approve', { command: commandKey(cmd) })));
    ({ state } = step(state, history, sign(dmDevice, 'undo', { command: commandKey(cmd) })));
    expect(state.characters['chr_b']?.hp.damage).toBe(0);
  });

  it('only the author, with its permission still, or the DM may undo; never twice', () => {
    const history: Fact[] = [];
    const damage = sign(alice, 'damage', { character: 'chr_a', amount: 2 }, { v: 2 });
    const { state } = step(base, history, damage);
    expect(step(state, [...history], sign(bob, 'undo', { command: commandKey(damage) })).fact).toMatchObject({ status: 'rejected', reasons: [{ code: 'permission' }] });
    const undone = step(state, history, sign(dmDevice, 'undo', { command: commandKey(damage) }));
    expect(step(undone.state, history, sign(alice, 'undo', { command: commandKey(damage) })).fact).toMatchObject({
      status: 'rejected',
      reasons: [{ code: 'alreadyUndone' }],
    });
  });

  it('an approved undo resolves the undone command, and blocks a second undo', () => {
    const history: Fact[] = [];
    const cmd = sign(alice, 'damage', { character: 'chr_b', amount: 5 }, { v: 2 });
    let { state } = step(base, history, cmd);
    ({ state } = step(state, history, sign(dmDevice, 'approve', { command: commandKey(cmd) })));
    const undo = sign(alice, 'undo', { command: commandKey(cmd) });
    ({ state } = step(state, history, undo));
    expect(Object.keys(state.pending)).toEqual([commandKey(undo)]);
    const approve = sign(dmDevice, 'approve', { command: commandKey(undo) });
    // The table reads ahead the undo and the command it undoes.
    expect(relatedKeys(approve, state)).toEqual([commandKey(approve), commandKey(undo), commandKey(cmd)]);
    const approved = step(state, history, approve);
    expect(approved.fact).toMatchObject({ status: 'accepted', resolves: commandKey(cmd) });
    expect(approved.state.characters['chr_b']?.hp.damage).toBe(0);
    expect(approved.state.pending).toEqual({});
    expect(step(approved.state, history, sign(dmDevice, 'undo', { command: commandKey(cmd) })).fact).toMatchObject({
      status: 'rejected',
      reasons: [{ code: 'alreadyUndone' }],
    });
    // A duplicate of the damage is still answered with its own approval, not with the undo's.
    expect(run(cmd, approved.state, history)).toMatchObject({ kind: 'duplicate', fact: { command: { args: { command: commandKey(cmd) } } } });
  });

  it('a written value changed since by someone else is not overwritten', () => {
    const history: Fact[] = [];
    const rename = sign(alice, 'rename', { character: 'chr_a', name: 'Ann' });
    let { state } = step(base, history, rename);
    ({ state } = step(state, history, sign(dmDevice, 'rename', { character: 'chr_a', name: 'Anna' })));
    expect(step(state, history, sign(alice, 'undo', { command: commandKey(rename) })).fact).toMatchObject({
      status: 'rejected',
      reasons: [{ code: 'superseded' }],
    });
  });

  it('a command that applied nothing cannot be undone', () => {
    const history: Fact[] = [];
    const rejected = sign(alice, 'note', { id: 'n', text: 'x' });
    const { state } = step(base, history, rejected);
    expect(step(state, history, sign(alice, 'undo', { command: commandKey(rejected) })).fact).toMatchObject({
      status: 'rejected',
      reasons: [{ code: 'notApplied' }],
    });
  });
});

describe('what the table looks up', () => {
  it('a command, and the command a decision names', () => {
    const cmd = sign(alice, 'damage', { character: 'chr_a', amount: 1 }, { v: 2 });
    expect(relatedKeys(cmd)).toEqual([commandKey(cmd)]);
    const undo = sign(alice, 'undo', { command: 'x/1' });
    expect(relatedKeys(undo)).toEqual([commandKey(undo), 'x/1']);
  });
});
