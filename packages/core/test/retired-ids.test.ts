// Every id of the SRD retired at once: a campaign saved with the old ids has the same sheets, and every command
// does to it what it does to one saved with the live ids.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createHandlers, createRulesCheck, srdEngine, sheetOf, type CampaignState } from '../src/index.ts';
import { campaign, create, HERO, type Session } from './session.ts';

const MAGE = 'chr_mage0001';
const srd = JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.15.twentide.json', import.meta.url), 'utf8')) as { entries: Record<string, unknown> };
const SEPARATOR = /srd52:([a-z]+)\//g;
const renamed = (id: string): string => id.replace(SEPARATOR, 'old:$1/was-');
const aliases = Object.fromEntries(Object.keys(srd.entries).map((id) => [renamed(id), id]));
const old = {
  kind: 'pack', format: 1, id: 'old', version: '1.0.0', title: { en: 'Test' }, licence: 'private', visibility: 'players', languages: ['en'],
  requires: [{ id: 'srd52', version: '1.0.0' }], entries: {}, aliases,
};
const packs = srdEngine.loadPacks([srd, old]);
const start = (): Session => campaign(createHandlers(srdEngine, packs), createRulesCheck(srdEngine, packs));

/** A class's counters are named by the slug of the class. */
const CLASS_COUNTER = /\b(rage|sorcery|sorceryPoints|arcaneRecovery):(was-)?(barbarian|sorcerer|wizard)\b/g;
const retire = <T>(value: T): T => JSON.parse(renamed(JSON.stringify(value)).replace(CLASS_COUNTER, '$1:was-$3')) as T;
const restore = <T>(value: T): T => JSON.parse(JSON.stringify(value).replace(/old:([a-z]+)\/was-/g, 'srd52:$1/').replace(CLASS_COUNTER, '$1:$3')) as T;

const s = (kind: string, slug: string): string => `srd52:${kind}/${slug}`;
type Step = readonly [string, Record<string, unknown>];
const on = (character: string, type: string, args: Record<string, unknown> = {}): Step => [type, { character, ...args }];

const STONECUNNING = `uses:${s('trait', 'stonecunning')}`;
const METAMAGIC = `${s('feature', 'sorcerer-metamagic')}/option`;

const saved: readonly Step[] = [
  ['createCharacter', create({ species: s('species', 'dwarf'), class: s('class', 'sorcerer') })],
  on(HERO, 'gainLevel', { class: s('class', 'sorcerer') }),
  on(HERO, 'gainLevel', { class: s('class', 'sorcerer') }),
  on(HERO, 'gainLevel', { class: s('class', 'barbarian') }),
  on(HERO, 'chooseFeature', { key: METAMAGIC, value: [s('feature', 'metamagic-quickened-spell'), s('feature', 'metamagic-subtle-spell')] }),
  on(HERO, 'learnSpell', { class: s('class', 'sorcerer'), spell: s('spell', 'fire-bolt'), list: 'cantrips' }),
  on(HERO, 'prepareSpells', { class: s('class', 'sorcerer'), add: [s('spell', 'magic-missile'), s('spell', 'web')], remove: [] }),
  on(HERO, 'addItem', { id: 'itm_sword0001', item: s('item', 'longsword'), quantity: 1 }),
  on(HERO, 'addCondition', { condition: s('condition', 'poisoned') }),
  on(HERO, 'useResource', { resource: STONECUNNING, amount: 1 }),
  on(HERO, 'useResource', { resource: 'rage:barbarian', amount: 1 }),
  on(HERO, 'setOverride', { key: `resource.${STONECUNNING}`, value: 5 }),
  on(HERO, 'setOverride', { key: 'resource.rage:barbarian', value: 4 }),
  on(HERO, 'setOverride', { key: `skill.${s('skill', 'arcana')}`, value: 9 }),
  ['createCharacter', create({ id: MAGE, name: 'Ori', class: s('class', 'wizard') })],
  on(MAGE, 'learnSpell', { class: s('class', 'wizard'), spell: s('spell', 'sleep'), list: 'known' }),
  on(MAGE, 'prepareSpells', { class: s('class', 'wizard'), add: [s('spell', 'sleep')], remove: [] }),
];

const played: readonly Step[] = [
  on(HERO, 'useResource', { resource: STONECUNNING, amount: 1 }),
  on(HERO, 'useResource', { resource: 'rage:barbarian', amount: 2 }),
  on(HERO, 'restoreResource', { resource: 'rage:barbarian', amount: 1 }),
  on(HERO, 'correct', { field: 'resourceUsed', resource: STONECUNNING, from: 2, to: 3 }),
  on(HERO, 'shortRest'),
  on(HERO, 'chooseFeature', { key: METAMAGIC, value: [s('feature', 'metamagic-quickened-spell'), s('feature', 'metamagic-careful-spell')] }),
  on(HERO, 'prepareSpells', { class: s('class', 'sorcerer'), add: [s('spell', 'web'), s('spell', 'sleep')], remove: [s('spell', 'magic-missile')] }),
  on(HERO, 'learnSpell', { class: s('class', 'sorcerer'), spell: s('spell', 'fire-bolt'), list: 'cantrips' }),
  on(HERO, 'forgetSpell', { class: s('class', 'sorcerer'), spell: s('spell', 'fire-bolt'), list: 'cantrips' }),
  on(HERO, 'addCondition', { condition: s('condition', 'poisoned') }),
  on(HERO, 'removeCondition', { condition: s('condition', 'poisoned') }),
  on(HERO, 'gainLevel', { class: s('class', 'barbarian') }),
  on(HERO, 'gainLevel', { class: s('class', 'barbarian') }),
  on(HERO, 'chooseSubclass', { class: s('class', 'barbarian'), subclass: s('subclass', 'path-of-the-berserker') }),
  on(HERO, 'correct', { field: 'subclass', class: s('class', 'barbarian'), subclass: s('subclass', 'path-of-the-berserker') }),
  on(HERO, 'correct', { field: 'hpRoll', class: s('class', 'barbarian'), level: 1, value: 3 }),
  on(HERO, 'removeLevel', { class: s('class', 'sorcerer') }),
  on(HERO, 'setOverride', { key: 'resource.rage:barbarian', value: null }),
  on(HERO, 'longRest'),
  on(MAGE, 'forgetSpell', { class: s('class', 'wizard'), spell: s('spell', 'sleep'), list: 'known' }),
  on(MAGE, 'learnSpell', { class: s('class', 'wizard'), spell: s('spell', 'shield'), list: 'known' }),
];

const characters = (state: CampaignState) => restore(state.characters);
const sheets = (state: CampaignState) =>
  Object.values(state.characters).map((c) => {
    const sheet = sheetOf(srdEngine, packs, c);
    return sheet && { ...sheet, resources: sheet.resources.map(({ stored: _stored, ...r }) => r) };
  });
const statuses = (session: Session) => session.facts.map((f) => [(f.command as { type: string }).type, f.status, f.reasons, f.exceptions]);

function made(): Session {
  const session = start();
  for (const [type, args] of saved) session.dm(type, args);
  expect(session.facts.filter((f) => f.status !== 'accepted')).toEqual([]);
  return session;
}

/** The same campaign with every id in it retired since. */
function aged(from: Session): Session {
  const session = start();
  session.state = { ...from.state, characters: retire(from.state.characters) };
  return session;
}

describe('a campaign saved with ids retired since', () => {
  it('holds only retired ids, and derives the same sheets', () => {
    const live = made();
    const past = aged(live);
    expect(JSON.stringify(past.state.characters)).not.toMatch(/srd52:|rage:barbarian/);
    expect(characters(past.state)).toEqual(live.state.characters);
    expect(sheets(past.state)).toEqual(sheets(live.state));
  });

  for (const [name, named] of [['live', (a: Record<string, unknown>) => a], ['retired', (a: Record<string, unknown>) => retire(a)]] as const) {
    it(`plays the same with commands that name ${name} ids`, () => {
      const live = made();
      const past = aged(live);
      const before = live.facts.length;
      const skipped = past.facts.length;
      for (const [type, args] of played) {
        live.dm(type, args);
        past.dm(type, named(args));
        expect(statuses(past).slice(skipped), type).toEqual(statuses(live).slice(before));
        expect(characters(past.state), type).toEqual(characters(live.state));
        expect(sheets(past.state), type).toEqual(sheets(live.state));
      }
      expect(statuses(live).filter(([, status]) => status !== 'accepted')).toEqual([]);
    });
  }

  it('sees the uses of a retired counter', () => {
    const past = aged(made());
    const c = past.state.characters[HERO];
    expect(c && sheetOf(srdEngine, packs, c)?.resources.find((r) => r.id === STONECUNNING)).toMatchObject({ max: 5, stored: renamed(STONECUNNING) });
  });
});
