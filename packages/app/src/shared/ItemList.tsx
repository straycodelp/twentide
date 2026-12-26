// The items of a character or of the stash. Only a character's are worn, attuned or corrected.
import { useState } from 'react';
import { Check, ChevronRight } from 'lucide-react';
import type { Character, ItemInstance } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { cn } from '../ui/cn.ts';
import { Badge, Btn, Stepper } from '../ui/kit.tsx';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import { useBatched } from '../ui/useBatched.ts';
import { useWide } from '../ui/useWide.ts';
import { MAX_QUANTITY } from './AddItem.tsx';
import { useContent } from './content-context.ts';
import { CorrectValue } from './CorrectValue.tsx';
import { useEditing } from './editing-context.ts';
import { GiveDialog, useRecipients, type Recipient } from './GiveDialog.tsx';
import type { Send } from './Play.tsx';
import { RichText } from './RichText.tsx';
import { itemId } from '../ids.ts';

/** From here a row holds every control beside the name; a narrower one opens on them. */
const ALL_IN_A_ROW = 640;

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
  const [list, wide] = useWide<HTMLUListElement>(ALL_IN_A_ROW);
  const items = Object.entries(inventory).toSorted(([, a], [, b]) => nameOf(a.entry, locale).localeCompare(nameOf(b.entry, locale)));
  if (items.length === 0) return <p className="m-0 text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul ref={list} className="m-0 mt-2 flex list-none flex-col gap-2 p-0">
      {items.map(([id, item]) => (
        <Item key={id} id={id} item={item} wide={wide} {...props} />
      ))}
    </ul>
  );
}

function Item({ holder, whose, id, item, wide, party, isDm, worn = false, correcting = false, send, disabled }: Props & { readonly id: string, readonly item: ItemInstance, readonly wide: boolean }) {
  const { t, locale } = useI18n();
  const { nameOf, descOf, attunement, carried } = useContent();
  const [giving, setGiving] = useState(false);
  const [asked, setAsked] = useState(false);
  // Editing shows what can be corrected, which is among the controls.
  const editing = useEditing() && correcting;
  const opened = asked || editing;
  const text = descOf(item.shownAs !== null && !isDm ? item.shownAs : item.entry, locale);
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
  const notes = [item.attuned && t('inv.attuned'), item.lasts && lastsText()].filter(Boolean).join(' · ');
  // A name, and under it in small what is true of it; only what waits for the DM is a badge.
  const title = (
    <span className="flex min-w-0 flex-col items-start gap-0.5">
      <span className="min-w-0 wrap-anywhere">
        {name}
        {shown > 1 && (!send || !(wide || opened)) && <span className="text-muted-foreground"> ×{shown}</span>}
      </span>
      {item.shownAs !== null && <Badge tone="pending">{t('inv.looksLike', { name: nameOf(item.shownAs, locale) })}</Badge>}
      {(item.equipped || notes !== '') && (
        <span className="flex flex-wrap items-center gap-x-1.5 text-sm leading-snug font-normal text-muted-foreground">
          {item.equipped && <span className="inline-flex items-center gap-1 font-medium text-success"><Check className="size-3.5 stroke-3" aria-hidden />{t('inv.equipped')}</span>}
          {notes !== '' && <span>{item.equipped && '· '}{notes}</span>}
        </span>
      )}
    </span>
  );
  const give = (
    <Btn size="sm" variant="outline" className="min-h-11" disabled={disabled} onClick={() => setGiving(true)}>
      {t('inv.give')}
    </Btn>
  );
  const wear = worn && (
    <Btn size="sm" variant="outline" className="min-h-11" disabled={disabled} onClick={() => act(item.equipped ? 'unequip' : 'equip')}>
      {t(item.equipped ? 'inv.unequip' : 'inv.equip')}
    </Btn>
  );
  // What is done most with it stays in sight: what is worn is put on or off, anything else changes hands.
  const wears = worn && (item.equipped || !carried(item.entry));
  const others = send && (
    <>
      <Stepper label={t('inv.quantityOf', { name })} value={shown} min={disabled ? shown : 1} max={disabled ? shown : MAX_QUANTITY} onChange={(next) => steps.add(next - shown)} />
      {correcting && (
        <>
          <CorrectValue character={holder} name={t('inv.quantityOf', { name })} field={{ field: 'itemQuantity', instance: id }} current={item.quantity} min={1} max={MAX_QUANTITY} send={send} disabled={disabled} />
          <CorrectValue character={holder} name={t('inv.chargesOf', { name })} field={{ field: 'itemCharges', instance: id }} current={item.charges} min={0} max={1_000} send={send} disabled={disabled} />
        </>
      )}
      {worn && attunement(item.entry) && (
        <Btn size="sm" variant="outline" className="min-h-11" disabled={disabled} onClick={() => act(item.attuned ? 'unattune' : 'attune')}>
          {t(item.attuned ? 'inv.unattune' : 'inv.attune')}
        </Btn>
      )}
      {isDm && item.shownAs !== null && (
        <Btn size="sm" variant="accent" className="min-h-11" disabled={disabled} onClick={() => send('identifyItem', { ...whose, instance: id })}>
          {t('inv.identify')}
        </Btn>
      )}
      {wears ? give : wear}
      <ConfirmButton className="min-h-11 text-error" disabled={disabled} label={t('inv.removeAll')} question={t('inv.confirmRemove', { name: item.quantity > 1 ? `${name} ×${item.quantity}` : name })} onConfirm={() => {
        steps.clear();
        act('removeItem', { quantity: item.quantity });
      }} />
    </>
  );
  return (
    <li className="rounded-md border border-border py-1.5 pr-2 pl-3">
      <div className="flex min-h-11 items-center gap-2">
        {!wide || text ? (
          <button type="button" className="-ml-1 flex min-h-11 min-w-0 flex-1 items-center gap-2 border-0 bg-transparent p-0 text-left text-base font-medium text-foreground" aria-expanded={opened} onClick={() => setAsked(!opened)}>
            <ChevronRight className={cn('size-5 shrink-0 text-muted-foreground transition-transform', opened && 'rotate-90')} aria-hidden />
            {title}
          </button>
        ) : (
          <div className="min-w-0 flex-1 font-medium">{title}</div>
        )}
        {send && wide && others}
        {send && (wears ? wear : give)}
      </div>
      {opened && text && <RichText text={text} className="mt-1 mb-2 text-sm text-muted-foreground" />}
      {send && !wide && opened && <div className="mt-1.5 mb-1 flex flex-wrap items-center gap-2">{others}</div>}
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
