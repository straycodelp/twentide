// The first turn of a fight: what was put before it starts counting now, so the DM says what is still on.
import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { useI18n } from '../i18n/index.ts';
import { Btn, Overlay } from '../ui/kit.tsx';
import type { Fight } from './Combat.tsx';
import type { Lingering } from './lingering.ts';
import { useContent } from './content-context.ts';
import type { Send } from './Play.tsx';

export function BeginFight({ fight, send, disabled }: { readonly fight: Fight, readonly send: Send, readonly disabled: boolean }) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const [asking, setAsking] = useState(false);
  const [over, setOver] = useState<ReadonlySet<string>>(new Set());
  const lingering = fight.lingering ?? [];
  const toggle = (group: string, on: boolean): void => setOver((now) => new Set(on ? [...now].filter((x) => x !== group) : [...now, group]));
  const begin = (): void => {
    setAsking(false);
    for (const l of lingering.filter((x) => over.has(x.group))) {
      if (l.concentrating === null) send('endEffect', { group: l.group });
      else send('endConcentration', { character: l.concentrating });
    }
    send('nextTurn', { combat: fight.id, from: null });
  };
  const ask = (): void => {
    setOver(new Set());
    setAsking(true);
  };
  const named = (l: Lingering): string =>
    t('fight.lingering', { name: 'name' in l.what ? l.what.name : nameOf(l.what.entry, locale), on: l.on.join(', '), n: l.rounds });
  return (
    <>
      <Btn variant="primary" className="min-[52rem]:min-h-14 min-[52rem]:px-6 min-[52rem]:text-lg" disabled={disabled} onClick={lingering.length > 0 ? ask : begin}>
        {t('fight.begin')} <ChevronRight className="size-5" aria-hidden />
      </Btn>
      <Overlay open={asking} onClose={() => setAsking(false)} title={t('fight.begin')}>
        <div className="mx-auto flex max-w-md flex-col gap-4">
          <fieldset className="m-0 flex flex-col gap-1 border-0 p-0">
            <legend className="mb-1 p-0">{t('fight.stillOn')}</legend>
            {lingering.map((l) => (
              <label key={l.group} className="m-0 flex min-h-11 cursor-pointer flex-row items-center gap-3 text-base">
                <input type="checkbox" className="size-5 min-h-0 accent-primary" checked={!over.has(l.group)} onChange={(e) => toggle(l.group, e.target.checked)} />
                {named(l)}
              </label>
            ))}
          </fieldset>
          <div className="flex flex-wrap justify-end gap-2">
            <Btn variant="outline" onClick={() => setAsking(false)}>
              {t('common.cancel')}
            </Btn>
            {/* The dialog gives its focus to this one, so that Enter goes on. */}
            <Btn ref={(button) => button?.setAttribute('autofocus', '')} variant="primary" disabled={disabled} onClick={begin}>
              {t('fight.begin')}
            </Btn>
          </div>
        </div>
      </Overlay>
    </>
  );
}
