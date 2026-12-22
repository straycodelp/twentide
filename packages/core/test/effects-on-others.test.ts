// An entry in effect on who holds it counts once; on somebody else it gives its effects, not its uses or its choices.
// And what another pack's `extends` says of a spell or an item counts as if the entry said it.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createHandlers, createRulesCheck, srdEngine, sheetOf } from '../src/index.ts';
import { campaign, create, HERO, type Session } from './session.ts';

const ALLY = 'chr_ally0001';
const AURA = 'table:trait/aura';
const OATH = 'table:feat/oath';
const srd: unknown = JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.17.twentide.json', import.meta.url), 'utf8'));
const text = { en: { name: 'Test' } };
const bonus = { type: 'modifier', target: 'ac', value: 2 };
const base = { kind: 'pack', format: 1, version: '1.0.0', title: { en: 'Test' }, licence: 'private', visibility: 'players', languages: ['en'] };
const table = {
  ...base, id: 'table', engine: { name: 'srd-rules-engine', format: '1' }, requires: [{ id: 'srd52', version: '1.0.0' }, { id: 'plain', version: '1.0.0' }],
  entries: {
    'table:species/comet': { kind: 'species', text, data: { size: 'medium', speed: 30 }, rules: { effects: [{ type: 'trait', id: AURA }, { type: 'trait', id: OATH }] } },
    [AURA]: { kind: 'trait', text, data: {}, rules: { effects: [bonus, { type: 'uses', term: 2, recharge: 'long' }] } },
    [OATH]: {
      kind: 'feat', text, data: {},
      rules: { effects: [bonus, { type: 'choice', id: 'skill', choose: 1, grants: 'proficiency', from: ['skill:stealth'] }] },
    },
  },
  extends: {
    'plain:spell/comet-tail': { data: { level: 2, concentration: true, classes: ['srd52:class/wizard'] } },
    'plain:item/star': { data: { attunement: true } },
  },
};
const plain = {
  ...base, id: 'plain',
  entries: { 'plain:spell/comet-tail': { kind: 'spell', text, data: {} }, 'plain:item/star': { kind: 'item', text, data: {} } },
};
const packs = srdEngine.loadPacks([srd, table, plain]);

function pair(): Session {
  const s = campaign(createHandlers(srdEngine, packs), createRulesCheck(srdEngine, packs));
  s.dm('createCharacter', create({ species: 'table:species/comet' }));
  s.dm('createCharacter', create({ id: ALLY, name: 'Sef' }));
  return s;
}
const sheet = (s: Session, id: string) => {
  const c = s.state.characters[id];
  const derived = c && sheetOf(srdEngine, packs, c);
  if (!derived) throw new Error('no sheet');
  return derived;
};
const use = (s: Session, feature: string) =>
  s.dm('useFeature', {
    character: HERO, feature, option: null, pay: true, keep: false, combat: null,
    effect: { targets: { [HERO]: 'eff_hero0001', [ALLY]: 'eff_ally0001' }, duration: null, lasts: 'longRest' },
  });

describe('a trait or a feat in effect', () => {
  it('changes nothing more on who holds it, uses included', () => {
    const s = pair();
    const before = sheet(s, HERO);
    expect(use(s, AURA).status).toBe('accepted');
    expect(use(s, OATH).status).toBe('rejected');
    expect(sheet(s, HERO)).toEqual(before);
    expect(before.resources.find((r) => r.id === `uses:${AURA}`)?.max).toBe(2);
  });

  it('gives an ally its effects, without its uses or its choices', () => {
    const s = pair();
    const before = sheet(s, ALLY);
    use(s, AURA);
    expect(s.dm('addEffect', { targets: { [ALLY]: 'eff_ally0002' }, effect: { source: { kind: 'entry', entry: OATH }, cause: { character: HERO }, duration: null, lasts: 'longRest', concentration: false }, combat: null }).status).toBe('accepted');
    const after = sheet(s, ALLY);
    expect(after.armorClass).toBe(before.armorClass + 4);
    expect(after.resources).toEqual(before.resources);
    expect(after.choices).toEqual(before.choices);
  });

  it("gives an ally a feature's effects too", () => {
    const s = pair();
    expect(s.dm('addEffect', { targets: { [ALLY]: 'eff_ally0001' }, effect: { source: { kind: 'entry', entry: 'srd52:feature/paladin-aura-of-courage' }, cause: null, duration: null, lasts: 'removed', concentration: false }, combat: null }).status).toBe('accepted');
    expect(sheet(s, ALLY).conditionImmunities).toContain('srd52:condition/frightened');
  });
});

describe('a spell in effect beside a feature', () => {
  it('counts on who has it prepared too', () => {
    const s = campaign(createHandlers(srdEngine, packs), createRulesCheck(srdEngine, packs));
    const paladin = 'srd52:class/paladin';
    const spell = 'srd52:spell/shield-of-faith';
    s.dm('createCharacter', create({ class: paladin }));
    expect(s.dm('prepareSpells', { character: HERO, class: paladin, add: [spell], remove: [] }).status).toBe('accepted');
    const before = sheet(s, HERO).armorClass;
    const put = (entry: string, id: string) =>
      s.dm('addEffect', { targets: { [HERO]: id }, effect: { source: { kind: 'entry', entry }, cause: { character: HERO }, duration: null, lasts: 'removed', concentration: false }, combat: null });
    put(spell, 'eff_spell001');
    expect(sheet(s, HERO).armorClass).toBe(before + 2);
    put('srd52:feature/paladin-aura-of-courage', 'eff_aura0001');
    expect(sheet(s, HERO).armorClass).toBe(before + 2);
  });
});

describe('the uses of an SRD trait after it was used with an effect', () => {
  it('stay what they are', () => {
    const s = pair();
    const trait = 'srd52:trait/stonecunning';
    s.dm('setSpecies', { character: HERO, species: 'srd52:species/dwarf' });
    const before = sheet(s, HERO).resources.find((r) => r.entry === trait)?.max;
    use(s, trait);
    expect(before).toBe(2);
    expect(sheet(s, HERO).resources.find((r) => r.entry === trait)?.max).toBe(2);
  });
});

describe('attuned items past the limit', () => {
  it('are an exception when one is added, not when one is taken away', () => {
    const s = pair();
    const exceptions = (type: string, n: number) => s.dm(type, { character: HERO, instance: `itm_star000${n}` }).exceptions ?? [];
    for (let n = 1; n <= 5; n++) s.dm('addItem', { character: HERO, id: `itm_star000${n}`, item: 'plain:item/star', quantity: 1 });
    expect([1, 2, 3, 4, 5].map((n) => exceptions('attune', n).length)).toEqual([0, 0, 0, 1, 1]);
    expect(exceptions('unattune', 5)).toEqual([]);
    expect(exceptions('attune', 5)).toHaveLength(1);
  });
});

describe('what another pack says of an entry', () => {
  it("is the spell's level, concentration and classes, and the item's attunement", () => {
    expect(packs.spell('plain:spell/comet-tail')).toEqual({ level: 2, ritual: false, concentration: true, affects: false });
    expect(packs.spellClasses('plain:spell/comet-tail')).toEqual(['srd52:class/wizard']);
    expect(packs.attunement('plain:item/star')).toBe(true);
  });
});
