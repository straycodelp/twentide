// Signing in: an email with a code, typed where it was asked for, and a link that any browser may confirm.
import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../i18n/index.ts';
import { LanguagePicker } from '../shared/LanguagePicker.tsx';
import { CAMPAIGNS_PAGE, SIGN_IN_PAGE } from '../route.ts';
import { useTitle } from '../shared/useTitle.ts';
import { Gate } from '../ui/gate.tsx';
import { Btn, Warning } from '../ui/kit.tsx';
import { signInWithCode, signInWithLink, startSignIn, whoseLink } from './api.ts';
import { useAttempt } from './useAttempt.ts';

const enter = (): void => location.replace(CAMPAIGNS_PAGE);

/** The token of the email's link, taken out of the address bar and the history. */
function takeToken(): string | null {
  const token = new URLSearchParams(location.hash.slice(1)).get('t');
  if (token !== null) history.replaceState(null, '', location.pathname);
  return token;
}

/** The token is read once, before anything draws: a second reading would find the address already clean. */
const linkToken = location.pathname === SIGN_IN_PAGE ? takeToken() : null;

export function SignIn() {
  const { t } = useI18n();
  const [token, setToken] = useState(linkToken);
  useTitle(t('web.signIn.title'));
  return token === null ? <ByEmail /> : <ByLink token={token} onAskNew={() => setToken(null)} />;
}

function ByLink({ token, onAskNew }: { readonly token: string, readonly onAskNew: () => void }) {
  const { t } = useI18n();
  const { busy, problem, attempt } = useAttempt();
  const [email, setEmail] = useState<string | null>(null);
  // Said before confirming: a link sent by somebody else would open their account here.
  const load = useCallback(() => attempt(async () => setEmail(await whoseLink(token))), [attempt, token]);
  useEffect(() => void load(), [load]);
  return (
    <Gate title={t('web.signIn.title')}>
      <LanguagePicker />
      {problem === 'wrong' && <Warning className="text-left">{t('web.signIn.linkOver')}</Warning>}
      {problem !== 'wrong' && email !== null && (
        <>
          <p>{t('web.signIn.confirm')}</p>
          <p className="font-medium break-all">{email}</p>
        </>
      )}
      {problem && problem !== 'wrong' && <Warning className="text-left">{t(`web.problem.${problem}`)}</Warning>}
      {problem === 'wrong' ? (
        <Btn variant="primary" onClick={onAskNew}>
          {t('web.signIn.askNew')}
        </Btn>
      ) : (
        // Opening the link signs nobody in: a mail program that looks at it would use it up.
        <Btn variant="primary" disabled={busy} onClick={() => void (email === null ? load() : attempt(async () => signInWithLink(token).then(enter)))}>
          {t(email === null ? 'common.retry' : 'web.signIn.confirmButton')}
        </Btn>
      )}
    </Gate>
  );
}

function ByEmail() {
  const { t, locale } = useI18n();
  const [email, setEmail] = useState('');
  const [request, setRequest] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const { busy, problem, attempt, clear } = useAttempt();

  if (request === null) {
    return (
      <Gate title={t('web.signIn.title')} onSubmit={() => void attempt(async () => setRequest((await startSignIn(email, locale)).request))}>
        <div className="flex justify-center">
          <LanguagePicker />
        </div>
        <p className="text-muted-foreground">{t('web.signIn.hint')}</p>
        <label>
          {t('web.signIn.email')}
          <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
        </label>
        {problem && <Warning className="text-left">{t(`web.problem.${problem}`)}</Warning>}
        <Btn type="submit" variant="primary" disabled={busy || !email.trim()}>
          {t('web.signIn.send')}
        </Btn>
      </Gate>
    );
  }
  return (
    <Gate title={t('web.signIn.title')} onSubmit={() => void attempt(async () => signInWithCode(request, code.trim()).then(enter))}>
      <p>{t('web.signIn.sent', { email: email.trim() })}</p>
      <label>
        {t('web.signIn.code')}
        <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} autoFocus />
      </label>
      {problem && <Warning className="text-left">{t(`web.problem.${problem}`)}</Warning>}
      <Btn type="submit" variant="primary" disabled={busy || !code.trim()}>
        {t('web.signIn.enter')}
      </Btn>
      <Btn
        variant="ghost"
        onClick={() => {
          setRequest(null);
          setCode('');
          clear();
        }}
      >
        {t('web.signIn.again')}
      </Btn>
    </Gate>
  );
}
