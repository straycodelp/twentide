// The email that signs in: what it says, and sending it over SMTP.
import { createTransport } from 'nodemailer';
import { SIGN_IN_MS, type SignInSecrets } from './sign-in.ts';

/** The languages of the app. */
export type Language = 'en' | 'it';

/** What to send, in the language of the page it was asked from. `link` is the address to open. */
export interface SignInMail extends SignInSecrets {
  readonly language: Language
}

export type Mailer = (mail: SignInMail) => Promise<void>;

export interface SmtpSettings {
  readonly host: string
  readonly port: number
  readonly user: string
  /** The file of the password. */
  readonly passwordFile: string
  /** The address emails come from. */
  readonly from: string
}

/** An email server that takes emails for others, and whether the last try went well; null before the first. */
export interface Post {
  readonly send: Mailer
  /** Sends a trial email. */
  readonly trial: (email: string) => Promise<void>
  /** Signs in to the server and sends nothing. */
  readonly check: () => Promise<void>
  readonly works: () => boolean | null
}

/** The port where the connection is encrypted from its first byte; on the others it must become so before the password. */
const TLS_PORT = 465;
const WAIT_MS = 15_000;
const MINUTES = SIGN_IN_MS / 60_000;

const TEXTS: Readonly<Record<Language, (code: string, link: string) => { readonly subject: string, readonly text: string }>> = {
  en: (code, link) => ({
    subject: `${code} is your code for Twentide`,
    text: `To sign in to Twentide, type this code in the page where you asked for it:

${code}

Or open this link in the browser you want to sign in with:

${link}

The code and the link are good for ${MINUTES} minutes, and only once. If you did not ask for them, ignore this email.
`,
  }),
  it: (code, link) => ({
    subject: `${code} è il tuo codice per Twentide`,
    text: `Per accedere a Twentide, scrivi questo codice nella pagina in cui l’hai chiesto:

${code}

Oppure apri questo link nel browser con cui vuoi accedere:

${link}

Il codice e il link valgono ${MINUTES} minuti e si usano una volta sola. Se non li hai chiesti tu, ignora questa email.
`,
  }),
};

export const signInText = ({ code, link, language }: SignInMail): { readonly subject: string, readonly text: string } => TEXTS[language](code, link);

/** Whether the server refused this address alone, and would take others. */
const isOfAddress = (error: unknown): boolean => (error as { readonly code?: unknown } | null)?.code === 'EENVELOPE';

/** A word for what went wrong, without the address or what was sent. */
export function mailFailure(error: unknown): string {
  const { code, responseCode } = (error ?? {}) as { readonly code?: unknown, readonly responseCode?: unknown };
  return [typeof code === 'string' ? code : 'failed', ...(typeof responseCode === 'number' ? [responseCode] : [])].join(' ');
}

export function smtpPost({ host, port, user, from }: SmtpSettings, password: string): Post {
  const secure = port === TLS_PORT;
  const transport = createTransport({ host, port, secure, requireTLS: !secure, auth: { user, pass: password }, connectionTimeout: WAIT_MS, greetingTimeout: WAIT_MS, socketTimeout: WAIT_MS });
  let works: boolean | null = null;
  const tried = async (work: Promise<unknown>): Promise<void> => {
    try {
      await work;
      works = true;
    } catch (error) {
      if (!isOfAddress(error)) works = false;
      throw error;
    }
  };
  // Text alone: a provider that counts clicks rewrites the links of HTML.
  const send = (email: string, message: { readonly subject: string, readonly text: string }): Promise<void> =>
    tried(transport.sendMail({ from: { name: 'Twentide', address: from }, to: { name: '', address: email }, ...message }));
  return {
    send: (mail) => send(mail.email, signInText(mail)),
    trial: (email) => send(email, { subject: 'Twentide: a trial email', text: 'Emails from this service arrive.\n' }),
    check: () => tried(transport.verify()),
    works: () => works,
  };
}
