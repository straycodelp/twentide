import { describe, expect, it } from 'vitest';
import { launchArgs, monsterNames } from '../src/dm/launch.ts';
import { enteringOf } from '../src/dm/npcs.ts';

const line = (name: string, count: number, reveal: 'name' | 'hidden' = 'name') => ({ name, monster: null, count, ac: 13, maxHp: 7, reveal });

describe('launching an encounter', () => {
  it('numbers the monsters that share a name, across lines too', () => {
    expect(monsterNames([line('Goblin', 2), line('Ogre', 1), line('Goblin', 1, 'hidden')])).toEqual(['Goblin 1', 'Goblin 2', 'Ogre', 'Goblin 3']);
  });

  it('puts the characters and every copy in the fight, each with its own id and what players see', () => {
    const args = launchArgs({ id: 'enc_mill0001', name: 'Mill', monsters: [line('Goblin', 2, 'hidden')], characters: [] }, ['chr_hero0001'], {});
    const combatants = args['combatants'] as Record<string, unknown>[];
    expect(args['encounter']).toBe('enc_mill0001');
    expect(combatants.map((c) => [c['kind'], c['name'], c['reveal'], c['maxHp']])).toEqual([['character', undefined, undefined, undefined], ['monster', 'Goblin 1', 'hidden', 7], ['monster', 'Goblin 2', 'hidden', 7]]);
    expect(new Set(combatants.map((c) => c['id'])).size).toBe(3);
  });

  it('puts in its characters with what players see of them, and once those also picked', () => {
    const characters = { chr_mara0001: { name: 'Mara', npc: true, owner: null } } as unknown as Parameters<typeof launchArgs>[2];
    const encounter = { id: 'enc_mill0001', name: 'Mill', monsters: [], characters: [{ character: 'chr_mara0001', reveal: 'hidden' as const }] };
    const combatants = launchArgs(encounter, ['chr_hero0001', 'chr_mara0001'], characters)['combatants'] as Record<string, unknown>[];
    expect(combatants.map((c) => [c['character'], c['reveal']])).toEqual([['chr_hero0001', undefined], ['chr_mara0001', 'hidden']]);
  });

  it('leaves out, by name, who was archived or given to a player since', () => {
    const of = (name: string, more: object = {}) => ({ name, npc: true, owner: null, ...more });
    const characters = { a: of('Mara'), b: of('Tor', { archived: true }), c: of('Ina', { npc: false, owner: 'p' }) } as unknown as Parameters<typeof enteringOf>[0];
    const entering = enteringOf(characters, { characters: ['a', 'b', 'c'].map((character) => ({ character, reveal: 'name' as const })) });
    expect(entering).toEqual({ ready: [{ character: 'a', reveal: 'name', name: 'Mara' }], out: ['Tor', 'Ina'] });
  });
});
