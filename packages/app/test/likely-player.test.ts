import { describe, expect, it } from 'vitest';
import { likelyPlayer } from '../src/dm/likely-player.ts';

const members = { sam: { name: 'Sam', role: 'dm' }, alice: { name: 'Alice', role: 'player' }, bob: { name: 'Bob', role: 'player' } } as const;

describe('whose a device asking to join is', () => {
  it('the player of that name whose devices are all revoked', () => {
    expect(likelyPlayer({ members, devices: { d1: { person: 'alice', revoked: true } } }, ' alice ')).toBe('alice');
  });

  it('nobody when the player has a device already, for the DM, or for a name not known', () => {
    expect(likelyPlayer({ members, devices: { d1: { person: 'alice' } } }, 'Alice')).toBeNull();
    expect(likelyPlayer({ members, devices: {} }, 'Sam')).toBeNull();
    expect(likelyPlayer({ members, devices: {} }, 'Carol')).toBeNull();
  });

  it('nobody when two players share the name', () => {
    expect(likelyPlayer({ members: { ...members, other: { name: 'Bob', role: 'player' } }, devices: {} }, 'Bob')).toBeNull();
  });
});
