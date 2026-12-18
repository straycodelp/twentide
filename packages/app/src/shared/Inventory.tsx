// What a character carries, with its coins; with `send`, the controls to change them.
import { useState } from 'react';
import type { Character, DerivedSheet, ItemInstance } from '@twentide/core';
import { itemId } from '../ids.ts';
import { useI18n } from '../i18n/index.ts';
import { Plus, Search } from 'lucide-react';
import { cn } from '../ui/cn.ts';
import { Badge, badgeClass, Btn, Overlay, SectionTitle, Stepper } from '../ui/kit.tsx';
import { useBatched } from '../ui/useBatched.ts';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import { useContent } from './content-context.ts';
import { CorrectValue } from './CorrectValue.tsx';
import { Explain } from './Explain.tsx';
import type { Send } from './Play.tsx';

const COINS = ['pp', 'gp', 'ep', 'sp', 'cp'] as const;
const MAX_QUANTITY = 10_000;
const MAX_COINS = 1_000_000;
const SHOWN_MATCHES = 30;

interface Props {
  readonly character: Character
  readonly sheet: DerivedSheet | null
  /** Given, a number can be corrected (by the DM) or asked to be (by a player). */
  readonly force?: Send | undefined
  readonly send?: Send | undefined
  readonly disabled?: boolean | undefined
}

/** The whole number typed, from 1 to `max`, or null. */
function typed(value: string, max: number): number | null {
  const n = Number(value);
  return value.trim() !== '' && Number.isInteger(n) && n >= 1 && n <= max ? n : null;
}

const FIELD = 'h-11 min-w-0 rounded-md border border-border bg-background px-3 text-foreground';

export function Inventory({ character, sheet, force, send, disabled }: Props) {
  const attunement = sheet?.attunement ?? null;
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const items = Object.entries(character.inventory).toSorted(([, a], [, b]) => nameOf(a.entry, locale).localeCompare(nameOf(b.entry, locale)));
  return (
    <div className="flex flex-col gap-6">
      <section>
        <SectionTitle>{t('sheet.coins')}</SectionTitle>
        <div className="grid grid-cols-5 gap-2">
          {COINS.map((coin) => (
            <div key={coin} className={`flex flex-col items-center rounded-lg border bg-sunken py-2 ${coin === 'gp' ? 'border-primary/50' : 'border-border'}`}>
              <span className="font-serif text-2xl font-semibold tabular-nums">{character.coins[coin]}</span>
              <span className="text-sm text-muted-foreground uppercase">{t(`coin.${coin}`)}</span>
            </div>
          ))}
        </div>
        {send && <Coins character={character.id} send={send} disabled={disabled} />}
      </section>
      <section>
        <SectionTitle
          action={
            <div className="flex items-center gap-2">
              {sheet && attunement && (attunement.used > 0 || force) && (
                <Explain character={character} sheet={sheet} title={t('sheet.attunementTitle')} overrideKey="attunement" send={force} className={cn(badgeClass(attunement.used >= attunement.max ? 'pending' : 'neutral'), 'min-h-9')}>
                  {t('sheet.attunement', { used: attunement.used, max: attunement.max })}
                </Explain>
              )}
              {send && <AddItem character={character.id} send={send} disabled={disabled} />}
            </div>
          }
        >
          {t('sheet.inventory')}
        </SectionTitle>
        {items.length === 0 ? (
          <p className="m-0 text-sm text-muted-foreground">{t('inv.empty')}</p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {items.map(([id, item]) => (
              <Item key={id} character={character.id} id={id} item={item} send={send} {...(force && { correcting: true })} disabled={disabled} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Item({ character, id, item, send, correcting = false, disabled }: {
  readonly correcting?: boolean
  readonly character: string
  readonly id: string
  readonly item: ItemInstance
  readonly send?: Send | undefined
  readonly disabled?: boolean | undefined
}) {
  const { t, locale } = useI18n();
  const { nameOf, attunement } = useContent();
  const name = nameOf(item.entry, locale);
  const act = (type: string, extra: Record<string, unknown> = {}): void => send?.(type, { character, instance: id, ...extra });
  const steps = useBatched((delta) => act(delta > 0 ? 'gainItem' : 'removeItem', { quantity: Math.abs(delta) }));
  const shown = item.quantity + steps.pending;
  return (
    <li className="rounded-md border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 min-w-0 font-medium">
          {name}
          {!send && item.quantity > 1 && <span className="text-muted-foreground"> ×{item.quantity}</span>}
        </p>
        <div className="flex flex-wrap items-center gap-1">
          {item.equipped && <Badge tone="success">{t('inv.equipped')}</Badge>}
          {item.attuned && <Badge tone="accent">{t('inv.attuned')}</Badge>}
          {correcting && (
            <>
              <CorrectValue character={character} name={t('inv.quantityOf', { name })} field={{ field: 'itemQuantity', instance: id }} current={item.quantity} min={1} max={MAX_QUANTITY} send={send} disabled={disabled} />
              <CorrectValue character={character} name={t('inv.chargesOf', { name })} field={{ field: 'itemCharges', instance: id }} current={item.charges} min={0} max={1_000} send={send} disabled={disabled} />
            </>
          )}
        </div>
      </div>
      {send && (
        <div className="mt-2 flex flex-wrap items-center gap-1">
          <Stepper label={t('inv.quantityOf', { name })} value={shown} min={disabled ? shown : 1} max={disabled ? shown : MAX_QUANTITY} onChange={(next) => steps.add(next - shown)} />
          <Btn size="sm" variant="outline" disabled={disabled} onClick={() => act(item.equipped ? 'unequip' : 'equip')}>
            {t(item.equipped ? 'inv.unequip' : 'inv.equip')}
          </Btn>
          {attunement(item.entry) && (
            <Btn size="sm" variant="outline" disabled={disabled} onClick={() => act(item.attuned ? 'unattune' : 'attune')}>
              {t(item.attuned ? 'inv.unattune' : 'inv.attune')}
            </Btn>
          )}
          <ConfirmButton className="text-error" disabled={disabled} label={t('inv.removeAll')} question={t('inv.confirmRemove', { name: item.quantity > 1 ? `${name} ×${item.quantity}` : name })} onConfirm={() => {
            steps.clear();
            act('removeItem', { quantity: item.quantity });
          }} />
        </div>
      )}
    </li>
  );
}

function AddItem({ character, send, disabled }: { readonly character: string, readonly send: Send, readonly disabled?: boolean | undefined }) {
  const { t, locale } = useI18n();
  const { idsOfKind, nameOf } = useContent();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [count, setCount] = useState('1');
  const words = query.trim().toLocaleLowerCase(locale);
  const matches = words.length < 2 ? [] : idsOfKind('item').filter((id) => nameOf(id, locale).toLocaleLowerCase(locale).includes(words)).slice(0, SHOWN_MATCHES);
  const quantity = typed(count, MAX_QUANTITY);
  const add = (item: string): void => {
    send('addItem', { character, id: itemId(), item, quantity });
    setOpen(false);
    setQuery('');
    setCount('1');
  };
  return (
    <>
      <Btn size="sm" variant="outline" disabled={disabled} onClick={() => setOpen(true)}>
        <Plus className="size-4" aria-hidden /> {t('inv.add')}
      </Btn>
      <Overlay open={open} onClose={() => setOpen(false)} title={t('inv.add')}>
        <div className="mx-auto flex max-w-md flex-col gap-3">
          <div className="flex gap-2">
            <label className="flex h-12 min-w-0 flex-1 items-center gap-2 rounded-md border border-border bg-background px-3">
              <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <input type="search" autoFocus value={query} placeholder={t('inv.search')} aria-label={t('inv.search')} onChange={(e) => setQuery(e.target.value)} className="h-full min-w-0 flex-1 border-0 bg-transparent p-0 outline-none" />
            </label>
            <input className={`${FIELD} w-20`} type="number" inputMode="numeric" min={1} aria-label={t('inv.quantity')} value={count} onChange={(e) => setCount(e.target.value)} />
          </div>
          {words.length >= 2 && matches.length === 0 && <p className="m-0 text-sm text-muted-foreground">{t('inv.noMatch')}</p>}
          <ul className="m-0 flex list-none flex-col p-0">
            {matches.map((id) => (
              <li key={id}>
                <button type="button" disabled={quantity === null} onClick={() => add(id)} className="flex min-h-12 w-full items-center justify-between rounded-md border-0 bg-transparent px-3 text-left text-foreground hover:bg-secondary disabled:opacity-50">
                  {nameOf(id, locale)} <Plus className="size-4 text-muted-foreground" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </div>
      </Overlay>
    </>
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
    <div className="mt-3 flex flex-wrap gap-2">
      <input className={`${FIELD} w-24 tabular-nums`} type="number" inputMode="numeric" min={1} aria-label={t('inv.quantity')} placeholder="0" value={value} onChange={(e) => setValue(e.target.value)} />
      <select className={FIELD} value={coin} aria-label={t('sheet.coins')} onChange={(e) => setCoin(e.target.value as (typeof COINS)[number])}>
        {COINS.map((c) => (
          <option key={c} value={c}>
            {t(`coin.${c}`)}
          </option>
        ))}
      </select>
      <Btn variant="outline" disabled={disabled || amount === null} onClick={() => act('gainCoins')}>
        {t('inv.gain')}
      </Btn>
      <Btn variant="outline" disabled={disabled || amount === null} onClick={() => act('spendCoins')}>
        {t('inv.spend')}
      </Btn>
    </div>
  );
}
