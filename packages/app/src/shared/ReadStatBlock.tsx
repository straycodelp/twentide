// The button that opens a manual's monster to read, where one is being chosen.
import { useState } from 'react';
import { BookOpen } from 'lucide-react';
import { useI18n } from '../i18n/index.ts';
import { Btn, Overlay } from '../ui/kit.tsx';
import { useContent } from './content-context.ts';
import { StatBlock } from './StatBlock.tsx';

export function ReadStatBlock({ id }: { readonly id: string }) {
  const { t, locale } = useI18n();
  const { nameOf } = useContent();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Btn size="sm" variant="ghost" className="min-h-11 self-start" onClick={() => setOpen(true)}>
        <BookOpen className="size-4" aria-hidden /> {t('stat.read')}
      </Btn>
      <Overlay open={open} onClose={() => setOpen(false)} title={nameOf(id, locale)} reading>
        <StatBlock id={id} />
      </Overlay>
    </>
  );
}
