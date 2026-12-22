// New loot, found by name. The DM may hand it over as something else, until it is identified.
import { Plus, Search } from 'lucide-react';
import { useState } from 'react';
import { itemId } from '../ids.ts';
import { useI18n } from '../i18n/index.ts';
import { Btn, Overlay } from '../ui/kit.tsx';
import { useContent } from './content-context.ts';
import { EntryPicker } from './EntryPicker.tsx';
import { typed, type Send } from './Play.tsx';

export const MAX_QUANTITY = 10_000;
const SHOWN_MATCHES = 30;

interface Props {
  /** The holder as a command's arguments name it. */
  readonly whose: Record<string, unknown>
  readonly isDm: boolean
  readonly send: Send
  readonly disabled?: boolean | undefined
}

export function AddItem({ disabled, ...props }: Props) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Btn size="sm" variant="outline" disabled={disabled} onClick={() => setOpen(true)}>
        <Plus className="size-4" aria-hidden /> {t('inv.add')}
      </Btn>
      <Overlay open={open} onClose={() => setOpen(false)} title={t('inv.add')}>
        <Finder {...props} onAdded={() => setOpen(false)} />
      </Overlay>
    </>
  );
}

function Finder({ whose, isDm, send, onAdded }: Omit<Props, 'disabled'> & { readonly onAdded: () => void }) {
  const { t, locale } = useI18n();
  const { idsOfKind, nameOf } = useContent();
  const [query, setQuery] = useState('');
  const [count, setCount] = useState('1');
  const [looks, setLooks] = useState('');
  const words = query.trim().toLocaleLowerCase(locale);
  const matches = words.length < 2 ? [] : idsOfKind('item').filter((id) => nameOf(id, locale).toLocaleLowerCase(locale).includes(words)).slice(0, SHOWN_MATCHES);
  const quantity = typed(count, 1, MAX_QUANTITY);
  const add = (item: string): void => {
    send('addItem', { ...whose, id: itemId(), item, quantity, ...(looks !== '' && { shownAs: looks }) });
    onAdded();
  };
  return (
    <div className="mx-auto flex max-w-md flex-col gap-3">
      {isDm && (
        <div className="flex flex-col gap-2 border-b border-border pb-3">
          <EntryPicker kinds={['item']} value={looks} onChange={setLooks} label={t('inv.looksLikeSearch')} />
        </div>
      )}
      <div className="flex gap-2">
        <label className="m-0 flex h-12 min-w-0 flex-1 flex-row items-center gap-2 rounded-md border border-border bg-background px-3 focus-within:ring-2 focus-within:ring-ring">
          <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <input type="search" autoFocus value={query} placeholder={t('inv.search')} aria-label={t('inv.search')} onChange={(e) => setQuery(e.target.value)} className="h-full min-w-0 flex-1 rounded-none border-0 bg-transparent p-0 outline-none focus-visible:shadow-none" />
        </label>
        <input className="h-11 w-20 min-w-0 rounded-md border border-border bg-background px-3 text-foreground" type="number" inputMode="numeric" min={1} aria-label={t('inv.quantity')} value={count} onChange={(e) => setCount(e.target.value)} />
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
  );
}
