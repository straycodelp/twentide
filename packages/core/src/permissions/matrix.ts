// Permission matrix.
import type { CampaignState, Category, PermissionRow, PermissionValue, PersonId, RequestsValue, Scope } from '../state/types.ts';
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

/** Whether a player's `no` on their own character in `category` is a request: their override, else the campaign's, else on. */
export function requestsFor(row: PermissionRow | undefined, table: PermissionRow, category: Category): RequestsValue {
  return row?.[category]?.requests ?? table[category]?.requests ?? 'on';
}

/** As `requestsFor`, for a person of the campaign. */
export function requestsOf(state: CampaignState, person: PersonId, category: Category): RequestsValue {
  const { table, players } = state.permissions;
  return requestsFor(Object.hasOwn(players, person) ? players[person] : undefined, table, category);
}

/** Categories with no `mine` column: a handler that reaches one is refused, never turned into a request. */
const NO_MINE_COLUMN: ReadonlySet<Category> = new Set(['world', 'homebrew']);

/** The answer a player gets from `cell`: a `no` on their own character is a request to the DM, unless requests are off. */
export function asRequest(requests: RequestsValue, category: Category, scope: Scope, cell: PermissionValue): PermissionValue {
  if (cell !== 'no' || scope !== 'mine' || NO_MINE_COLUMN.has(category)) return cell;
  return requests === 'off' ? 'no' : 'approval';
}
