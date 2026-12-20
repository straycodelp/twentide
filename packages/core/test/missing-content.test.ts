// A character whose saved ids no loaded pack has (a pack gone or unreadable): the rest of the sheet still derives, the
// character is played and repaired, and the whole sheet comes back with the content.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createHandlers, createRulesCheck, srdEngine, sheetOf, type Character, type RulesPacks } from '../src/index.ts';
import { alice, ALICE, campaign, create, HERO, type Session } from './session.ts';

const GHOST = { species: 'lost:species/comet', background: 'lost:background/drifter', class: 'lost:class/warden', subclass: 'lost:subclass/gate' } as const;
const KNIFE = 'lost:trait/knife';

const srd: unknown = JSON.parse(readFileSync(new URL('../../../packs/srd/srd52-5.2.1-twentide.14.twentide.json', import.meta.url), 'utf8'));
const entry = (kind: string, effects: readonly unknown[], data: Record<string, unknown> = {}, parent?: string) => ({ kind, ...(parent && { parent }), text: { en: { name: 'Test' } }, data, rules: { effects } });
const lost = {
  kind: 'pack', format: 1, id: 'lost', version: '1.0.0', title: { en: 'Test' }, licence: 'private', visibility: 'players', languages: ['en'],
  engine: { name: 'srd-rules-engine', format: '1' }, requires: [{ id: 'srd52', version: '1.0.0' }],
  entries: {
    [GHOST.species]: entry('species', [{ type: 'trait', id: KNIFE }], { size: 'medium', speed: 40 }),
    [KNIFE]: entry('trait', [{ type: 'uses', term: 2, recharge: 'long' }]),
    [GHOST.background]: entry('background', [{ type: 'proficiency', category: 'skill', target: 'stealth' }]),
    [GHOST.class]: entry('class', [{ type: 'proficiency', category: 'save', target: 'str' }], {
      hitDie: 10,
      multiclassing: { prerequisites: [], proficiencies: [] },
      levels: Array.from({ length: 20 }, (_, i) => ({ level: i + 1, features: [], abilityScoreImprovements: 0 })),
    }),
    [GHOST.subclass]: entry('subclass', [], { levels: [{ level: 3, features: [] }], spells: [] }, GHOST.class),
  },
};

const full = srdEngine.loadPacks([srd, lost]);
const bare = srdEngine.loadPacks([srd]);

const at = (packs: RulesPacks): Session => campaign(createHandlers(srdEngine, packs), createRulesCheck(srdEngine, packs));

/** Alice's character made with the lost pack, at a table that no longer has it. */
function orphan(): Session {
  const made = at(full);
  made.dm('createCharacter', create({ species: GHOST.species, background: GHOST.background, class: GHOST.class }));
  made.dm('assignCharacter', { character: HERO, person: ALICE });
  for (let level = 2; level <= 3; level++) made.dm('gainLevel', { character: HERO, class: GHOST.class });
  made.dm('chooseSubclass', { character: HERO, class: GHOST.class, subclass: GHOST.subclass });
  made.dm('useResource', { character: HERO, resource: `uses:${KNIFE}`, amount: 1 });
  expect(made.facts.map((f) => f.status)).not.toContain('rejected');
  const s = at(bare);
  s.state = made.state;
  return s;
}

const hero = (s: Session): Character => s.state.characters[HERO] as Character;
const sheet = (s: Session, packs = bare) => {
  const derived = sheetOf(srdEngine, packs, hero(s));
  if (!derived) throw new Error('no sheet');
  return derived;
};
const unknown = (s: Session): unknown[] => sheet(s).warnings.flatMap((w) => (w.code === 'unknownEntry' ? [w.params['id']] : [])).toSorted();

describe('a character whose content is missing', () => {
  it('has a sheet without it, and says what is missing', () => {
    const s = orphan();
    expect(unknown(s)).toEqual([GHOST.background, GHOST.class, GHOST.species, GHOST.subclass].toSorted());
    expect(sheet(s)).toMatchObject({ level: 3, proficiencyBonus: 2, speed: null, traits: [] });
  });

  it('keeps the hit points its levels rolled, with no hit die invented', () => {
    const s = orphan();
    expect(sheet(s).hitPoints.max).toBe(sheet(s, full).hitPoints.max);
    expect(sheet(s, full).hitPoints.hitDice).toEqual({ d10: 3 });
    expect(sheet(s).hitPoints.hitDice).toEqual({});
  });

  it('keeps the hit points of a second class that is missing', () => {
    const made = at(full);
    made.dm('createCharacter', create({ class: 'srd52:class/fighter' }));
    made.dm('gainLevel', { character: HERO, class: GHOST.class });
    const s = at(bare);
    s.state = made.state;
    expect(sheet(s).hitPoints).toEqual({ max: sheet(s, full).hitPoints.max, hitDice: { d10: 1 } });
  });

  it('is played by the DM and by its player', () => {
    const s = orphan();
    const commands: [string, Record<string, unknown>][] = [
      ['applyDamage', { amount: 5 }],
      ['heal', { amount: 2 }],
      ['setTempHp', { amount: 3 }],
      ['addCondition', { condition: 'srd52:condition/poisoned' }],
      ['equip', { instance: 'itm_sword0001' }],
      ['correct', { field: 'tempHp', from: 3, to: 4 }],
      ['shortRest', {}],
      ['longRest', {}],
    ];
    s.dm('addItem', { character: HERO, id: 'itm_sword0001', item: 'srd52:item/longsword', quantity: 1 });
    s.dm('gainCoins', { character: HERO, coins: { gp: 5 } });
    for (const [type, args] of commands) s.dm(type, { character: HERO, ...args });
    s.send(alice, 'applyDamage', { character: HERO, amount: 1 });
    s.send(alice, 'spendCoins', { character: HERO, coins: { gp: 1 } });
    expect(s.facts.map((f) => [(f.command as { type: string }).type, f.status, f.reasons])).toEqual(
      s.facts.map((f) => [(f.command as { type: string }).type, 'accepted', undefined]),
    );
    expect(hero(s).hp.damage).toBe(1);
  });

  it('is repaired: another species and background, and the missing levels taken away', () => {
    const s = orphan();
    s.dm('setSpecies', { character: HERO, species: 'srd52:species/human' });
    s.dm('setBackground', { character: HERO, background: 'srd52:background/sage' });
    s.dm('correct', { character: HERO, field: 'subclass', class: GHOST.class, subclass: null });
    expect(unknown(s)).toEqual([GHOST.class]);
    s.dm('gainLevel', { character: HERO, class: 'srd52:class/fighter' });
    for (let i = 0; i < 3; i++) s.dm('removeLevel', { character: HERO, class: GHOST.class });
    expect(unknown(s)).toEqual([]);
    expect(hero(s).classes.map((c) => c.class)).toEqual(['srd52:class/fighter']);
  });

  it('still cannot be given content no pack has', () => {
    const s = orphan();
    const tries: [string, Record<string, unknown>][] = [
      ['setSpecies', { species: 'lost:species/other' }],
      ['setBackground', { background: 'lost:background/other' }],
      ['gainLevel', { class: GHOST.class }],
      ['correct', { field: 'subclass', class: GHOST.class, subclass: 'lost:subclass/other' }],
    ];
    for (const [type, args] of tries) expect(s.dm(type, { character: HERO, ...args }), type).toMatchObject({ status: 'rejected', reasons: [{ code: 'unknownContent' }] });
  });

  it('has its whole sheet back, uses spent included, with the content', () => {
    const s = orphan();
    s.dm('applyDamage', { character: HERO, amount: 4 });
    const back = at(full);
    back.state = s.state;
    expect(sheet(back, full)).toMatchObject({ speed: 40, traits: [KNIFE], warnings: [] });
    expect(hero(back).resources).toEqual({ [`uses:${KNIFE}`]: { used: 1 } });
    expect(back.dm('useResource', { character: HERO, resource: `uses:${KNIFE}`, amount: 1 }).status).toBe('accepted');
  });
});
