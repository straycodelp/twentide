import { useEffect, useRef, useState, type RefObject } from 'react';

/** Whether the element is at least `min` pixels wide, kept up to date as it changes: layout follows its own room, not the window's. */
export function useWide<T extends HTMLElement>(min: number): readonly [RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    setWide(element.clientWidth >= min);
    const observer = new ResizeObserver(([entry]) => entry && setWide(entry.contentRect.width >= min));
    observer.observe(element);
    return () => observer.disconnect();
  }, [min]);
  return [ref, wide];
}
