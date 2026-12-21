// The program's state, pushed from the main process, and commands that report their outcome.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CampaignState } from '@twentide/core';
import type { DeskBridge, DeskSnapshot, OutboxItem } from '@twentide/desktop/bridge';
import { useI18n, type Translate } from '../i18n/index.ts';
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

/** The title of a refusal: a request that could not be approved or denied is not told as approved or denied. */
const failedLabel = (t: Translate, type: string): string => (type === 'approve' ? t('command.approveFailed') : type === 'deny' ? t('command.denyFailed') : commandLabel(t, type));

/** The names of the combatants of the fight: a monster's own, a character's. */
function namesOf(state: CampaignState): Readonly<Record<string, { readonly name: string }>> {
  return Object.fromEntries(
    Object.entries(state.combat?.combatants ?? {}).map(([id, c]) => [id, { name: c.kind === 'monster' ? c.name : (state.characters[c.character]?.name ?? '?') }]),
  );
}

/** Who a command touched, for its notice: one character, or the targets of a command on several. */
function targetNames(state: CampaignState | null, args: Record<string, unknown>): string[] {
  if (state === null) return [];
  const combatants = namesOf(state);
  const characters = state.characters;
  if (typeof args['character'] === 'string') return [characters[args['character']]?.name ?? []].flat();
  const listed = Array.isArray(args['targets']) ? args['targets'] : Array.isArray(args['levels']) ? args['levels'] : [];
  return listed.flatMap((entry: unknown) => {
    const at = (entry ?? {}) as Record<string, unknown>;
    const target = (at['target'] ?? at) as Record<string, unknown>;
    const character = typeof target['character'] === 'string' ? characters[target['character']]?.name : undefined;
    const combatant = typeof target['combatant'] === 'string' ? combatants[target['combatant']]?.name : undefined;
    return character ?? combatant ?? [];
  });
}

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
      const state = latest.current?.view?.kind === 'dm' ? latest.current.view.state : null;
      const names = targetNames(state, args);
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
        const view = latest.current?.view;
        const state = view?.kind === 'dm' ? view.state : null;
        const names = { characters: state?.characters ?? {}, combatants: state?.combat?.combatants ? namesOf(state) : {} };
        const first = item.reasons?.[0];
        push({ id: key, tone: 'error', text: failedLabel(t, type), detail: reasonText(t, first?.code ?? item.dropped ?? 'notPossible', first?.params, names) });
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

  return { snapshot, run, toasts, push, dismiss };
}
