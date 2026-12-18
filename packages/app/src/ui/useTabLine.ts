import { useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';

/** Which edges of a row of tabs have more of it out of sight. */
export interface More {
  readonly start: boolean
  readonly end: boolean
}

/**
 * A row of tabs that may scroll: where the one line under the selected tab goes, and which edges go on. The selected
 * tab is brought to the middle, so that its neighbours show.
 */
export function useTabLine(value: string, labels: string): readonly [RefObject<HTMLDivElement | null>, CSSProperties | null, More] {
  const list = useRef<HTMLDivElement>(null);
  const [line, setLine] = useState<CSSProperties | null>(null);
  const [more, setMore] = useState<More>({ start: false, end: false });
  useLayoutEffect(() => {
    const element = list.current;
    if (!element) return undefined;
    const selected = () => element.querySelector<HTMLElement>('[aria-selected="true"]');
    const edges = () => {
      // By the tabs, not the scroll position: the row has padding, and scrolling within it cuts nothing.
      const tabs = element.querySelectorAll<HTMLElement>('[role="tab"]');
      const first = tabs[0];
      const last = tabs[tabs.length - 1];
      const start = first !== undefined && first.offsetLeft < element.scrollLeft - 1;
      const end = last !== undefined && last.offsetLeft + last.offsetWidth > element.scrollLeft + element.clientWidth + 1;
      setMore((was) => (was.start === start && was.end === end ? was : { start, end }));
    };
    const place = () => {
      const tab = selected();
      setLine(tab && { width: tab.offsetWidth, translate: `${tab.offsetLeft}px ${tab.offsetTop + tab.offsetHeight - 2}px` });
      edges();
    };
    place();
    const tab = selected();
    if (tab) element.scrollTo({ left: tab.offsetLeft - (element.clientWidth - tab.offsetWidth) / 2 });
    // The tabs too: their widths change with the theme's font while the row keeps its own.
    const observer = new ResizeObserver(place);
    for (const target of [element, ...element.querySelectorAll('[role="tab"]')]) observer.observe(target);
    element.addEventListener('scroll', edges, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener('scroll', edges);
    };
  }, [value, labels]);
  return [list, line, more];
}
