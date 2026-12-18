// The corrections of the shown character that wait for the DM, so that a value can say so where it is read.
import { createContext, useContext } from 'react';

export interface Asked {
  readonly type: string
  readonly args: Readonly<Record<string, unknown>>
}

export const AskedContext = createContext<readonly Asked[]>([]);

/** The newest waiting command of `type` whose arguments hold every one of `match`. */
export function useAsked(type: string, match: Readonly<Record<string, unknown>>): Asked | undefined {
  return useContext(AskedContext).findLast((a) => a.type === type && Object.entries(match).every(([key, value]) => a.args[key] === value));
}
