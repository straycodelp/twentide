// Format 2 packs in play: an accepted pack loads whatever another pack lost since, what no longer
// counts is listed, and what a campaign saved with format 1 packs stays where it was.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createHandlers, createRulesCheck, srdEngine, overrideKeys, sheetOf, type RulesPacks } from '../src/index.ts';
import { addingProblems, parseContentPack } from '../src/packs/index.ts';
import { campaign, create, HERO, type Session } from './session.ts';

interface Raw {
  readonly entries: Readonly<Record<string, { readonly data?: object }>>
}
const srd = JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json', import.meta.url), 'utf8')) as Raw;

const pack = (id: string, over: Record<string, unknown>) => ({
  kind: 'pack', format: 2, id, version: '1.0.0', title: { en: id }, licence: 'private', visibility: 'players', languages: ['en'],
  requires: [{ id: 'srd52', version: '1.0.0' }], entries: {}, ...over,
});
const entry = (kind: string, over: Record<string, unknown> = {}) => ({ kind, text: { en: { name: kind } }, data: {}, ...over });

const FIGHTER = 'srd52:class/fighter';
const TIDE = 'table:reserve/tide';
const diver = (traits: readonly string[]) => entry('species', { data: { size: 'medium', speed: 35 }, effects: traits.map((id) => ({ type: 'trait', id })) });

const tableOf = (packs: RulesPacks): Session => campaign(createHandlers(srdEngine, packs), createRulesCheck(srdEngine, packs));
const hero = (s: Session) => {
  const found = s.state.characters[HERO];
  if (!found) throw new Error('no character');
  return found;
};
const sheet = (s: Session, packs: RulesPacks) => {
  const derived = sheetOf(srdEngine, packs, hero(s));
  if (!derived) throw new Error('no sheet');
  return derived;
};
const counter = (s: Session, packs: RulesPacks, id: string) => sheet(s, packs).resources.find((r) => r.id === id);

describe('an accepted pack, when another one changed', () => {
  const table = pack('table', {
    entries: {
      'table:species/diver': diver(['srd52:trait/brave', 'table:trait/keen', 'table:trait/able']),
      'table:trait/keen': entry('trait', { effects: [{ type: 'conditionImmunity', condition: 'poisoned' }, { type: 'sense', sense: 'darkvision', range: 60 }] }),
      'table:trait/able': entry('trait', { effects: [{ type: 'when', requires: { flag: 'far' }, effects: [{ type: 'modifier', target: 'speed', value: 10 }] }] }),
    },
    extends: { 'srd52:spell/light': { data: { dc: { dcType: { index: 'dex' }, dcSuccess: 'none' } } } },
  });
  const flagged = { ...srd, entries: { ...srd.entries, 'srd52:trait/far': entry('trait', { effects: [{ type: 'flag', id: 'far' }] }) } };
  const { 'srd52:trait/brave': _brave, 'srd52:condition/poisoned': _poisoned, ...left } = srd.entries;
  const light = srd.entries['srd52:spell/light'];
  const given = { ...light?.data, dc: { dcType: { index: 'wis' }, dcSuccess: 'none' } };
  const changed = { ...srd, entries: { ...left, 'srd52:spell/light': { ...light, data: given } } };

  it('was accepted', () => {
    expect(addingProblems(parseContentPack(table), [parseContentPack(flagged)])).toEqual([]);
    expect(srdEngine.loadPacks([flagged, table]).skipped).toEqual([]);
  });

  it('still loads: the rest of the sheet is the same, and what was skipped is listed', () => {
    const before = srdEngine.loadPacks([flagged, table]);
    const after = srdEngine.loadPacks([changed, table]);
    const ours = after.skipped.filter((x) => x.pack === 'table');
    expect(ours).toHaveLength(4);
    expect(ours).toEqual(
      expect.arrayContaining([
        { pack: 'table', entry: 'srd52:spell/light', problem: 'given', what: 'data.dc' },
        { pack: 'table', entry: 'table:species/diver', problem: 'missing', what: 'srd52:trait/brave' },
        { pack: 'table', entry: 'table:trait/keen', problem: 'missing', what: 'condition poisoned' },
        { pack: 'table', entry: 'table:trait/able', problem: 'missing', what: 'flag far' },
      ]),
    );
    const of = (packs: RulesPacks) => {
      const s = tableOf(packs);
      expect(s.dm('createCharacter', create({ species: 'table:species/diver', class: FIGHTER }))).toMatchObject({ status: 'accepted' });
      const { traits, conditionImmunities: _immunities, warnings: _warnings, ...rest } = sheet(s, packs);
      return { ...rest, traits: traits.filter((id) => id !== 'srd52:trait/brave') };
    };
    expect(of(after)).toEqual(of(before));
    expect(of(after)).toMatchObject({ speed: 35, senses: { darkvision: 60 } });
  });

  it('follows an id retired since', () => {
    const retired = { ...srd, entries: { ...left, 'srd52:trait/bold': srd.entries['srd52:trait/brave'], 'srd52:condition/poisoned': srd.entries['srd52:condition/poisoned'] }, aliases: { 'srd52:trait/brave': 'srd52:trait/bold' } };
    const packs = srdEngine.loadPacks([retired, table]);
    const s = tableOf(packs);
    s.dm('createCharacter', create({ species: 'table:species/diver', class: FIGHTER }));
    expect(sheet(s, packs).traits).toContain('srd52:trait/bold');
    expect(packs.skipped.map((x) => x.what)).not.toContain('srd52:trait/brave');
  });
});

describe('a reserve', () => {
  const points = (id: string, term: number, over: Record<string, unknown> = {}) =>
    pack(id, {
      entries: {
        [`${id}:trait/well`]: entry('trait', { effects: [{ type: 'uses', term, reserve: `${id}:reserve/points` }, { type: 'spends', reserve: `${id}:reserve/points` }] }),
        [`${id}:reserve/points`]: entry('reserve', { data: { recharge: 'long' } }),
      },
      ...over,
    });
  const POINTS = 'reserve:alpha:reserve/points';
  const both = pack('zeta', { requires: ['srd52', 'alpha', 'beta'].map((id) => ({ id, version: '1.0.0' })), entries: { 'zeta:species/diver': diver(['alpha:trait/well', 'beta:trait/well']) } });
  const made = { species: 'zeta:species/diver', class: FIGHTER };

  it('is its own in each pack, though their names are the same', () => {
    const packs = srdEngine.loadPacks([srd, points('alpha', 2), points('beta', 3), both]);
    const s = tableOf(packs);
    s.dm('createCharacter', create(made));
    expect(sheet(s, packs).resources.filter((r) => r.kind === 'reserve').map((r) => [r.id, r.max])).toEqual([[POINTS, 2], ['reserve:beta:reserve/points', 3]]);
    expect(sheet(s, packs).spends['alpha:trait/well']).toMatchObject({ resource: POINTS });
  });

  it('keeps the points spent and the forced maximum of a campaign saved with format 1 packs', () => {
    const old = {
      ...pack('alpha', {}), format: 1, engine: { name: 'srd-rules-engine', format: '1' },
      entries: { 'alpha:trait/well': { kind: 'trait', text: {}, data: {}, rules: { effects: [{ type: 'uses', term: 2, recharge: 'long', reserve: 'points' }] } } },
    };
    const before = srdEngine.loadPacks([srd, old, points('beta', 3), both]);
    const s = tableOf(before);
    s.dm('createCharacter', create(made));
    expect(s.dm('useResource', { character: HERO, resource: 'reserve:points', amount: 1 })).toMatchObject({ status: 'accepted' });
    expect(s.dm('setOverride', { character: HERO, key: overrideKeys.resource('reserve:points'), value: 5 })).toMatchObject({ status: 'accepted' });

    const packs = srdEngine.loadPacks([srd, points('alpha', 2), points('beta', 3), both]);
    const next = tableOf(packs);
    next.state = s.state;
    expect(counter(next, packs, POINTS)).toMatchObject({ max: 5, stored: 'reserve:points' });
    // The other pack's reserve has the same slug, and takes neither.
    expect(counter(next, packs, 'reserve:beta:reserve/points')).toMatchObject({ max: 3 });
    expect(counter(next, packs, 'reserve:beta:reserve/points')?.stored).toBeUndefined();
    expect(next.dm('useResource', { character: HERO, resource: POINTS, amount: 1 })).toMatchObject({ status: 'accepted' });
    expect(hero(next).resources).toEqual({ 'reserve:points': { used: 2 } });
    // A device that still names it the old way moves the same counter, and the forced number has one key.
    expect(next.dm('correct', { character: HERO, field: 'resourceUsed', resource: 'reserve:points', from: 2, to: 1 })).toMatchObject({ status: 'accepted' });
    expect(hero(next).resources).toEqual({ 'reserve:points': { used: 1 } });
    next.dm('setOverride', { character: HERO, key: overrideKeys.resource(POINTS), value: 4 });
    expect(Object.keys(hero(next).overrides)).toEqual([overrideKeys.resource(POINTS)]);
    expect(counter(next, packs, POINTS)?.max).toBe(4);
    next.dm('longRest', { character: HERO });
    expect(hero(next).resources['reserve:points']?.used ?? 0).toBe(0);
  });

  it('renamed, keeps its points through the alias', () => {
    const packs = srdEngine.loadPacks([srd, points('alpha', 2), points('beta', 3), both]);
    const s = tableOf(packs);
    s.dm('createCharacter', create(made));
    s.dm('useResource', { character: HERO, resource: POINTS, amount: 2 });
    const base = points('alpha', 2);
    const renamed = { ...base, entries: { 'alpha:trait/well': base.entries['alpha:trait/well' as never], 'alpha:reserve/tide': entry('reserve', { data: { recharge: 'long' } }) }, aliases: { 'alpha:reserve/points': 'alpha:reserve/tide' } };
    const later = srdEngine.loadPacks([srd, renamed, points('beta', 3), both]);
    const next = tableOf(later);
    next.state = s.state;
    expect(counter(next, later, 'reserve:alpha:reserve/tide')).toMatchObject({ max: 2, stored: POINTS });
    expect(next.dm('useResource', { character: HERO, resource: POINTS, amount: 1 })).toMatchObject({ status: 'rejected' });
  });
});

describe('the use of a format 2 entry', () => {
  const withTide = pack('table', {
    entries: {
      'table:species/diver': diver(['table:trait/forms']),
      'table:trait/forms': entry('trait', { effects: [{ type: 'uses', term: 3, pool: true, reserve: TIDE }], use: { modes: {} } }),
      'table:option/scale': entry('option', { parent: 'table:trait/forms' }),
      [TIDE]: entry('reserve', { data: { recharge: 'short', fills: 'play', livesWith: 'table:trait/forms' } }),
    },
  });
  /** The points of `stored` while a mode is on, after `add` more, and once it ends. */
  const heldAfterTheMode = (s: Session, stored: string, add = 2): (number | undefined)[] => {
    const effect = { targets: { [HERO]: 'eff_tide0001' }, duration: null, lasts: 'longRest' };
    expect(s.dm('useFeature', { character: HERO, feature: 'table:trait/forms', option: 'table:option/scale', effect, pay: true, keep: false, combat: null })).toMatchObject({ status: 'accepted' });
    if (add > 0) s.dm('restoreResource', { character: HERO, resource: stored, amount: add });
    const during = hero(s).resources[stored]?.held;
    expect(s.dm('endEffect', { character: HERO, effect: 'eff_tide0001' })).toMatchObject({ status: 'accepted' });
    return [during, hero(s).resources[stored]?.held];
  };

  it('its modes, its counters and the spells they cast are played as those of format 1', () => {
    const uses = { type: 'uses', term: 2, recharge: 'long' };
    const table = pack('table', {
      entries: {
        'table:species/diver': diver(['table:trait/forms', 'table:trait/breath', 'table:trait/song', 'table:trait/lucky']),
        'table:trait/forms': entry('trait', { use: { modes: { max: 2, pays: 'start' } } }),
        'table:option/scale': entry('option', { parent: 'table:trait/forms', effects: [{ type: 'modifier', target: 'ac', value: 1 }] }),
        'table:trait/breath': entry('trait', { effects: [{ ...uses, fills: 'play', livesWith: 'table:trait/forms' }] }),
        'table:trait/song': entry('trait', { effects: [{ ...uses, casts: ['srd52:spell/bless'] }] }),
        'table:trait/lucky': entry('trait', { use: { inspiration: 'longRest' } }),
      },
    });
    expect(addingProblems(parseContentPack(table), [parseContentPack(srd)])).toEqual([]);
    const packs = srdEngine.loadPacks([srd, table]);
    expect(packs.modes('table:trait/forms')).toEqual({ max: 2, duration: null, lasts: 'longRest', pays: 'start', freeChangeWith: null, options: ['table:option/scale'] });
    expect(packs.livesWith('uses:table:trait/breath')).toBe('table:trait/forms');
    expect(packs.heroicInspiration('table:trait/lucky')).toBe('longRest');
    expect(packs.withSpell('srd52:feature/metamagic-subtle-spell')).toBe(true);
    const s = tableOf(packs);
    s.dm('createCharacter', create({ species: 'table:species/diver', class: FIGHTER }));
    expect(counter(s, packs, 'uses:table:trait/breath')).toMatchObject({ fills: 'play' });
    expect(counter(s, packs, 'uses:table:trait/song')).toMatchObject({ casts: ['srd52:spell/bless'] });
  });

  it('a reserve filled in play is emptied when the last mode it lives with ends', () => {
    expect(addingProblems(parseContentPack(withTide), [parseContentPack(srd)])).toEqual([]);
    const packs = srdEngine.loadPacks([srd, withTide]);
    expect(packs.skipped).toEqual([]);
    expect(packs.livesWith(`reserve:${TIDE}`)).toBe('table:trait/forms');
    const s = tableOf(packs);
    s.dm('createCharacter', create({ species: 'table:species/diver', class: FIGHTER }));
    expect(heldAfterTheMode(s, `reserve:${TIDE}`)).toEqual([2, 0]);
  });

  it('and so is one a campaign saved with a format 1 pack, under its older name', () => {
    const trait = { kind: 'trait', text: {}, data: { fills: 'play', livesWith: 'table:trait/forms', modes: {} }, rules: { effects: [{ type: 'uses', term: 3, pool: true, recharge: 'short', reserve: 'tide' }] } };
    const species = { kind: 'species', text: {}, data: { size: 'medium', speed: 30 }, rules: { effects: [{ type: 'trait', id: 'table:trait/forms' }] } };
    const old = {
      ...pack('table', {}), format: 1, engine: { name: 'srd-rules-engine', format: '1' },
      entries: { 'table:species/diver': species, 'table:trait/forms': trait, 'table:option/scale': { kind: 'option', parent: 'table:trait/forms', text: {}, data: {} } },
    };
    const saved = tableOf(srdEngine.loadPacks([srd, old]));
    saved.dm('createCharacter', create({ species: 'table:species/diver', class: FIGHTER }));
    saved.dm('restoreResource', { character: HERO, resource: 'reserve:tide', amount: 2 });
    expect(hero(saved).resources['reserve:tide']?.held).toBe(2);
    const packs = srdEngine.loadPacks([srd, withTide]);
    const next = tableOf(packs);
    next.state = saved.state;
    expect(counter(next, packs, `reserve:${TIDE}`)).toMatchObject({ max: 3, fills: 'play', stored: 'reserve:tide' });
    expect(heldAfterTheMode(next, 'reserve:tide', 0)).toEqual([2, 0]);
  });
});
