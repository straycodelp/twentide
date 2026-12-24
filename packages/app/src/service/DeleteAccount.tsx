// Asking to delete the account. It goes with the characters of others, so the address is typed to confirm it.
import { useState } from 'react';
import { useI18n } from '../i18n/index.ts';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import { Panel, PanelHeader, Warning } from '../ui/kit.tsx';
import { askDeletion, type Account } from './api.ts';
import { useAttempt } from './useAttempt.ts';

export function DeleteAccount({ email, campaigns, onChanged }: Pick<Account, 'email' | 'campaigns'> & { readonly onChanged: () => Promise<void> }) {
  const { t, locale } = useI18n();
  const [typed, setTyped] = useState('');
  const { busy, problem, attempt } = useAttempt();
  const names = new Intl.ListFormat(locale).format(campaigns.map((c) => c.name));
  return (
    <Panel>
      <PanelHeader title={t('web.delete.title')} />
      <div className="flex flex-col items-start gap-3 p-4">
        <p className="m-0 text-sm text-muted-foreground">{t('web.delete.hint')}</p>
        {problem && <Warning>{t(`web.problem.${problem}`)}</Warning>}
        <ConfirmButton
          label={t('web.delete.title')}
          question={t('web.delete.question')}
          disabled={busy}
          blocked={typed.trim().toLowerCase() !== email}
          onAsk={() => setTyped('')}
          onConfirm={() => void attempt(async () => askDeletion(typed, locale).then(onChanged))}
          details={
            <>
              {names !== '' && <Warning>{t('web.delete.campaigns', { names })}</Warning>}
              <label className="m-0 flex flex-col gap-1 wrap-break-word">
                {t('web.delete.type', { email })}
                {/* The button that confirms waits for this, and cannot take the focus. */}
                <input ref={(input) => input?.setAttribute('autofocus', '')} type="email" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
              </label>
            </>
          }
        />
      </div>
    </Panel>
  );
}
