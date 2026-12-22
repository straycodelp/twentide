// A table without storage or network, with the real engine over the SRD pack: commands run through the pipeline.
import { readFileSync } from 'node:fs';
import {
  applyFact,
  STATE_SCHEMA_VERSION,
  commandKey,
  createDice,
  createHandlers,
  createRulesCheck,
  deriveAuthority,
  emptyState,
  srdEngine,
  makeGenesis,
  matrixPermission,
  openTrust,
  processCommand,
  signCommand,
  signingKeyFromSeed,
  sheetOf,
  signObject,
  toBase64Url,
  view,
  type CampaignState,
  type Command,
  type Fact,
  type GrantBody,
  type PlayerView,
  type Presented,
  type SigningKeyPair,
  type Trust,
} from '../src/index.ts';
import { nonceOf } from './nonce.ts';

export const packs = srdEngine.loadPacks([
  JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json', import.meta.url), 'utf8')) as unknown,
]);
export const handlers = createHandlers(srdEngine, packs);
export const rules = createRulesCheck(srdEngine, packs);

export const CAMPAIGN = 'cmp_test';
export const key = (n: number): SigningKeyPair => signingKeyFromSeed(new Uint8Array(32).fill(n));
export const pub = (k: SigningKeyPair): string => toBase64Url(k.publicKey);
export const root = key(1);
export const dmKey = key(3);
export const alice = key(4);
export const bob = key(5);
export const ALICE = pub(key(14));
export const BOB = pub(key(15));

export const genesis = makeGenesis({ campaign: CAMPAIGN, root, created: '2026-12-16T20:00:00Z' });
export const trust: Trust = openTrust(genesis, CAMPAIGN);
export const presented: Presented = {
  grants: [
    signObject<GrantBody>(
      { kind: 'grant', id: 'g-dm', campaign: CAMPAIGN, holder: pub(dmKey), caps: ['act-as-dm'], issued: 'x' },
      deriveAuthority(root.secretKey, CAMPAIGN, 0),
    ),
  ],
  revocations: [],
};

/** A table without storage: every command runs through the pipeline and its fact is applied. */
export class Session {
  readonly handlers: typeof handlers;
  readonly rules: typeof rules;
  state: CampaignState = emptyState(CAMPAIGN);
  readonly facts: Fact[] = [];
  #counter = 0;

  constructor(with_: typeof handlers = handlers, rules_: typeof rules = rules) {
    this.handlers = with_;
    this.rules = rules_;
  }

  send(by: SigningKeyPair, type: string, args: Record<string, unknown>): Fact {
    const command = signCommand(
      { v: 1, id: { dev: pub(by), nonce: nonceOf(++this.#counter) }, campaign: CAMPAIGN, type, args, base: { epoch: 'E1', seq: 1 }, at: 'x' } as Command,
      by.secretKey,
    );
    const outcome = processCommand({
      state: this.state,
      command,
      trust,
      presented,
      handlers: this.handlers,
      permission: matrixPermission,
      rules: this.rules,
      dice: createDice(new Uint8Array(32).fill(8)),
      history: (k) => this.facts.filter((f) => (f.command && commandKey(f.command) === k) || f.resolves === k),
    });
    if (outcome.kind !== 'record') throw new Error(`not recorded: ${JSON.stringify(outcome)}`);
    const fact = { epoch: 'E1', seq: this.facts.length + 1, prev: 'p', sv: STATE_SCHEMA_VERSION, time: 1, kind: 'command', command, ...outcome.resolution, sig: 's' } as Fact;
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
    const sheet = sheetOf(srdEngine, packs, c);
    if (!sheet) throw new Error(`no sheet for ${id}`);
    return sheet;
  }
}

/** A campaign with two players, each with one admitted device. */
export function campaign(with_: typeof handlers = handlers, rules_: typeof rules = rules): Session {
  const s = new Session(with_, rules_);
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

export const HERO = 'chr_hero0001';
export const scores = { str: 8, dex: 14, con: 14, int: 16, wis: 12, cha: 16 };
export const create = (extra: Record<string, unknown> = {}) => ({
  id: HERO,
  name: 'Vex',
  species: 'srd52:species/human',
  background: 'srd52:background/sage',
  abilities: scores,
  class: 'srd52:class/warlock',
  ...extra,
});

/** A campaign with Vex, a level 1 warlock assigned to Alice. */
export function withHero(): Session {
  const s = campaign();
  s.dm('createCharacter', create());
  s.dm('assignCharacter', { character: HERO, person: ALICE });
  return s;
}

export const aliceView = (s: Session): PlayerView =>
  view(s.state, { person: ALICE, isDm: false, session: 'open' }, { at: null, time: 0, derived: {}, playerPacks: new Set(['srd52']) }) as PlayerView;
