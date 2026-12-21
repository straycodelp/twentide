// One choice the engine asks about: its options, and the picks saved as they stand, even when some are still open.
import { useState } from 'react';
import type { ChoiceSheet } from '@twentide/core';
import { useI18n } from '../../i18n/index.ts';
import { Btn } from '../../ui/kit.tsx';
import { OptionList } from './OptionList.tsx';
import { togglePick } from './picks.ts';
import { useOptionText } from './useOptionText.ts';

export function ChoiceDialog({ choice, disabled, onSave }: { readonly choice: ChoiceSheet, readonly disabled?: boolean | undefined, readonly onSave: (value: readonly string[] | null) => void }) {
  const { t } = useI18n();
  const text = useOptionText();
  const [picked, setPicked] = useState<readonly string[]>(choice.selected);
  const changed = picked.length !== choice.selected.length || picked.some((p) => !choice.selected.includes(p));
  const options = choice.options.filter((o) => !choice.held.includes(o.value)).map((o) => ({ value: o.value, ...text(o, choice.grants), unmet: !o.met }));
  const held = choice.options.filter((o) => choice.held.includes(o.value)).map((o) => text(o, choice.grants).label);
  return (
    <div className="flex flex-col gap-4">
      <OptionList name={choice.key} sorted={choice.options.every((o) => o.entry !== null)} options={options} held={held} picked={picked} choose={choice.choose} onToggle={(v) => setPicked(togglePick(picked, v, choice.choose))} />
      <Btn variant="primary" className="sticky bottom-0 self-end" disabled={disabled || !changed} onClick={() => onSave(picked.length > 0 ? picked : null)}>
        {t('common.save')}
      </Btn>
    </div>
  );
}
