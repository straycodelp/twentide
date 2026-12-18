import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

/** The width one entry of the bottom bar needs, in rem; the style sheet gives it the same. */
const ENTRY_REM = 5;
/** Below this the menu is a bar at the bottom: the style sheet's breakpoint. */
const BAR = '(max-width: 52rem)';

/** How many entries the menu can show: all of them on the side, as many as fit in the bar at the bottom. */
export function useBarRoom(): readonly [RefObject<HTMLElement | null>, number] {
  const ref = useRef<HTMLElement>(null);
  const [room, setRoom] = useState(Infinity);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const media = window.matchMedia(BAR);
    const measure = () => {
      const entry = ENTRY_REM * Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
      const gap = Number.parseFloat(getComputedStyle(element).columnGap) || 0;
      setRoom(media.matches ? Math.max(2, Math.floor((element.clientWidth + gap) / (entry + gap))) : Infinity);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    media.addEventListener('change', measure);
    return () => {
      observer.disconnect();
      media.removeEventListener('change', measure);
    };
  }, []);
  return [ref, room];
}
