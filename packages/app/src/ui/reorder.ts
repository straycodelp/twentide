// Where the rows of a list go while one of them is dragged. Rows may differ in height.

/** The rows beside the gap move apart by this much; each one further out by `FALLOFF` times the last. */
const NUDGE = 8;
/** The wait of the second pair of rows; the waits shorten by the same factor. */
const STAGGER = 24;
const FALLOFF = 0.7;

export interface Row {
  readonly top: number
  readonly height: number
}

export interface DragLayout {
  /** The index the lifted row would take. */
  readonly gap: number
  /** How far the lifted row is from its place once it lands. */
  readonly landing: number
  /** Where each row goes while dragging: the hole of the lifted row is closed and the gap opened by a nudge. */
  readonly shifts: readonly number[]
  readonly delays: readonly number[]
  /** Where each row goes when the lifted one lands. */
  readonly settled: readonly number[]
}

/** `offset` is how far the pointer has carried the row at `from`. */
export function dragLayout(rows: readonly Row[], from: number, offset: number): DragLayout {
  const lifted = rows[from] as Row;
  const closed = (i: number): number => (i > from ? -lifted.height : 0);
  const others = rows.map((_, i) => i).filter((i) => i !== from);
  const centre = lifted.top + offset + lifted.height / 2;
  const gap = others.filter((i) => (rows[i] as Row).top + closed(i) + (rows[i] as Row).height / 2 < centre).length;

  const shifts = rows.map(() => 0);
  const delays = rows.map(() => 0);
  const settled = rows.map(() => 0);
  others.forEach((i, place) => {
    const above = place < gap;
    const steps = above ? gap - 1 - place : place - gap;
    shifts[i] = closed(i) + (above ? -NUDGE : NUDGE) * FALLOFF ** steps;
    delays[i] = (STAGGER * (1 - FALLOFF ** steps)) / (1 - FALLOFF);
    settled[i] = closed(i) + (above ? 0 : lifted.height);
  });

  const previous = others[gap - 1];
  const top = previous === undefined ? (rows[0] as Row).top : (rows[previous] as Row).top + closed(previous) + (rows[previous] as Row).height;
  const landing = top - lifted.top;
  settled[from] = landing;
  return { gap, landing, shifts, delays, settled };
}

/** A new order with `id` at `index`, kept inside the list. */
export function moveTo<T>(ids: readonly T[], id: T, index: number): readonly T[] {
  const others = ids.filter((x) => x !== id);
  const at = Math.max(0, Math.min(others.length, index));
  return [...others.slice(0, at), id, ...others.slice(at)];
}

/** What `id` now stands before, or null at the end. */
export function beforeOf<T>(ids: readonly T[], id: T): T | null {
  return ids[ids.indexOf(id) + 1] ?? null;
}
