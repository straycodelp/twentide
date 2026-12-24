// Emails over SMTP, against a server of the test's that speaks enough of it.
import { createServer, type Server, type Socket } from 'node:net';
import type { AddressInfo } from 'node:net';
import { afterEach, expect, it } from 'vitest';
import { deletionText, mailFailure, signInText, smtpPost } from '../../src/service/index.ts';

const mail = { email: 'sam@example.com', code: '123456', link: 'https://play.example/sign-in#t=abc', language: 'en' } as const;
let server: Server | null = null;
const sockets = new Set<Socket>();

afterEach(async () => {
  for (const socket of sockets) socket.destroy();
  await new Promise((done) => (server ? server.close(done) : done(null)));
  server = null;
});

/** A server that offers `features`, and what it was told. */
async function serve(features: readonly string[]): Promise<{ readonly port: number, readonly heard: string[] }> {
  const heard: string[] = [];
  server = createServer((socket) => {
    sockets.add(socket);
    socket.on('error', () => {});
    socket.write('220 test\r\n');
    socket.on('data', (data) => {
      heard.push(String(data));
      socket.write(String(data).startsWith('EHLO') ? `250-test\r\n${features.map((f) => `250-${f}\r\n`).join('')}250 OK\r\n` : '502 no\r\n');
    });
  });
  await new Promise<void>((done) => server?.listen(0, '127.0.0.1', done));
  return { port: (server.address() as AddressInfo).port, heard };
}

it('says the code first, then the link, in the language of the page', () => {
  expect(signInText(mail).subject).toBe('123456 is your code for Twentide');
  for (const language of ['en', 'it'] as const) {
    const { subject, text } = signInText({ ...mail, language });
    expect(subject).toMatch(/^123456 /);
    expect(text.indexOf('123456')).toBeLessThan(text.indexOf(mail.link));
    expect(text).toContain('10 min');
  }
});

it('says when an account goes and where to keep it', () => {
  const asked = { email: mail.email, due: Date.UTC(2027, 0, 7, 12), page: 'https://play.example/account', reminder: false };
  expect(deletionText({ ...asked, language: 'en' }).subject).toContain('7 January 2027');
  expect(deletionText({ ...asked, language: 'it' }).subject).toContain('7 gennaio 2027');
  expect(deletionText({ ...asked, language: 'it', reminder: true }).subject).toBe('Promemoria: il tuo account Twentide verrà eliminato il 7 gennaio 2027');
  for (const language of ['en', 'it'] as const) expect(deletionText({ ...asked, language }).text).toContain(asked.page);
});

it('never gives the password to a server that does not encrypt', async () => {
  const { port, heard } = await serve(['AUTH PLAIN LOGIN']);
  const post = smtpPost({ host: '127.0.0.1', port, user: 'user', passwordFile: '', from: 'noreply@example.com' }, 'secret');
  expect(post.works()).toBeNull();
  await expect(post.send(mail)).rejects.toThrow();
  expect(post.works()).toBe(false);
  expect(heard.join('')).not.toMatch(/AUTH|secret|sam@/);
});

it('names a failure without the address', () => {
  expect(mailFailure(Object.assign(new Error('550 sam@example.com unknown'), { code: 'EENVELOPE', responseCode: 550 }))).toBe('EENVELOPE 550');
  expect(mailFailure('x')).toBe('failed');
});
