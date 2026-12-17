// The permission matrix: the default table cell by cell, the campaign's setting, the
// override per player, and the DM above the matrix.
import { describe, expect, it } from 'vitest';
import {
  cellFor,
  DEFAULT_PERMISSIONS,
  emptyState,
  matrixPermission,
  scopesOf,
  type CampaignState,
  type Category,
  type PermissionValue,
  type Scope,
} from '../src/index.ts';

const base = emptyState('cmp_1');

// The defaults, written out again: "—" is no.
const DOC: Record<Category, [PermissionValue, PermissionValue, PermissionValue]> = {
  play: ['yes', 'approval', 'no'],
  inventory: ['yes', 'approval', 'no'],
  acquire: ['approval', 'approval', 'no'],
  override: ['approval', 'no', 'no'],
  spells: ['yes', 'no', 'no'],
  build: ['yes', 'no', 'approval'],
  advance: ['approval', 'no', 'no'],
  text: ['yes', 'no', 'no'],
  combat: ['yes', 'no', 'no'],
  world: ['no', 'no', 'no'],
  homebrew: ['no', 'no', 'approval'],
};
const SCOPES: readonly Scope[] = ['mine', 'others', 'table'];

describe('the default matrix', () => {
  const cells = Object.entries(DOC).flatMap(([category, row]) =>
    SCOPES.map((scope, i) => [category as Category, scope, row[i] as PermissionValue] as const),
  );

  it.each(cells)('%s on %s is %s', (category, scope, expected) => {
    expect(matrixPermission(base, 'p1', category, scope)).toBe(expected);
  });

  it('covers every category and no other', () => {
    expect(Object.keys(DEFAULT_PERMISSIONS).toSorted()).toEqual(Object.keys(DOC).toSorted());
  });
});

describe('the campaign setting and the override per player', () => {
  const state: CampaignState = {
    ...base,
    permissions: {
      table: { advance: { mine: 'yes' }, play: { mine: 'approval' } },
      players: { p2: { advance: { mine: 'no' } } },
    },
  };

  it('a cell the DM changed replaces the default for every player', () => {
    expect(matrixPermission(state, 'p1', 'advance', 'mine')).toBe('yes');
    expect(matrixPermission(state, 'p1', 'play', 'mine')).toBe('approval');
  });

  it("a player's override wins over the campaign's cell, and only for that player", () => {
    expect(matrixPermission(state, 'p2', 'advance', 'mine')).toBe('no');
    expect(matrixPermission(state, 'p2', 'play', 'mine')).toBe('approval');
    expect(matrixPermission(state, 'p1', 'advance', 'mine')).toBe('yes');
  });

  it('a cell nobody set keeps its default', () => {
    expect(matrixPermission(state, 'p2', 'inventory', 'others')).toBe('approval');
    expect(cellFor(undefined, {}, 'homebrew', 'table')).toBe('approval');
  });

  it('a person named like an object property gets no override from the prototype', () => {
    expect(matrixPermission(state, 'constructor', 'play', 'others')).toBe('approval');
    expect(matrixPermission(state, '__proto__', 'play', 'others')).toBe('approval');
  });
});

describe('scopes, from the entities the effects touch', () => {
  const state: CampaignState = {
    ...base,
    characters: {
      chr_a: { owner: 'p1' } as CampaignState['characters'][string],
      chr_b: { owner: 'p2' } as CampaignState['characters'][string],
      chr_c: { owner: null } as unknown as CampaignState['characters'][string],
    },
  };

  it('mine, others, and table for the world and a character not yet assigned', () => {
    const scopes = scopesOf(state, 'p1', [
      { op: 'add', path: ['characters', 'chr_a', 'hp', 'damage'], by: 1 },
      { op: 'add', path: ['characters', 'chr_b', 'hp', 'damage'], by: 1 },
      { op: 'put', path: ['world', 'x'], value: 1, prev: null },
      { op: 'set', path: ['characters', 'chr_c', 'name'], value: 'c', prev: null },
      { op: 'put', path: ['characters', 'chr_new'], value: {}, prev: null },
    ]);
    expect(scopes).toEqual(['mine', 'others', 'table', 'table', 'table']);
  });
});
