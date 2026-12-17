// Permission matrix.
import type { Category, PermissionRow, PermissionValue, PersonId, Scope } from '../state/types.ts';
import type { PermissionCheck } from '../pipeline/types.ts';

type FullRow = { readonly [C in Category]: { readonly [S in Scope]: PermissionValue } };

/**
 * Default cells. Cells no command reaches are `no`.
 */
export const DEFAULT_PERMISSIONS: FullRow = {
  play: { mine: 'yes', others: 'approval', table: 'no' },
  inventory: { mine: 'yes', others: 'approval', table: 'no' },
  acquire: { mine: 'approval', others: 'approval', table: 'no' },
  override: { mine: 'approval', others: 'no', table: 'no' },
  spells: { mine: 'yes', others: 'no', table: 'no' },
  build: { mine: 'yes', others: 'no', table: 'approval' },
  advance: { mine: 'approval', others: 'no', table: 'no' },
  text: { mine: 'yes', others: 'no', table: 'no' },
  combat: { mine: 'yes', others: 'no', table: 'no' },
  world: { mine: 'no', others: 'no', table: 'no' },
  homebrew: { mine: 'no', others: 'no', table: 'approval' },
};

/** The cell for a player: their override, else the campaign's setting, else the default. */
export function cellFor(row: PermissionRow | undefined, table: PermissionRow, category: Category, scope: Scope): PermissionValue {
  return row?.[category]?.[scope] ?? table[category]?.[scope] ?? DEFAULT_PERMISSIONS[category][scope];
}

/** Reads the campaign's matrix. Never called for the DM. */
export const matrixPermission: PermissionCheck = (state, person: PersonId, category, scope) => {
  const { table, players } = state.permissions;
  return cellFor(Object.hasOwn(players, person) ? players[person] : undefined, table, category, scope);
};
