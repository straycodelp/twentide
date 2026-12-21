// The history older than the view: asked for a page at a time and kept in memory only.
import type { LogPoint } from '../log/types.ts';
import type { TableMessage } from '../protocol/messages.ts';
import { inOrder } from '../views/history-pages.ts';
import type { HistoryEntry, PlayerView } from '../views/types.ts';

export type HistoryAnswer = Extract<TableMessage, { t: 'history' }>;

const samePoint = (a: LogPoint | null, b: LogPoint | null): boolean => (a === null ? b === null : b !== null && a.epoch === b.epoch && a.seq === b.seq);

/** What the table filtered the pages by: once it changes, they may hold what is no longer shown. */
const terms = (v: PlayerView): string => JSON.stringify([v.campaign.settings.visibility, v.me.characters]);

export class OlderHistory {
  readonly #ask: (before: LogPoint | null) => Promise<void>;
  #entries: readonly HistoryEntry[] = [];
  /** The point asked for; undefined when no answer is awaited. */
  #asked: LogPoint | null | undefined = undefined;
  #more = true;

  constructor(ask: (before: LogPoint | null) => Promise<void>) {
    this.#ask = ask;
  }

  /** Oldest first, before those of the view. */
  get entries(): readonly HistoryEntry[] {
    return this.#entries;
  }

  /** Whether the table may have older ones; true until it says otherwise. */
  get more(): boolean {
    return this.#more;
  }

  get asking(): boolean {
    return this.#asked !== undefined;
  }

  /** Asks for the page before the oldest entry known. */
  async askFor(view: PlayerView): Promise<void> {
    if (this.asking || !this.#more) return;
    const before = (this.#entries[0] ?? inOrder(view.history)[0])?.at ?? null;
    this.#asked = before;
    try {
      await this.#ask(before);
    } catch (error) {
      this.refused();
      throw error;
    }
  }

  receive({ before, entries, more }: HistoryAnswer): void {
    if (this.#asked === undefined || !samePoint(this.#asked, before)) return;
    this.#asked = undefined;
    this.#entries = [...entries, ...this.#entries];
    this.#more = more;
  }

  /** The table did not answer the request: it can be made again. */
  refused(): void {
    this.#asked = undefined;
  }

  /** Follows the view: what slid out of it joins the pages, so that no entry is missing between the two. */
  follow(previous: PlayerView | null, next: PlayerView): void {
    if (previous !== null && terms(previous) !== terms(next)) {
      this.reset();
      return;
    }
    const first = inOrder(next.history)[0]?.at;
    if (previous === null || first === undefined || this.#entries.length === 0) return;
    const slid = inOrder(previous.history).filter((e) => e.at.epoch === first.epoch && e.at.seq < first.seq);
    this.#entries = [...this.#entries, ...slid];
  }

  reset(): void {
    this.#entries = [];
    this.#asked = undefined;
    this.#more = true;
  }
}
