import { describe, expect, it } from 'vitest';
import { launchArgs, monsterNames } from '../src/dm/launch.ts';

const line = (name: string, count: number, reveal: 'name' | 'hidden' = 'name') => ({ name, monster: null, count, ac: 13, maxHp: 7, reveal });

describe('launching an encounter', () => {
  it('numbers the monsters that share a name, across lines too', () => {
    expect(monsterNames([line('Goblin', 2), line('Ogre', 1), line('Goblin', 1, 'hidden')])).toEqual(['Goblin 1', 'Goblin 2', 'Ogre', 'Goblin 3']);
  });

  it('puts the characters and every copy in the fight, each with its own id and what players see', () => {
    const args = launchArgs({ id: 'enc_mill0001', name: 'Mill', monsters: [line('Goblin', 2, 'hidden')] }, ['chr_hero0001']);
    const combatants = args['combatants'] as Record<string, unknown>[];
    expect(args['encounter']).toBe('enc_mill0001');
    expect(combatants.map((c) => [c['kind'], c['name'], c['reveal'], c['maxHp']])).toEqual([['character', undefined, undefined, undefined], ['monster', 'Goblin 1', 'hidden', 7], ['monster', 'Goblin 2', 'hidden', 7]]);
    expect(new Set(combatants.map((c) => c['id'])).size).toBe(3);
  });
});
