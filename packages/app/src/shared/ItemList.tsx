// The items of a character or of the stash. Only a character's are worn, attuned or corrected.
import { useState } from 'react';
import type { Character, ItemInstance } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { Badge, Btn, Stepper } from '../ui/kit.tsx';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import { useBatched } from '../ui/useBatched.ts';
import { MAX_QUANTITY } from './AddItem.tsx';
import { useContent } from './content-context.ts';
import { CorrectValue } from './CorrectValue.tsx';
import { GiveDialog, useRecipients, type Recipient } from './GiveDialog.tsx';
import type { Send } from './Play.tsx';
import { itemId } from '../ids.ts';

interface Props {
  /** A character's id, or the stash. */
  readonly holder: string
  /** The holder as a command's arguments name it. */
  readonly whose: Record<string, unknown>
  readonly party: readonly Recipient[]
  readonly isDm: boolean
  /** The holder is a character: its items are worn and attuned. */
  readonly worn?: boolean
  readonly correcting?: boolean
  readonly send?: Send | undefined
  readonly disabled?: boolean | undefined
}

export function ItemList({ inventory, empty, ...props }: Props & { readonly inventory: Character['inventory'], readonly empty: string }) {
  const { locale } = useI18n();
  const { nameOf } = useContent();
  const items = Object.entries(inventory).toSorted(([, a], [, b]) => nameOf(a.entry, locale).localeCompare(nameOf(b.entry, locale)));
  if (items.length === 0) return <p className="m-0 text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {items.map(([id, item]) => (
        <Item key={id} id={id} item={item} {...props} />
      ))}
    </ul>
  );
}

function Item({ holder, whose, id, item, party, isDm, worn = false, correcting = false, send, disabled }: Props & { readonly id: string, readonly item: ItemInstance }) {
  const { t, locale } = useI18n();
  const { nameOf, attunement } = useContent();
  const [giving, setGiving] = useState(false);
  const recipients = useRecipients(party, holder);
  const name = nameOf(item.entry, locale);
  const act = (type: string, extra: Record<string, unknown> = {}): void => send?.(type, { ...whose, instance: id, ...extra });
  const steps = useBatched((delta) => act(delta > 0 ? 'gainItem' : 'removeItem', { quantity: Math.abs(delta) }));
  const shown = item.quantity + steps.pending;
  /** Whose rest takes it away; a maker the viewer does not know is not named. */
  const lastsText = (): string => {
    const short = item.lasts?.until === 'shortRest';
    if (item.lasts?.of === holder) return t(short ? 'inv.untilShort' : 'inv.untilLong');
    const maker = party.find((p) => p.id === item.lasts?.of)?.name;
    return maker === undefined ? t(short ? 'inv.untilMakerShort' : 'inv.untilMakerLong') : t(short ? 'inv.untilShortOf' : 'inv.untilLongOf', { name: maker });
  };
  return (
    <li className="rounded-md border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 min-w-0 font-medium">
          {name}
          {!send && item.quantity > 1 && <span className="text-muted-foreground"> ×{item.quantity}</span>}
        </p>
        <div className="flex flex-wrap items-center gap-1">
          {item.shownAs !== null && <Badge tone="pending">{t('inv.looksLike', { name: nameOf(item.shownAs, locale) })}</Badge>}
          {item.lasts && <Badge tone="neutral">{lastsText()}</Badge>}
          {item.equipped && <Badge tone="success">{t('inv.equipped')}</Badge>}
          {item.attuned && <Badge tone="accent">{t('inv.attuned')}</Badge>}
          {correcting && (
            <>
              <CorrectValue character={holder} name={t('inv.quantityOf', { name })} field={{ field: 'itemQuantity', instance: id }} current={item.quantity} min={1} max={MAX_QUANTITY} send={send} disabled={disabled} />
              <CorrectValue character={holder} name={t('inv.chargesOf', { name })} field={{ field: 'itemCharges', instance: id }} current={item.charges} min={0} max={1_000} send={send} disabled={disabled} />
            </>
          )}
        </div>
      </div>
      {send && (
        <div className="mt-2 flex flex-wrap items-center gap-1">
          <Stepper label={t('inv.quantityOf', { name })} value={shown} min={disabled ? shown : 1} max={disabled ? shown : MAX_QUANTITY} onChange={(next) => steps.add(next - shown)} />
          {worn && (
            <Btn size="sm" variant="outline" disabled={disabled} onClick={() => act(item.equipped ? 'unequip' : 'equip')}>
              {t(item.equipped ? 'inv.unequip' : 'inv.equip')}
            </Btn>
          )}
          {worn && attunement(item.entry) && (
            <Btn size="sm" variant="outline" disabled={disabled} onClick={() => act(item.attuned ? 'unattune' : 'attune')}>
              {t(item.attuned ? 'inv.unattune' : 'inv.attune')}
            </Btn>
          )}
          <Btn size="sm" variant="outline" disabled={disabled} onClick={() => setGiving(true)}>
            {t('inv.give')}
          </Btn>
          {isDm && item.shownAs !== null && (
            <Btn size="sm" variant="accent" disabled={disabled} onClick={() => send('identifyItem', { ...whose, instance: id })}>
              {t('inv.identify')}
            </Btn>
          )}
          <ConfirmButton className="text-error" disabled={disabled} label={t('inv.removeAll')} question={t('inv.confirmRemove', { name: item.quantity > 1 ? `${name} ×${item.quantity}` : name })} onConfirm={() => {
            steps.clear();
            act('removeItem', { quantity: item.quantity });
          }} />
        </div>
      )}
      {send && giving && (
        <GiveDialog
          title={t('inv.giveTitle', { name })}
          recipients={recipients}
          max={item.quantity}
          onClose={() => setGiving(false)}
          onGive={(to, quantity) => send('giveItem', { from: holder, to, instance: id, id: itemId(), quantity })}
        />
      )}
    </li>
  );
}
