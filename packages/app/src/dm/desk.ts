// The program's state, pushed from the main process, and commands that report their outcome.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { DeskBridge, DeskSnapshot, OutboxItem } from '@twentide/desktop/bridge';
import { useI18n } from '../i18n/index.ts';
import { reasonText } from '../shared/outcome.ts';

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
  const [error, setError] = useState<string | null>(null);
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

  const run = useCallback<Run>(
    async (type, args) => {
      setError(null);
      try {
        const key = await bridge.submit(type, args);
        const item = await new Promise<OutboxItem>((done) => {
          const known = latest.current?.outbox.find((i) => i.command === key && i.status !== 'sent');
          if (known) done(known);
          else waiters.current.set(key, done);
        });
        if (succeeded(item)) return true;
        setError(reasonText(t, item.reasons?.[0]?.code ?? item.dropped ?? 'notPossible'));
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : String(failure));
      }
      return false;
    },
    [bridge, t],
  );

  return { snapshot, run, error, setError };
}
