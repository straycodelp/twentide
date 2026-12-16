// What a character carries, with its coins; with `send`, the controls to change them.
import { useState } from 'react';
import type { Character, ItemInstance } from '@twentide/core';
import { itemId } from '../ids.ts';
import { useI18n } from '../i18n/index.ts';
import { ConfirmButton } from './ConfirmButton.tsx';
import { useContent } from './content-context.ts';
import type { Send } from './Play.tsx';

const COINS = ['pp', 'gp', 'ep', 'sp', 'cp'] as const;
const MAX_QUANTITY = 10_000;
const MAX_COINS = 1_000_000;
const SHOWN_MATCHES = 30;

interface Props {
  readonly character: Character
  readonly attunement: { readonly used: number, readonly max: number } | null
  readonly send?: Send | undefined
  readonly disabled?: boolean | undefined
}

/** The whole number typed, from 1 to `max`, or null. */
function typed(value: string, max: number): number | null {
  const n = Number(value);
  return value.trim() !== '' && Number.isInteger(n) && n >= 1 && n <= max ? n : null;
}

export function Inventory({ character, attunement, send, disabled }: Props) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const items = Object.entries(character.inventory).toSorted(([, a], [, b]) => nameOf(a.entry, locale).localeCompare(nameOf(b.entry, locale)));
  return (
    <>
      {items.length === 0 ? (
        <p className="muted small">{t('inv.empty')}</p>
      ) : (
        <ul className="list">
          {items.map(([id, item]) => (
            <Item key={id} character={character.id} id={id} item={item} send={send} disabled={disabled} />
          ))}
        </ul>
      )}
      {attunement && attunement.used > 0 && <p className="muted small">{t('sheet.attunement', { used: attunement.used, max: attunement.max })}</p>}
      {send && <AddItem character={character.id} send={send} disabled={disabled} />}
      <h4>{t('sheet.coins')}</h4>
      <p className="coins">
        {COINS.map((coin) => (
          <span key={coin}>
            {character.coins[coin]} {t(`coin.${coin}`)}
          </span>
        ))}
      </p>
      {send && <Coins character={character.id} send={send} disabled={disabled} />}
    </>
  );
}

function Item({ character, id, item, send, disabled }: {
  readonly character: string
  readonly id: string
  readonly item: ItemInstance
  readonly send?: Send | undefined
  readonly disabled?: boolean | undefined
}) {
  const { t, locale } = useI18n();
  const { nameOf, attunement } = useContent();
  const act = (type: string, extra: Record<string, unknown> = {}): void => send?.(type, { character, instance: id, ...extra });
  return (
    <li className="item">
      <span>
        {nameOf(item.entry, locale)}
        {item.quantity > 1 && ` ×${item.quantity}`}
      </span>
      {item.equipped && <span className="badge accepted">{t('inv.equipped')}</span>}
      {item.attuned && <span className="badge accepted">{t('inv.attuned')}</span>}
      {send && (
        <span className="row item-actions">
          <button className="secondary" disabled={disabled} onClick={() => act(item.equipped ? 'unequip' : 'equip')}>
            {t(item.equipped ? 'inv.unequip' : 'inv.equip')}
          </button>
          {attunement(item.entry) && (
            <button className="secondary" disabled={disabled} onClick={() => act(item.attuned ? 'unattune' : 'attune')}>
              {t(item.attuned ? 'inv.unattune' : 'inv.attune')}
            </button>
          )}
          {item.quantity > 1 && (
            <button className="secondary" disabled={disabled} onClick={() => act('removeItem', { quantity: 1 })}>
              {t('inv.removeOne')}
            </button>
          )}
          <ConfirmButton className="secondary" disabled={disabled} label={t('inv.removeAll')} confirm={t('inv.confirmRemove')} onConfirm={() => act('removeItem', { quantity: item.quantity })} />
        </span>
      )}
    </li>
  );
}

function AddItem({ character, send, disabled }: { readonly character: string, readonly send: Send, readonly disabled?: boolean | undefined }) {
  const { t, locale } = useI18n();
  const { idsOfKind, nameOf } = useContent();
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState('');
  const [count, setCount] = useState('1');
  const words = query.trim().toLocaleLowerCase(locale);
  const matches = words.length < 2 ? [] : idsOfKind('item').filter((id) => nameOf(id, locale).toLocaleLowerCase(locale).includes(words)).slice(0, SHOWN_MATCHES);
  const item = matches.includes(picked) ? picked : (matches[0] ?? '');
  const quantity = typed(count, MAX_QUANTITY);
  const add = (): void => {
    send('addItem', { character, id: itemId(), item, quantity });
    setQuery('');
    setCount('1');
  };
  return (
    <details className="help">
      <summary>{t('inv.add')}</summary>
      <input type="search" value={query} placeholder={t('inv.search')} aria-label={t('inv.search')} onChange={(e) => setQuery(e.target.value)} />
      {words.length >= 2 && matches.length === 0 && <p className="muted small">{t('inv.noMatch')}</p>}
      {matches.length > 0 && (
        <div className="row">
          <select value={item} onChange={(e) => setPicked(e.target.value)}>
            {matches.map((id) => (
              <option key={id} value={id}>
                {nameOf(id, locale)}
              </option>
            ))}
          </select>
          <input className="amount" type="number" inputMode="numeric" min={1} aria-label={t('inv.quantity')} value={count} onChange={(e) => setCount(e.target.value)} />
          <button disabled={disabled || !item || quantity === null} onClick={add}>
            {t('common.add')}
          </button>
        </div>
      )}
    </details>
  );
}

function Coins({ character, send, disabled }: { readonly character: string, readonly send: Send, readonly disabled?: boolean | undefined }) {
  const { t } = useI18n();
  const [value, setValue] = useState('');
  const [coin, setCoin] = useState<(typeof COINS)[number]>('gp');
  const amount = typed(value, MAX_COINS);
  const act = (type: 'gainCoins' | 'spendCoins'): void => {
    send(type, { character, coins: { [coin]: amount } });
    setValue('');
  };
  return (
    <div className="row">
      <input className="amount" type="number" inputMode="numeric" min={1} aria-label={t('inv.quantity')} value={value} onChange={(e) => setValue(e.target.value)} />
      <select value={coin} aria-label={t('sheet.coins')} onChange={(e) => setCoin(e.target.value as (typeof COINS)[number])}>
        {COINS.map((c) => (
          <option key={c} value={c}>
            {t(`coin.${c}`)}
          </option>
        ))}
      </select>
      <button className="secondary" disabled={disabled || amount === null} onClick={() => act('gainCoins')}>
        {t('inv.gain')}
      </button>
      <button className="secondary" disabled={disabled || amount === null} onClick={() => act('spendCoins')}>
        {t('inv.spend')}
      </button>
    </div>
  );
}
