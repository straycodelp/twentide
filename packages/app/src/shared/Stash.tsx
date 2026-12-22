// The party's stash: items and coins nobody carries, for everyone at the table to see.
import type { Character } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { Panel, SectionTitle } from '../ui/kit.tsx';
import { AddItem } from './AddItem.tsx';
import { CoinPurse } from './CoinPurse.tsx';
import { STASH, type Recipient } from './GiveDialog.tsx';
import { ItemList } from './ItemList.tsx';
import type { Send } from './Play.tsx';

const WHOSE = { stash: true };

export function Stash({ stash, party, send, disabled, isDm = false }: {
  readonly stash: Pick<Character, 'inventory' | 'coins'>
  readonly party: readonly Recipient[]
  readonly send: Send
  readonly disabled?: boolean | undefined
  readonly isDm?: boolean
}) {
  const { t } = useI18n();
  const holder = { holder: STASH, whose: WHOSE, party, send, disabled };
  return (
    <Panel className="flex flex-col gap-4 p-4">
      <SectionTitle action={<AddItem whose={WHOSE} isDm={isDm} send={send} disabled={disabled} />}>{t('stash.name')}</SectionTitle>
      <CoinPurse {...holder} coins={stash.coins} />
      <ItemList {...holder} inventory={stash.inventory} empty={t('stash.empty')} isDm={isDm} />
    </Panel>
  );
}
