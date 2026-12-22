// What a character carries, with its coins; with `send`, the controls to change them.
import type { Character, DerivedSheet } from '@twentide/core';
import { useI18n } from '../i18n/index.ts';
import { cn } from '../ui/cn.ts';
import { badgeClass, SectionTitle } from '../ui/kit.tsx';
import { AddItem } from './AddItem.tsx';
import { CoinPurse } from './CoinPurse.tsx';
import { Explain } from './Explain.tsx';
import type { Recipient } from './GiveDialog.tsx';
import { ItemList } from './ItemList.tsx';
import type { Send } from './Play.tsx';

interface Props {
  readonly character: Character
  readonly sheet: DerivedSheet | null
  /** The characters an item or coins can be given to. */
  readonly party: readonly Recipient[]
  readonly isDm: boolean
  /** Given, a number can be corrected (by the DM) or asked to be (by a player). */
  readonly force?: Send | undefined
  readonly send?: Send | undefined
  readonly disabled?: boolean | undefined
}

export function Inventory({ character, sheet, party, isDm, force, send, disabled }: Props) {
  const attunement = sheet?.attunement ?? null;
  const { t } = useI18n();
  const holder = { holder: character.id, whose: { character: character.id }, party, send, disabled };
  return (
    <div className="flex flex-col gap-6">
      <section>
        <SectionTitle>{t('sheet.coins')}</SectionTitle>
        <CoinPurse {...holder} coins={character.coins} />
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
              {send && <AddItem whose={holder.whose} isDm={isDm} send={send} disabled={disabled} />}
            </div>
          }
        >
          {t('sheet.inventory')}
        </SectionTitle>
        <ItemList {...holder} inventory={character.inventory} empty={t('inv.empty')} isDm={isDm} worn correcting={force !== undefined} />
      </section>
    </div>
  );
}
