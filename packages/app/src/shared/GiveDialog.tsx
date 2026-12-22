// Who receives an item or coins: a character of the party, or its stash.
import { useState } from 'react';
import { useI18n } from '../i18n/index.ts';
import { Btn, Overlay, Stepper } from '../ui/kit.tsx';

/** How `from` and `to` name the party's stash. */
export const STASH = 'stash';

export interface Recipient {
  readonly id: string
  readonly name: string
}

/** Everyone `from` can give to: the stash first, then the characters. */
export function useRecipients(party: readonly Recipient[], from: string): readonly Recipient[] {
  const { t } = useI18n();
  return [{ id: STASH, name: t('stash.name') }, ...party].filter((r) => r.id !== from);
}

/** With `max` over 1, how many of them is asked too. */
export function GiveDialog({ title, recipients, max = 1, onGive, onClose }: {
  readonly title: string
  readonly recipients: readonly Recipient[]
  readonly max?: number
  readonly onGive: (to: string, quantity: number) => void
  readonly onClose: () => void
}) {
  const { t } = useI18n();
  const [picked, setPicked] = useState('');
  const [quantity, setQuantity] = useState(1);
  // Who left the party while the dialog was open is not given to.
  const to = recipients.find((r) => r.id === picked)?.id ?? recipients[0]?.id;
  const count = Math.min(quantity, max);
  return (
    <Overlay open onClose={onClose} title={title}>
      <div className="mx-auto flex max-w-md flex-col gap-4">
        <label className="m-0">
          {t('inv.giveTo')}
          <select value={to} onChange={(e) => setPicked(e.target.value)}>
            {recipients.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
        {max > 1 && (
          <div className="flex items-center justify-between gap-3">
            <span>{t('inv.quantity')}</span>
            <Stepper label={t('inv.quantity')} value={count} min={1} max={max} onChange={setQuantity} />
          </div>
        )}
        <Btn
          variant="primary"
          disabled={to === undefined}
          onClick={() => {
            if (to !== undefined) onGive(to, count);
            onClose();
          }}
        >
          {t('inv.give')}
        </Btn>
      </div>
    </Overlay>
  );
}
