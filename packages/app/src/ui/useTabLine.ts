import { useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';

/** Where the one line under a row of tabs goes: under the selected tab, on whichever row it wrapped to. */
export function useTabLine(value: string, labels: string): readonly [RefObject<HTMLDivElement | null>, CSSProperties | null] {
  const list = useRef<HTMLDivElement>(null);
  const [line, setLine] = useState<CSSProperties | null>(null);
  useLayoutEffect(() => {
    const element = list.current;
    if (!element) return undefined;
    const place = () => {
      const tab = element.querySelector<HTMLElement>('[aria-selected="true"]');
      if (!tab) return setLine(null);
      setLine({ width: tab.offsetWidth, translate: `${tab.offsetLeft}px ${tab.offsetTop + tab.offsetHeight - 2}px` });
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(element);
    return () => observer.disconnect();
  }, [value, labels]);
  return [list, line];
}
