import { useSyncExternalStore } from 'react';

/** A phone, held either way: too little room for a panel beside its button. */
const SMALL = '(max-width: 639px), (pointer: coarse) and (max-height: 500px)';

function subscribe(onChange: () => void): () => void {
  const query = window.matchMedia(SMALL);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

export function useSmallScreen(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(SMALL).matches);
}
