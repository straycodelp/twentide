// The invitation to a campaign of a server: a link that lasts, to send to the players.
import { useState } from 'react';
import { Copy } from 'lucide-react';
import { useI18n, type MessageKey } from '../i18n/index.ts';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import { Btn, Panel, Warning } from '../ui/kit.tsx';
import { QrImage } from './QrImage.tsx';

export function InviteLink({ url, onRenew }: { readonly url: string | undefined, readonly onRenew: () => Promise<void> }) {
  const { t } = useI18n();
  // Which link was copied: a new one was not.
  const [copied, setCopied] = useState<string | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  if (!url) return <Warning>{t('web.link.missing')}</Warning>;
  const copy = async (): Promise<void> => {
    setError(null);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(url);
    } catch (failure) {
      console.warn(failure);
      setError('web.link.copyFailed');
    }
  };
  const renew = (): void => {
    setError(null);
    void onRenew().catch((failure: unknown) => {
      console.warn(failure);
      setError('web.problem.failed');
    });
  };
  return (
    <Panel className="flex flex-col items-center gap-3 p-5">
      <h3 className="m-0 font-serif text-lg font-semibold">{t('web.link.title')}</h3>
      <p className="m-0 max-w-xs text-center text-sm text-muted-foreground">{t('web.link.hint')}</p>
      <QrImage url={url} />
      <input className="w-full min-w-0 font-mono text-sm" readOnly value={url} aria-label={t('web.link.label')} onFocus={(e) => e.target.select()} />
      {error && <Warning>{t(error)}</Warning>}
      <div className="flex flex-wrap justify-center gap-2">
        <Btn variant="primary" onClick={() => void copy()}>
          <Copy className="size-4" aria-hidden />
          {t(copied === url ? 'web.link.copied' : 'web.link.copy')}
        </Btn>
        <ConfirmButton size="md" label={t('web.link.renew')} question={t('web.link.renewConfirm')} onConfirm={renew} />
      </div>
    </Panel>
  );
}
