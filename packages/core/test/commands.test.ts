// Commands through the whole pipeline, with the real engine over the SRD pack.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  applyFact,
  commandKey,
  createDice,
  createHandlers,
  createRulesCheck,
  deriveAuthority,
  emptyState,
  srdEngine,
  keyId,
  makeGenesis,
  matrixPermission,
  openTrust,
  predict,
  view,
  type PlayerView,
  processCommand,
  signCommand,
  signingKeyFromSeed,
  signObject,
  toBase64Url,
  type CampaignState,
  type Command,
  type Fact,
  type GrantBody,
  type Presented,
  type SigningKeyPair,
  type Trust,
} from '../src/index.ts';

const packs = srdEngine.loadPacks([
  JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1.twentide.json', import.meta.url), 'utf8')) as unknown,
]);
const handlers = createHandlers(packs);
const rules = createRulesCheck(srdEngine, packs);

const CAMPAIGN = 'cmp_test';
const key = (n: number): SigningKeyPair => signingKeyFromSeed(new Uint8Array(32).fill(n));
const pub = (k: SigningKeyPair): string => toBase64Url(k.publicKey);
const root = key(1);
const dmKey = key(3);
const alice = key(4);
const bob = key(5);
const ALICE = pub(key(14));
const BOB = pub(key(15));

const genesis = makeGenesis({ campaign: CAMPAIGN, root, created: '2026-12-16T20:00:00Z' });
const trust: Trust = openTrust(genesis, CAMPAIGN);
const presented: Presented = {
  grants: [
    signObject<GrantBody>(
      { kind: 'grant', id: 'g-dm', campaign: CAMPAIGN, holder: pub(dmKey), caps: ['act-as-dm'], issued: 'x' },
      deriveAuthority(root.secretKey, CAMPAIGN, 0),
    ),
  ],
  revocations: [],
};

/** A table without storage: every command runs through the pipeline and its fact is applied. */
class Session {
  readonly handlers: typeof handlers;
  state: CampaignState = emptyState(CAMPAIGN);
  readonly facts: Fact[] = [];
  #counter = 0;

  constructor(with_: typeof handlers = handlers) {
    this.handlers = with_;
  }

  send(by: SigningKeyPair, type: string, args: Record<string, unknown>): Fact {
    const command = signCommand(
      { v: 1, id: { dev: pub(by), n: ++this.#counter }, campaign: CAMPAIGN, type, args, base: { epoch: 'E1', seq: 1 }, at: 'x' } as Command,
      by.secretKey,
    );
    const outcome = processCommand({
      state: this.state,
      command,
      trust,
      presented,
      handlers: this.handlers,
      permission: matrixPermission,
      rules,
      dice: createDice(new Uint8Array(32).fill(8)),
      history: (k) => this.facts.filter((f) => (f.command && commandKey(f.command) === k) || f.resolves === k),
    });
    if (outcome.kind !== 'record') throw new Error(`not recorded: ${JSON.stringify(outcome)}`);
    const fact = { epoch: 'E1', seq: this.facts.length + 1, prev: 'p', sv: 1, time: 1, kind: 'command', command, ...outcome.resolution, sig: 's' } as Fact;
    this.state = applyFact(this.state, fact);
    this.facts.push(fact);
    return fact;
  }

  dm(type: string, args: Record<string, unknown>): Fact {
    return this.send(dmKey, type, args);
  }

  sheet(id: string) {
    const c = this.state.characters[id];
    if (!c) throw new Error(`no character ${id}`);
    return srdEngine.derive(c, packs);
  }
}

/** A campaign with two players, each with one admitted device. */
function campaign(with_: typeof handlers = handlers): Session {
  const s = new Session(with_);
  const steps: [string, Record<string, unknown>][] = [
    ['createCampaign', { name: 'The Keep', dmName: 'Sam', packs: { srd52: 'hash' }, engine: srdEngine.version, roomSecret: 'secret' }],
    ['addMember', { person: ALICE, name: 'Alice' }],
    ['addMember', { person: BOB, name: 'Bob' }],
    ['admitDevice', { device: pub(alice), person: ALICE }],
    ['admitDevice', { device: pub(bob), person: BOB }],
  ];
  for (const [type, args] of steps) {
    const fact = s.dm(type, args);
    if (fact.status !== 'accepted') throw new Error(`${type}: ${JSON.stringify(fact.reasons)}`);
  }
  return s;
}

const HERO = 'chr_hero0001';
const scores = { str: 8, dex: 14, con: 14, int: 16, wis: 12, cha: 16 };
const create = (extra: Record<string, unknown> = {}) => ({
  id: HERO,
  name: 'Vex',
  species: 'srd52:species/human',
  background: 'srd52:background/sage',
  abilities: scores,
  class: 'srd52:class/warlock',
  ...extra,
});

/** A campaign with Vex, a level 1 warlock assigned to Alice. */
function withHero(): Session {
  const s = campaign();
  s.dm('createCharacter', create());
  s.dm('assignCharacter', { character: HERO, person: ALICE });
  return s;
}

describe('building the characters of the exit criteria', () => {
  it('the DM builds a warlock and gives them levels in a second class: pact slots and shared slots', () => {
    const s = withHero();
    s.dm('gainLevel', { character: HERO, class: 'srd52:class/warlock' });
    s.dm('gainLevel', { character: HERO, class: 'srd52:class/sorcerer', hp: 'roll' });
    s.dm('gainLevel', { character: HERO, class: 'srd52:class/sorcerer' });
    const hero = s.state.characters[HERO];
    expect(hero?.classes.map((c) => [c.class, c.levels])).toEqual([
      ['srd52:class/warlock', 2],
      ['srd52:class/sorcerer', 2],
    ]);
    const sheet = s.sheet(HERO);
    expect(sheet.level).toBe(4);
    expect(sheet.spellcasting.map((c) => c.class).toSorted()).toEqual(['srd52:class/sorcerer', 'srd52:class/warlock']);
    expect(s.facts.every((f) => f.status === 'accepted' && !f.exceptions)).toBe(true);
  });

  it('the first level takes the whole hit die, then the average, a roll, or the number typed', () => {
    const s = withHero();
    s.dm('gainLevel', { character: HERO, class: 'srd52:class/warlock' });
    const rolled = s.dm('gainLevel', { character: HERO, class: 'srd52:class/warlock', hp: 'roll' });
    s.dm('gainLevel', { character: HERO, class: 'srd52:class/warlock', hp: 7 });
    const hp = s.state.characters[HERO]?.classes[0]?.hpRolls;
    expect(hp).toEqual([8, 5, rolled.rolls?.[0]?.results[0], 7]);
    expect(s.dm('gainLevel', { character: HERO, class: 'srd52:class/warlock', hp: 9 }).reasons).toEqual([{ code: 'invalidHp' }]);
  });

  it('removes a level, and the class with its last level, but never the only one', () => {
    const s = withHero();
    s.dm('gainLevel', { character: HERO, class: 'srd52:class/sorcerer' });
    s.dm('removeLevel', { character: HERO, class: 'srd52:class/sorcerer' });
    expect(s.state.characters[HERO]?.classes.map((c) => c.class)).toEqual(['srd52:class/warlock']);
    expect(s.dm('removeLevel', { character: HERO, class: 'srd52:class/warlock' }).reasons).toEqual([{ code: 'lastLevel' }]);
  });

  it('records picks, abilities, origin and text', () => {
    const s = withHero();
    s.dm('chooseFeature', { character: HERO, key: 'feats', value: [] });
    s.dm('setAbilities', { character: HERO, abilities: { ...scores, cha: 18 } });
    s.dm('setSpecies', { character: HERO, species: 'srd52:species/elf' });
    s.dm('setText', { character: HERO, field: 'backstory', value: 'Born in a lighthouse.' });
    expect(s.state.characters[HERO]).toMatchObject({
      species: 'srd52:species/elf',
      abilities: { cha: 18 },
      choices: { feats: [] },
      text: { backstory: 'Born in a lighthouse.' },
    });
  });

  it('refuses content that is not in the packs, or of another kind', () => {
    const s = campaign();
    for (const extra of [{ class: 'srd52:class/missing' }, { species: 'srd52:class/wizard' }]) {
      expect(s.dm('createCharacter', create(extra)).reasons).toEqual([{ code: 'unknownContent' }]);
    }
    expect(s.state.characters).toEqual({});
  });
});

describe('content the players may not see', () => {
  it("a player's command names a DM-only entry as if it did not exist; the DM's works", () => {
    const s = campaign(createHandlers(packs, new Set()));
    expect(s.send(alice, 'createCharacter', create())).toMatchObject({ status: 'rejected', reasons: [{ code: 'unknownContent' }] });
    expect(s.dm('createCharacter', create())).toMatchObject({ status: 'accepted' });
    s.dm('assignCharacter', { character: HERO, person: ALICE });
    for (const [type, args] of [
      ['setSpecies', { character: HERO, species: 'srd52:species/elf' }],
      ['gainLevel', { character: HERO, class: 'srd52:class/wizard' }],
    ] as const) {
      expect(s.send(alice, type, args)).toMatchObject({ status: 'rejected', reasons: [{ code: 'unknownContent' }] });
    }
  });

  it('a player pack is open to players', () => {
    const s = campaign(createHandlers(packs, new Set(['srd52'])));
    expect(s.send(alice, 'createCharacter', create())).toMatchObject({ status: 'pending', reasons: [{ code: 'permission' }] });
  });
});

describe('out of the rules: it goes pending with its rule id', () => {
  const weak = { str: 8, dex: 10, con: 14, int: 12, wis: 12, cha: 16 };

  it("a player's multiclass without the prerequisite waits; the DM's applies with the exception", () => {
    const s = withHero();
    s.dm('setAbilities', { character: HERO, abilities: weak });
    s.dm('setPermissions', { category: 'advance', scope: 'mine', value: 'yes' });
    const fact = s.send(alice, 'gainLevel', { character: HERO, class: 'srd52:class/fighter' });
    expect(fact).toMatchObject({ status: 'pending', reasons: [{ code: 'rules' }], exceptions: ['multiclassPrerequisite'], effects: [] });

    const approved = s.dm('approve', { command: commandKey(fact.command as Command) });
    expect(approved).toMatchObject({ status: 'accepted', exceptions: ['multiclassPrerequisite'] });
    expect(s.sheet(HERO).level).toBe(2);
    expect(s.dm('gainLevel', { character: HERO, class: 'srd52:class/monk' })).toMatchObject({
      status: 'accepted',
      exceptions: ['multiclassPrerequisite'],
    });
  });

  it('a house rule allows that kind of exception from then on', () => {
    const s = withHero();
    s.dm('setAbilities', { character: HERO, abilities: weak });
    s.dm('setPermissions', { category: 'advance', scope: 'mine', value: 'yes' });
    s.dm('setHouseRule', { rule: 'multiclassPrerequisite', allow: true });
    expect(s.send(alice, 'gainLevel', { character: HERO, class: 'srd52:class/fighter' })).toMatchObject({ status: 'accepted' });
  });

  it('only the warnings the command adds count', () => {
    const s = withHero();
    s.dm('setAbilities', { character: HERO, abilities: weak });
    s.dm('gainLevel', { character: HERO, class: 'srd52:class/fighter' });
    const after = s.send(alice, 'setText', { character: HERO, field: 'notes', value: 'x' });
    expect(after).toMatchObject({ status: 'accepted' });
    expect(after.exceptions).toBeUndefined();
  });

  it('a pick the engine does not offer is invalidChoice; an offered one is recorded as is', () => {
    const s = withHero();
    s.dm('setSpecies', { character: HERO, species: 'srd52:species/dragonborn' });
    const choice = { character: HERO, key: 'srd52:species/dragonborn/draconic-ancestry' };
    expect(s.send(alice, 'chooseFeature', { ...choice, value: ['srd52:trait/draconic-ancestor-red'] })).toMatchObject({ status: 'accepted' });
    expect(s.send(alice, 'chooseFeature', { ...choice, value: ['srd52:trait/darkvision-60'] })).toMatchObject({
      status: 'pending',
      exceptions: ['invalidChoice'],
    });
  });

  it('a score past 20 is abilityTooHigh', () => {
    const s = withHero();
    const fact = s.send(alice, 'setAbilities', { character: HERO, abilities: { ...scores, cha: 22 } });
    expect(fact).toMatchObject({ status: 'pending', exceptions: ['abilityTooHigh'] });
  });
});

describe('who may do what', () => {
  it("a player's new character waits for the DM and is theirs once approved", () => {
    const s = campaign();
    const fact = s.send(alice, 'createCharacter', create());
    expect(fact).toMatchObject({ status: 'pending', reasons: [{ code: 'permission' }] });
    s.dm('approve', { command: commandKey(fact.command as Command) });
    expect(s.state.characters[HERO]?.owner).toBe(ALICE);
  });

  it('a level on their own character waits, on another is refused; a campaign command is refused', () => {
    const s = withHero();
    expect(s.send(alice, 'gainLevel', { character: HERO, class: 'srd52:class/warlock' })).toMatchObject({ status: 'pending' });
    expect(s.send(bob, 'gainLevel', { character: HERO, class: 'srd52:class/warlock' })).toMatchObject({
      status: 'rejected',
      reasons: [{ code: 'permission' }],
    });
    expect(s.send(alice, 'renameCampaign', { name: 'Mine' })).toMatchObject({ status: 'rejected', reasons: [{ code: 'permission' }] });
  });

  it('undo takes back a level', () => {
    const s = withHero();
    const level = s.dm('gainLevel', { character: HERO, class: 'srd52:class/warlock' });
    s.dm('undo', { command: commandKey(level.command as Command) });
    expect(s.state.characters[HERO]?.classes[0]?.levels).toBe(1);
  });
});

describe('campaign commands', () => {
  it('create the campaign once, with the DM as member', () => {
    const s = campaign();
    expect(s.state.campaign).toMatchObject({ name: 'The Keep', packs: { srd52: 'hash' }, roomSecret: 'secret' });
    expect(s.state.members[genesis.body.dm]).toEqual({ name: 'Sam', role: 'dm' });
    expect(s.dm('createCampaign', { name: 'x', dmName: 'y', packs: {}, engine: 'e', roomSecret: 'r' }).reasons).toEqual([{ code: 'campaignExists' }]);
  });

  it('settings, permissions and house rules', () => {
    const s = campaign();
    s.dm('renameCampaign', { name: 'Keep II' });
    s.dm('setSetting', { key: 'visibility.during', value: 'none' });
    s.dm('setSetting', { key: 'conflictWinner', value: 'ask' });
    s.dm('setPermissions', { player: ALICE, category: 'text', scope: 'mine', value: 'approval' });
    expect(s.state.campaign.name).toBe('Keep II');
    expect(s.state.campaign.settings).toMatchObject({ visibility: { during: 'none' }, conflictWinner: 'ask' });
    expect(s.state.permissions.players[ALICE]).toEqual({ text: { mine: 'approval' } });
    s.dm('setPermissions', { player: ALICE, category: 'text', scope: 'mine', value: null });
    expect(s.state.permissions.players[ALICE]).toBeUndefined();
    s.dm('setHouseRule', { rule: 'abilityTooHigh', allow: true });
    s.dm('setHouseRule', { rule: 'abilityTooHigh', allow: false });
    expect(s.state.campaign.houseRules).toEqual({});
  });

  it('a revoked device is dropped; a member who leaves keeps their characters without an owner', () => {
    const s = withHero();
    s.dm('revokeDevice', { device: pub(alice) });
    expect(s.state.devices[keyId(pub(alice)) as string]).toEqual({ person: ALICE, revoked: true });
    expect(s.dm('admitDevice', { device: pub(alice), person: ALICE }).reasons).toEqual([{ code: 'revoked' }]);
    s.dm('removeMember', { person: ALICE });
    expect(s.state.members[ALICE]).toBeUndefined();
    s.dm('removeMember', { person: BOB });
    // Removing a member revokes their devices too.
    expect(s.state.devices[keyId(pub(bob)) as string]).toEqual({ person: BOB, revoked: true });
    expect(s.state.characters[HERO]?.owner).toBeNull();
  });

  it.each<[string, Record<string, unknown>]>([
    ['createCharacter', create({ id: '__proto__' })],
    ['chooseFeature', { character: HERO, key: '__proto__', value: [] }],
    ['setText', { character: HERO, field: 'owner', value: 'x' }],
    ['setSetting', { key: 'visibility.during', value: 'everything' }],
    ['admitDevice', { device: 'x', person: ALICE }],
    ['closeTable', { extra: 1 }],
  ])('%s with bad arguments is rejected', (type, args) => {
    expect(campaign().dm(type, args)).toMatchObject({ status: 'rejected', reasons: [{ code: 'invalidArgs' }] });
  });
});

const aliceView = (s: Session): PlayerView =>
  view(s.state, { person: ALICE, isDm: false, session: 'open' }, { at: null, time: 0, derived: {}, playerPacks: new Set(['srd52']) }) as PlayerView;

describe('prediction on the client matches the table', () => {
  it.each<[string, string, Record<string, unknown>, 'applied' | 'waiting' | 'sent']>([
    ['a note on their character', 'setText', { character: HERO, field: 'notes', value: 'Owes the innkeeper.' }, 'applied'],
    ['a pick the engine offers', 'chooseFeature', { character: HERO, key: 'feats', value: [] }, 'applied'],
    ['scores past 20', 'setAbilities', { character: HERO, abilities: { ...scores, cha: 22 } }, 'waiting'],
    ['a level (approval by default)', 'gainLevel', { character: HERO, class: 'srd52:class/warlock' }, 'waiting'],
    ['a rolled level, once levels are theirs', 'gainLevel', { character: HERO, class: 'srd52:class/warlock', hp: 'roll' }, 'sent'],
    ['a note on a character that is not theirs', 'setText', { character: 'chr_other001', field: 'notes', value: 'x' }, 'sent'],
    ['a campaign command', 'renameCampaign', { name: 'Mine' }, 'sent'],
  ])('%s', (_name, type, args, expected) => {
    const s = withHero();
    if (type === 'gainLevel' && args['hp'] === 'roll') s.dm('setPermissions', { category: 'advance', scope: 'mine', value: 'yes' });
    const predicted = predict(aliceView(s), { type, v: 1, args }, handlers, rules);
    expect(predicted.kind).toBe(expected);
    const fact = s.send(alice, type, args);
    if (predicted.kind === 'applied') expect(fact).toMatchObject({ status: 'accepted', effects: predicted.effects });
    if (predicted.kind === 'waiting') expect(fact.status).toBe('pending');
  });
});
