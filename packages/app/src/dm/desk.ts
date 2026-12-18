// The program's state, pushed from the main process, and commands that report their outcome.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { DeskBridge, DeskSnapshot, OutboxItem } from '@twentide/desktop/bridge';
import { useI18n } from '../i18n/index.ts';
import { commandLabel, NOTIFIED, reasonText, REMOVALS } from '../shared/outcome.ts';
import { useToasts } from '../ui/useToasts.ts';

declare global {
  interface Window {
    readonly twentide?: DeskBridge
  }
}

/** Sends a command and resolves once the table answered; the error to show, or null. */
export type Run = (type: string, args: Record<string, unknown>) => Promise<boolean>;

/** A `deny` is recorded as the refusal of the request: that is the command doing its job. */
const succeeded = (item: OutboxItem): boolean =>
  item.status === 'accepted' || (item.command !== '' && item.reasons?.some((r) => r.code === 'denied' || r.code === 'withdrawn') === true);

export function useDesk(bridge: DeskBridge) {
  const { t } = useI18n();
  const [snapshot, setSnapshot] = useState<DeskSnapshot | null>(null);
  const { toasts, push, dismiss } = useToasts();
  const latest = useRef<DeskSnapshot | null>(null);
  const waiters = useRef(new Map<string, (item: OutboxItem) => void>());

  const receive = useCallback((next: DeskSnapshot) => {
    latest.current = next;
    setSnapshot(next);
    for (const item of next.outbox) {
      const done = item.status !== 'sent' ? waiters.current.get(item.command) : undefined;
      if (done) {
        waiters.current.delete(item.command);
        done(item);
      }
    }
  }, []);

  useEffect(() => {
    const stop = bridge.onUpdate(receive);
    void bridge.snapshot().then(receive);
    return stop;
  }, [bridge, receive]);

  /** `run` itself, for the Undo of a notice: a refusal is then said like any other. */
  const again = useRef<Run | null>(null);

  /** Says what was done to a character, with a way back where the history has one. */
  const report = useCallback(
    async (key: string, type: string, args: Record<string, unknown>) => {
      const characters = latest.current?.view?.kind === 'dm' ? latest.current.view.state.characters : {};
      const ids = typeof args['character'] === 'string' ? [args['character']] : Object.keys((args['targets'] as Record<string, unknown> | undefined) ?? {});
      const names = ids.flatMap((id) => characters[id]?.name ?? []);
      if (!NOTIFIED.has(type)) return;
      const entry = (await bridge.history()).find((e) => e.command === key);
      const undo = (): void => void again.current?.('undo', { command: key });
      // Each thing taken away keeps its own notice; repeated damage replaces the one before.
      const id = REMOVALS.includes(type) ? key : `${type}:${names.join()}`;
      push({ id, text: commandLabel(t, type), detail: names.join(', ') || undefined, undo: entry?.undoable ? undo : undefined });
    },
    [bridge, push, t],
  );

  const run = useCallback<Run>(
    async (type, args) => {
      try {
        const key = await bridge.submit(type, args);
        const item = await new Promise<OutboxItem>((done) => {
          const known = latest.current?.outbox.find((i) => i.command === key && i.status !== 'sent');
          if (known) done(known);
          else waiters.current.set(key, done);
        });
        if (succeeded(item)) {
          // The command went through; a history that cannot be read only costs the notice.
          void report(key, type, args).catch((failure: unknown) => console.warn(failure));
          return true;
        }
        push({ id: key, tone: 'error', text: commandLabel(t, type), detail: reasonText(t, item.reasons?.[0]?.code ?? item.dropped ?? 'notPossible') });
      } catch (failure) {
        push({ id: type, tone: 'error', text: commandLabel(t, type), detail: failure instanceof Error ? failure.message : String(failure) });
      }
      return false;
    },
    [bridge, t, push, report],
  );

  useEffect(() => {
    again.current = run;
  }, [run]);

  return { snapshot, run, toasts, dismiss };
}
