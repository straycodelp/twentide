// The coins of a character or of the stash; with `send`, gaining, spending and giving them.
import { useState } from 'react';
import type { Character } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { cn } from '../ui/cn.ts';
import { Btn } from '../ui/kit.tsx';
import { GiveDialog, STASH, useRecipients, type Recipient } from './GiveDialog.tsx';
import { typed, type Send } from './Play.tsx';
import { FIELD } from '../ui/field.ts';

const COINS = ['pp', 'gp', 'ep', 'sp', 'cp'] as const;
const MAX_COINS = 1_000_000;

interface Props {
  /** A character's id, or the stash. */
  readonly holder: string
  /** The holder as a command's arguments name it. */
  readonly whose: Record<string, unknown>
  readonly coins: Character['coins']
  readonly party: readonly Recipient[]
  readonly send?: Send | undefined
  readonly disabled?: boolean | undefined
}

export function CoinPurse({ holder, whose, coins, party, send, disabled }: Props) {
  const { t } = useI18n();
  // Five zeros say nothing of an empty stash; a character's purse always shows what it holds.
  const empty = holder === STASH && COINS.every((coin) => coins[coin] === 0);
  return (
    <>
      <div className={cn('grid grid-cols-5 gap-2', empty && 'hidden')}>
        {COINS.map((coin) => (
          <div key={coin} className={`flex flex-col items-center rounded-lg border bg-sunken py-2 ${coin === 'gp' ? 'border-primary/50' : 'border-border'}`}>
            <span className="font-serif text-2xl font-semibold tabular-nums">{coins[coin]}</span>
            <span className="text-sm text-muted-foreground uppercase">{t(`coin.${coin}`)}</span>
          </div>
        ))}
      </div>
      {send && <CoinControls holder={holder} whose={whose} coins={coins} party={party} send={send} disabled={disabled} />}
    </>
  );
}

function CoinControls({ holder, whose, coins, party, send, disabled }: Props & { readonly send: Send }) {
  const { t } = useI18n();
  const [value, setValue] = useState('');
  const [coin, setCoin] = useState<(typeof COINS)[number]>('gp');
  const [giving, setGiving] = useState(false);
  const recipients = useRecipients(party, holder);
  const amount = typed(value, 1, MAX_COINS);
  const act = (type: 'gainCoins' | 'spendCoins'): void => {
    send(type, { ...whose, coins: { [coin]: amount } });
    setValue('');
  };
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      <div className="flex grow basis-48 gap-2 sm:grow-0">
        <input className={`${FIELD} w-24 min-w-0 grow tabular-nums`} type="number" inputMode="numeric" min={1} aria-label={t('inv.quantity')} placeholder="0" value={value} onChange={(e) => setValue(e.target.value)} />
        <select className={FIELD} value={coin} aria-label={t('sheet.coins')} onChange={(e) => setCoin(e.target.value as (typeof COINS)[number])}>
          {COINS.map((c) => (
            <option key={c} value={c}>
              {t(`coin.${c}`)}
            </option>
          ))}
        </select>
      </div>
      <div className="grid grow basis-64 grid-cols-3 gap-2 sm:grow-0">
        <Btn variant="outline" disabled={disabled || amount === null} onClick={() => act('gainCoins')}>
          {t('inv.gain')}
        </Btn>
        <Btn variant="outline" disabled={disabled || amount === null} onClick={() => act('spendCoins')}>
          {t('inv.spend')}
        </Btn>
        <Btn variant="outline" disabled={disabled || amount === null || amount > coins[coin]} onClick={() => setGiving(true)}>
          {t('inv.give')}
        </Btn>
      </div>
      {giving && amount !== null && (
        <GiveDialog
          title={t('inv.giveCoins', { amount, coin: t(`coin.${coin}`) })}
          recipients={recipients}
          onClose={() => setGiving(false)}
          onGive={(to) => {
            send('moveCoins', { from: holder, to, coins: { [coin]: amount } });
            setValue('');
          }}
        />
      )}
    </div>
  );
}
