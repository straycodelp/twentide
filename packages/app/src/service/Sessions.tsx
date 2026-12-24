// The devices signed in to the account, and closing them.
import { useI18n } from '../i18n/index.ts';
import { ConfirmButton } from '../ui/ConfirmButton.tsx';
import { Badge, Panel, PanelHeader, Warning } from '../ui/kit.tsx';
import { closeOtherSessions, closeSession, type Session } from './api.ts';
import { deviceName } from './device-name.ts';
import { useAttempt } from './useAttempt.ts';

export function Sessions({ sessions, onChanged }: { readonly sessions: readonly Session[], readonly onChanged: () => Promise<void> }) {
  const { t, locale } = useI18n();
  const { busy, problem, attempt } = useAttempt();
  const nameOf = (s: Session): string => deviceName(s.device) || t('web.sessions.unknown');
  return (
    <Panel>
      <PanelHeader
        title={t('web.sessions.title')}
        action={
          sessions.length > 1 && (
            <ConfirmButton
              label={t('web.sessions.closeOthers')}
              question={t('web.sessions.closeOthersConfirm')}
              disabled={busy}
              onConfirm={() => void attempt(async () => closeOtherSessions().then(onChanged))}
            />
          )
        }
      />
      <div className="flex flex-col gap-2 p-4">
        <p className="m-0 text-sm text-muted-foreground">{t('web.sessions.hint')}</p>
        {problem && <Warning>{t(`web.problem.${problem}`)}</Warning>}
        <ul className="m-0 list-none p-0">
          {sessions.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-border py-3 last:border-b-0 last:pb-0">
              <span className="min-w-0">
                <span className="block font-medium wrap-break-word">{nameOf(s)}</span>
                <span className="block text-sm wrap-break-word text-muted-foreground">
                  {t(s.from === null ? 'web.sessions.signedIn' : 'web.sessions.signedInFrom', { date: new Date(s.created).toLocaleString(locale), address: s.from ?? '' })}
                </span>
                <span className="block text-sm text-muted-foreground">{t('web.sessions.used', { date: new Date(s.used).toLocaleString(locale) })}</span>
              </span>
              {s.current ? (
                <Badge tone="accent">{t('web.sessions.current')}</Badge>
              ) : (
                <ConfirmButton
                  label={t('web.sessions.close')}
                  question={t('web.sessions.closeConfirm', { device: nameOf(s) })}
                  disabled={busy}
                  onConfirm={() => void attempt(async () => closeSession(s.id).then(onChanged))}
                />
              )}
            </li>
          ))}
        </ul>
      </div>
    </Panel>
  );
}
