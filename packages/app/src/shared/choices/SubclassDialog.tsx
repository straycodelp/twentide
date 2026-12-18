// The subclass a class is due. It is a correction of the class, so a player's pick waits for the DM.
import { useState } from 'react';
import { useI18n } from '../../i18n/index.ts';
import { Btn } from '../../ui/kit.tsx';
import { useContent } from '../content-context.ts';
import { useRepairMode } from '../repair-context.ts';
import { OptionList } from './OptionList.tsx';

export function SubclassDialog({ cls, disabled, onPick }: { readonly cls: string, readonly disabled?: boolean | undefined, readonly onPick: (subclass: string) => void }) {
  const { t, locale } = useI18n();
  const { idsOfKind, parentOf, nameOf, descOf } = useContent();
  const mode = useRepairMode();
  const [picked, setPicked] = useState<string | null>(null);
  const options = idsOfKind('subclass')
    .filter((id) => parentOf(id) === cls)
    .map((id) => ({ value: id, label: nameOf(id, locale), desc: descOf(id, locale) }));
  return (
    <div className="flex flex-col gap-4">
      <OptionList name={cls} options={options} picked={picked === null ? [] : [picked]} choose={1} onToggle={setPicked} />
      <Btn variant="primary" className="sticky bottom-0 self-end" disabled={disabled || picked === null} onClick={() => picked !== null && onPick(picked)}>
        {t(mode === 'ask' ? 'choose.ask' : 'common.save')}
      </Btn>
    </div>
  );
}
