// Whether the sheet around a control is being edited: the pencils of stored values show only then, so that the sheet
// in play holds only what is played.
import { createContext, useContext } from 'react';

export const EditingContext = createContext(false);

export const useEditing = (): boolean => useContext(EditingContext);
