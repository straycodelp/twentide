import { createContext, useContext } from 'react';
import type { Content } from '../content.ts';

export const ContentContext = createContext<Content | null>(null);

/** The loaded content; only for screens rendered once it is there. */
export function useContent(): Content {
  const content = useContext(ContentContext);
  if (!content) throw new Error('no content provider');
  return content;
}
