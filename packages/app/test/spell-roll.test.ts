import { describe, expect, it } from 'vitest';
import { isCostly, spellRoll } from '../src/shared/spell-roll.ts';

const caster = { slot: 3, level: 5, modifier: 4 };
const fire = { index: 'fire' };
const fireball = {
  dc: { dcType: { index: 'dex' }, dcSuccess: 'half' },
  damage: [{ damageType: fire, damageAtSlotLevel: { '3': '8d6', '4': '9d6' } }],
};

describe('what is rolled for a spell', () => {
  it('a save, with the damage of the slot paid', () => {
    expect(spellRoll(fireball, caster)).toEqual({ kind: 'save', ability: 'dex', half: true, dice: '8d6', type: 'fire' });
    expect(spellRoll(fireball, { ...caster, slot: 4 })?.dice).toBe('9d6');
    expect(spellRoll(fireball, { ...caster, slot: 6 })?.dice).toBe('9d6');
  });

  it('an attack, with a cantrip grown by the character’s level', () => {
    const bolt = { attackType: 'ranged', damage: [{ damageType: fire, damageAtCharacterLevel: { '1': '1d10', '5': '2d10', '11': '3d10' } }] };
    expect(spellRoll(bolt, { ...caster, slot: 0 })).toEqual({ kind: 'attack', ability: null, half: false, dice: '2d10', type: 'fire' });
    expect(spellRoll(bolt, { ...caster, slot: 0, level: 1 })?.dice).toBe('1d10');
  });

  it('several attacks, more of them with the level of the character or of the slot', () => {
    const blast = { attackType: 'ranged', attacksAtCharacterLevel: { '1': 1, '5': 2, '11': 3, '17': 4 }, damage: [{ damageType: { index: 'force' }, damageAtSlotLevel: { '0': '1d10' } }] };
    const beams = (level: number): number | undefined => spellRoll(blast, { ...caster, slot: 0, level })?.times;
    expect([4, 5, 11, 20].map(beams)).toEqual([undefined, 2, 3, 4]);
    expect(spellRoll(blast, { ...caster, slot: 0 })?.dice).toBe('1d10');
    const rays = { attackType: 'ranged', attacksAtSlotLevel: { '2': 3, '3': 4 }, damage: [{ damageType: fire, damageAtSlotLevel: { '2': '2d6' } }] };
    expect(spellRoll(rays, { ...caster, slot: 2 })?.times).toBe(3);
    expect(spellRoll(rays, caster)?.times).toBe(4);
  });

  it('a save that does no damage', () => {
    expect(spellRoll({ dc: { dcType: { index: 'con' }, dcSuccess: 'none' } }, caster)).toEqual({ kind: 'save', ability: 'con', half: false, dice: null, type: null });
  });

  it('healing, with the casting modifier in its place', () => {
    const cure = { healAtSlotLevel: { '1': '2d8 + MOD' } };
    expect(spellRoll(cure, { ...caster, slot: 1 })).toEqual({ kind: 'heal', ability: null, half: false, dice: '2d8 + 4', type: null });
    expect(spellRoll(cure, { ...caster, slot: 1, modifier: -1 })?.dice).toBe('2d8 − 1');
    expect(spellRoll(cure, { ...caster, slot: 1, modifier: 0 })?.dice).toBe('2d8');
  });

  it('nothing for a spell whose numbers the pack does not give', () => {
    expect(spellRoll({ level: 1 }, caster)).toBeNull();
    expect(spellRoll({ damage: 'all of it' }, caster)).toBeNull();
  });
});

describe('damage that strikes several times', () => {
  const missile = { damage: [{ damageType: { index: 'force' }, damageAtSlotLevel: { 1: '1d4+1' } }], hitsAtSlotLevel: { 1: 3, 2: 4 } };

  it('says how many times by the slot, with no roll to hit', () => {
    expect(spellRoll(missile, { slot: 1, level: 1, modifier: 3 })).toMatchObject({ kind: 'damage', dice: '1d4+1', times: 3 });
    expect(spellRoll(missile, { slot: 2, level: 3, modifier: 3 })?.times).toBe(4);
  });
});

describe('a costly component', () => {
  it('is one with a price in gold', () => {
    expect(isCostly('a diamond worth 300+ GP, which the spell consumes')).toBe(true);
    expect(isCostly('a tiny ball of bat guano and sulfur')).toBe(false);
    expect(isCostly(undefined)).toBe(false);
  });
});
