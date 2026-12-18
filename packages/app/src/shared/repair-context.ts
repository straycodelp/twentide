import { createContext, useContext } from 'react';

/** How the viewer repairs a value: the DM corrects it, a player asks the DM to. */
export type RepairMode = 'correct' | 'ask';

export const RepairContext = createContext<RepairMode>('correct');

export const useRepairMode = (): RepairMode => useContext(RepairContext);
