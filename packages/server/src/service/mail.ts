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

/** What tells an account that it is going to be deleted. */
export interface DeletionMail {
  readonly email: string
  /** When it goes. */
  readonly due: number
  /** The page of the account, where it can be kept. */
  readonly page: string
  readonly language: Language
  /** It was told before, and the time is near. */
  readonly reminder: boolean
}

export type DeletionMailer = (mail: DeletionMail) => Promise<void>;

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
  readonly sendDeletion: DeletionMailer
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

const DELETION_TEXTS: Readonly<Record<Language, (day: string, page: string) => { readonly subject: string, readonly text: string }>> = {
  en: (day, page) => ({
    subject: `Your Twentide account will be deleted on ${day}`,
    text: `You asked to delete your Twentide account. On ${day} it goes for good, with the campaigns you are the DM of and the characters in them.

Until then everything works as before, and you can still save a backup of your campaigns.

If you change your mind, or did not ask for this, sign in and choose "Keep the account":

${page}
`,
  }),
  it: (day, page) => ({
    subject: `Il tuo account Twentide verrà eliminato il ${day}`,
    text: `Hai chiesto di eliminare il tuo account Twentide. Il ${day} sparirà per sempre, insieme alle campagne di cui sei il DM e ai loro personaggi.

Fino ad allora tutto funziona come prima, e puoi ancora salvare un backup delle tue campagne.

Se cambi idea, o se non l’hai chiesto tu, accedi e scegli “Tieni l’account”:

${page}
`,
  }),
};

const REMINDER: Readonly<Record<Language, string>> = { en: 'Reminder: ', it: 'Promemoria: ' };

export function deletionText({ due, page, language, reminder }: DeletionMail): { readonly subject: string, readonly text: string } {
  const { subject, text } = DELETION_TEXTS[language](new Date(due).toLocaleDateString(language === 'it' ? 'it-IT' : 'en-GB', { dateStyle: 'long', timeZone: 'UTC' }), page);
  return { subject: reminder ? `${REMINDER[language]}${subject.charAt(0).toLowerCase()}${subject.slice(1)}` : subject, text };
}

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
    sendDeletion: (mail) => send(mail.email, deletionText(mail)),
    trial: (email) => send(email, { subject: 'Twentide: a trial email', text: 'Emails from this service arrive.\n' }),
    check: () => tried(transport.verify()),
    works: () => works,
  };
}
