// What the service is told by its environment.
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { NO_LIMITS, readConfig } from '../../src/service/index.ts';

const env = { TWENTIDE_DATA: 'data', TWENTIDE_KEY_FILE: 'secrets/keys', TWENTIDE_ORIGIN: 'https://play.example/' };
const toConsole = { ...env, TWENTIDE_MAIL: 'console' };
const smtp = { TWENTIDE_MAIL: 'smtp', TWENTIDE_SMTP_HOST: 'smtp.example', TWENTIDE_SMTP_USER: 'user', TWENTIDE_SMTP_PASSWORD_FILE: 'secrets/smtp', TWENTIDE_MAIL_FROM: 'noreply@play.example' };

it('reads where things are, and listens on this machine alone unless told', () => {
  expect(readConfig(toConsole)).toEqual({ dir: resolve('data'), keyFile: resolve('secrets/keys'), origin: 'https://play.example', address: '127.0.0.1', port: 8788, proxies: [], clientHeader: 'x-forwarded-for', registration: 'invite', plan: NO_LIMITS, smtp: null, open: null, emailsPerDay: null, diskFreeMb: null, backupTo: null, openPerAccount: null, healthSecretFile: null });
  expect(readConfig({ ...toConsole, TWENTIDE_LISTEN: '[::]:80', TWENTIDE_PROXIES: '127.0.0.1, 172.16.0.0/12' })).toMatchObject({ address: '::', port: 80, proxies: ['127.0.0.1', '172.16.0.0/12'] });
  expect(readConfig({ ...toConsole, TWENTIDE_CLIENT_HEADER: 'CF-Connecting-IP' }).clientHeader).toBe('cf-connecting-ip');
  expect(readConfig({ ...env, TWENTIDE_ORIGIN: 'http://127.0.0.1:8788' }).origin).toBe('http://127.0.0.1:8788');
});

it('names what is missing or wrong', () => {
  for (const name of Object.keys(env)) expect(() => readConfig({ ...env, [name]: ' ' })).toThrow(`${name} is not set`);
  for (const origin of ['play.example', 'http://play.example', 'https://play.example/app']) expect(() => readConfig({ ...env, TWENTIDE_ORIGIN: origin }), origin).toThrow('TWENTIDE_ORIGIN');
  for (const listen of ['8788', 'localhost:8788', '127.0.0.1:99999']) expect(() => readConfig({ ...env, TWENTIDE_LISTEN: listen }), listen).toThrow('TWENTIDE_LISTEN');
  expect(() => readConfig({ ...env, TWENTIDE_PROXIES: 'caddy' })).toThrow('TWENTIDE_PROXIES');
  expect(() => readConfig({ ...toConsole, TWENTIDE_CLIENT_HEADER: 'x-real-ip' })).toThrow('TWENTIDE_CLIENT_HEADER');
  expect(() => readConfig({ ...env, TWENTIDE_REGISTRATION: 'all' })).toThrow('TWENTIDE_REGISTRATION');
  expect(() => readConfig({ ...env, TWENTIDE_KEY_FILE: join('data', 'keys') })).toThrow('must be outside');
});

it('wants to be told how emails go out, wholly, unless it is on this machine', () => {
  expect(readConfig({ ...env, ...smtp }).smtp).toEqual({ host: 'smtp.example', port: 587, user: 'user', passwordFile: resolve('secrets/smtp'), from: 'noreply@play.example' });
  expect(readConfig({ ...env, ...smtp, TWENTIDE_SMTP_PORT: '465' }).smtp?.port).toBe(465);
  expect(() => readConfig(env)).toThrow('TWENTIDE_MAIL');
  for (const name of Object.keys(smtp).slice(1)) expect(() => readConfig({ ...env, ...smtp, [name]: '' }), name).toThrow(`${name} is not set`);
  for (const port of ['0', 'x', '70000']) expect(() => readConfig({ ...env, ...smtp, TWENTIDE_SMTP_PORT: port }), port).toThrow('TWENTIDE_SMTP_PORT');
  expect(() => readConfig({ ...env, ...smtp, TWENTIDE_MAIL_FROM: 'Twentide' })).toThrow('TWENTIDE_MAIL_FROM');
});

it('reads how many campaigns may be open, how many emails go out, when the disk is low, and whose key opens the backups', () => {
  expect(readConfig({ ...toConsole, TWENTIDE_OPEN: '20', TWENTIDE_EMAILS_PER_DAY: '2000', TWENTIDE_DISK_FREE_MB: '500', TWENTIDE_BACKUP_TO: 'age1abc' })).toMatchObject({ open: 20, emailsPerDay: 2000, diskFreeMb: 500, backupTo: 'age1abc' });
  for (const open of ['0', '-1', '1.5', '1001', 'x']) expect(() => readConfig({ ...toConsole, TWENTIDE_OPEN: open }), open).toThrow('TWENTIDE_OPEN');
  for (const emails of ['0', '-1', '1.5', '1000001', 'x']) expect(() => readConfig({ ...toConsole, TWENTIDE_EMAILS_PER_DAY: emails }), emails).toThrow('TWENTIDE_EMAILS_PER_DAY');
  for (const free of ['0', '5GB', '10000000']) expect(() => readConfig({ ...toConsole, TWENTIDE_DISK_FREE_MB: free }), free).toThrow('TWENTIDE_DISK_FREE_MB');
  expect(readConfig({ ...toConsole, TWENTIDE_OPEN_PER_ACCOUNT: '5', TWENTIDE_HEALTH_SECRET_FILE: 'secrets/health' })).toMatchObject({ openPerAccount: 5, healthSecretFile: resolve('secrets/health') });
  for (const open of ['0', '1001', 'x']) expect(() => readConfig({ ...toConsole, TWENTIDE_OPEN_PER_ACCOUNT: open }), open).toThrow('TWENTIDE_OPEN_PER_ACCOUNT');
  // Written with nothing after it, as an environment file may have it.
  expect(readConfig({ ...toConsole, TWENTIDE_OPEN: '', TWENTIDE_EMAILS_PER_DAY: ' ' })).toMatchObject({ open: null, emailsPerDay: null });
  // The private key put there by mistake is refused, and not repeated.
  expect(() => readConfig({ ...toConsole, TWENTIDE_BACKUP_TO: 'AGE-SECRET-KEY-1X' })).toThrow(/^TWENTIDE_BACKUP_TO is not a public key such as age1\.\.\.$/);
});
