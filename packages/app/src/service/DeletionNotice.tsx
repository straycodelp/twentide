// The account is going to be deleted: until when it can be kept, and keeping it.
import { useI18n } from '../i18n/index.ts';
import { Btn, Warning } from '../ui/kit.tsx';
import { keepAccount } from './api.ts';
import { useAttempt } from './useAttempt.ts';

export function DeletionNotice({ due, onChanged }: { readonly due: number | null, readonly onChanged: () => Promise<void> }) {
  const { t, locale } = useI18n();
  const { busy, problem, attempt } = useAttempt();
  if (due === null) return null;
  return (
    <div className="flex flex-col items-start gap-2">
      <Warning className="self-stretch">{t('web.delete.due', { date: new Date(due).toLocaleDateString(locale, { dateStyle: 'long' }) })}</Warning>
      <Btn variant="primary" disabled={busy} onClick={() => void attempt(async () => keepAccount().then(onChanged))}>
        {t('web.delete.keep')}
      </Btn>
      {problem && <Warning>{t(`web.problem.${problem}`)}</Warning>}
    </div>
  );
}
