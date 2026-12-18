// Keeps a panel beside its anchor and on screen: under it, above when there is no room, never past an edge. Fixed
// positioning, so that a column that scrolls does not cut it.
import { useLayoutEffect, type RefObject } from 'react';

const EDGE = 8;

export type Align = 'start' | 'end' | 'center';

export function useAnchored(anchor: RefObject<HTMLElement | null>, panel: RefObject<HTMLElement | null>, open: boolean, align: Align = 'start'): void {
  useLayoutEffect(() => {
    if (!open) return undefined;
    const place = (): void => {
      const el = panel.current;
      const at = anchor.current?.getBoundingClientRect();
      if (!el || !at) return;
      const { clientWidth: width, clientHeight: height } = document.documentElement;
      el.style.maxHeight = '';
      const below = height - at.bottom - 2 * EDGE;
      const above = at.top - 2 * EDGE;
      const up = el.scrollHeight > below && above > below;
      const room = Math.max(0, up ? above : below);
      el.style.maxHeight = `${room}px`;
      el.style.top = `${up ? at.top - EDGE - Math.min(el.scrollHeight, room) : at.bottom + EDGE}px`;
      const wanted = align === 'start' ? at.left : align === 'end' ? at.right - el.offsetWidth : at.left + (at.width - el.offsetWidth) / 2;
      el.style.left = `${Math.max(EDGE, Math.min(wanted, width - el.offsetWidth - EDGE))}px`;
    };
    place();
    const resized = new ResizeObserver(place);
    if (panel.current) resized.observe(panel.current);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      resized.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [anchor, panel, open, align]);
}
