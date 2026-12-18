// Drag to reorder: the row leaves the list and follows the pointer,
// the rows beside the gap part, and from the keyboard it is picked up, moved with the arrows and dropped. The DOM is
// reordered by React only once the row has landed.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { beforeOf, dragLayout, moveTo, type DragLayout, type Row } from './reorder.ts';

/** As long as the transition of `.reorder` in the styles. */
const LANDING_MS = 250;
/** A press that moves less than this is a click. */
const SLOP = { mouse: 3, touch: 10 } as const;

export type Step = 'picked' | 'moved' | 'dropped' | 'cancelled';

interface Options<T extends string> {
  readonly ids: readonly T[]
  /** Resolves once the new order is in `ids`, or was refused. */
  readonly onMove: (id: T, before: T | null) => Promise<unknown>
  readonly announce: (step: Step, id: T, position: number) => void
}

interface Reorder<T extends string> {
  /** On the list; its children are the rows, in the order of `order`. */
  readonly list: RefObject<HTMLOListElement | null>
  readonly order: readonly T[]
  /** The row picked up from the keyboard. */
  readonly held: T | null
  readonly handleProps: (id: T) => {
    readonly onPointerDown: (e: ReactPointerEvent<HTMLButtonElement>) => void
    readonly onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => void
    readonly onBlur: () => void
  }
}

const rowsOf = (list: HTMLElement): HTMLElement[] => Array.from(list.children) as HTMLElement[];

const clear = (list: HTMLElement): void => {
  delete list.dataset['dragging'];
  for (const row of rowsOf(list)) {
    delete row.dataset['lifted'];
    row.style.transform = '';
    row.style.transitionDelay = '';
  }
};

export function useReorder<T extends string>({ ids, onMove, announce }: Options<T>): Reorder<T> {
  const list = useRef<HTMLOListElement>(null);
  /** The order shown before the table has answered. */
  const [pending, setPending] = useState<readonly T[] | null>(null);
  const [held, setHeld] = useState<T | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const focused = useRef<HTMLElement | null>(null);
  const order = pending ?? ids;

  // A row added or removed meanwhile ends whatever was going on.
  const members = ids.toSorted().join();
  useEffect(() => {
    setHeld(null);
    setPending(null);
    return () => stop.current?.();
  }, [members]);

  // Moving a focused node in the DOM drops the focus.
  useLayoutEffect(() => {
    if (focused.current && document.activeElement !== focused.current) focused.current.focus({ preventScroll: true });
    focused.current = null;
  });

  const commit = (id: T, next: readonly T[]): void => {
    if (next.join() === ids.join()) return setPending(null);
    setPending(next);
    void onMove(id, beforeOf(next, id)).finally(() => setPending(null));
  };

  const drag = (id: T, e: ReactPointerEvent<HTMLButtonElement>): void => {
    const element = list.current;
    if (!element || stop.current || e.button !== 0 || order.length < 2) return;
    const handle = e.currentTarget;
    const rows = rowsOf(element);
    const from = order.indexOf(id);
    const row = rows[from] as HTMLElement;
    const slop = e.pointerType === 'mouse' ? SLOP.mouse : SLOP.touch;
    // Positions are taken from the list, so that scrolling during a drag changes nothing.
    const inList = (y: number): number => y - element.getBoundingClientRect().top;
    const start = { x: e.clientX, y: inList(e.clientY) };
    const listening = new AbortController();
    const { signal } = listening;
    let boxes: readonly Row[] = [];
    let layout: DragLayout | null = null;
    let pointer = { x: e.clientX, y: e.clientY };
    let landing = 0;

    const end = (): void => {
      listening.abort();
      window.clearTimeout(landing);
      clear(element);
      stop.current = null;
    };
    const place = (): void => {
      const dx = pointer.x - start.x;
      const dy = inList(pointer.y) - start.y;
      if (!layout && Math.hypot(dx, dy) < slop) return;
      if (!layout) {
        boxes = rows.map((r) => ({ top: r.offsetTop, height: r.offsetHeight }));
        element.dataset['dragging'] = 'true';
        row.dataset['lifted'] = 'true';
      }
      layout = dragLayout(boxes, from, dy);
      const { shifts, delays } = layout;
      rows.forEach((r, i) => {
        if (i === from) return void (r.style.transform = `translate(${dx}px, ${dy}px)`);
        r.style.transitionDelay = `${delays[i]}ms`;
        r.style.transform = `translateY(${shifts[i]}px)`;
      });
    };
    const land = (settled: readonly number[], next: readonly T[]): void => {
      listening.abort();
      delete row.dataset['lifted'];
      row.dataset['landing'] = 'true';
      rows.forEach((r, i) => {
        r.style.transitionDelay = '';
        r.style.transform = `translateY(${settled[i]}px)`;
      });
      landing = window.setTimeout(() => {
        delete row.dataset['landing'];
        // The new order and the end of the transforms are painted in the same frame.
        flushSync(() => commit(id, next));
        end();
      }, LANDING_MS);
    };
    const cancel = (): void => {
      if (!layout) return end();
      announce('cancelled', id, from);
      land(boxes.map(() => 0), ids);
    };

    handle.setPointerCapture(e.pointerId);
    handle.addEventListener('pointermove', (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId) return;
      pointer = { x: m.clientX, y: m.clientY };
      place();
    }, { signal });
    handle.addEventListener('pointerup', (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId) return;
      if (!layout) return end();
      announce('dropped', id, layout.gap);
      land(layout.settled, moveTo(order, id, layout.gap));
    }, { signal });
    handle.addEventListener('pointercancel', cancel, { signal });
    handle.addEventListener('lostpointercapture', cancel, { signal });
    document.addEventListener('keydown', (k) => k.key === 'Escape' && cancel(), { signal });
    document.addEventListener('scroll', () => layout && place(), { signal, capture: true, passive: true });
    stop.current = end;
  };

  const drop = (id: T): void => {
    setHeld(null);
    announce('dropped', id, order.indexOf(id));
    commit(id, order);
  };

  const keys = (id: T, e: KeyboardEvent<HTMLButtonElement>): void => {
    const at = order.indexOf(id);
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (e.repeat || order.length < 2) return;
      if (held === id) return drop(id);
      setHeld(id);
      return announce('picked', id, at);
    }
    if (held !== id) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      setHeld(null);
      setPending(null);
      focused.current = e.currentTarget;
      return announce('cancelled', id, ids.indexOf(id));
    }
    const to = e.key === 'ArrowUp' ? at - 1 : e.key === 'ArrowDown' ? at + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? order.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    const next = moveTo(order, id, to);
    focused.current = e.currentTarget;
    setPending(next);
    announce('moved', id, next.indexOf(id));
  };

  return {
    list,
    order,
    held,
    handleProps: (id) => ({
      // A press while a row is picked up only drops it.
      onPointerDown: (e) => (held === null ? drag(id, e) : drop(held)),
      onKeyDown: (e) => keys(id, e),
      // Leaving a picked-up row drops it where it is. A blur made by reordering the DOM is not leaving.
      onBlur: () => held === id && !focused.current && drop(id),
    }),
  };
}
