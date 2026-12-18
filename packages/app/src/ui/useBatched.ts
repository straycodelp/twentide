// Steps made in a row on a number, sent together: ten arrows picked up are one command, and one request to the DM.
import { useCallback, useEffect, useRef, useState } from 'react';

/** How long after the last step they are sent. */
const DELAY_MS = 900;

/** `pending` is what was added and not yet sent; `commit` receives it after a pause, or when the screen closes. */
export function useBatched(commit: (delta: number) => void): { pending: number, add: (step: number) => void, clear: () => void } {
  const [pending, setPending] = useState(0);
  const waiting = useRef(0);
  const latest = useRef(commit);
  useEffect(() => {
    latest.current = commit;
  });
  const set = useCallback((delta: number) => {
    waiting.current = delta;
    setPending(delta);
  }, []);
  const flush = useCallback(() => {
    const delta = waiting.current;
    if (delta === 0) return;
    set(0);
    latest.current(delta);
  }, [set]);
  useEffect(() => {
    if (pending === 0) return;
    const timer = setTimeout(flush, DELAY_MS);
    return () => clearTimeout(timer);
  }, [pending, flush]);
  useEffect(() => flush, [flush]);
  return { pending, add: useCallback((step: number) => set(waiting.current + step), [set]), clear: useCallback(() => set(0), [set]) };
}
