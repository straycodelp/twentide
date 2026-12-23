// What the service is told by its environment.
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { NO_LIMITS, readConfig } from '../../src/service/index.ts';

const env = { TWENTIDE_DATA: 'data', TWENTIDE_KEY_FILE: 'secrets/keys', TWENTIDE_ORIGIN: 'https://play.example/' };

it('reads where things are, and listens on this machine alone unless told', () => {
  expect(readConfig(env)).toEqual({ dir: resolve('data'), keyFile: resolve('secrets/keys'), origin: 'https://play.example', address: '127.0.0.1', port: 8788, proxies: [], registration: 'invite', plan: NO_LIMITS });
  expect(readConfig({ ...env, TWENTIDE_LISTEN: '[::]:80', TWENTIDE_PROXIES: '127.0.0.1, 172.16.0.0/12' })).toMatchObject({ address: '::', port: 80, proxies: ['127.0.0.1', '172.16.0.0/12'] });
  expect(readConfig({ ...env, TWENTIDE_ORIGIN: 'http://127.0.0.1:8788' }).origin).toBe('http://127.0.0.1:8788');
});

it('names what is missing or wrong', () => {
  for (const name of Object.keys(env)) expect(() => readConfig({ ...env, [name]: ' ' })).toThrow(`${name} is not set`);
  for (const origin of ['play.example', 'http://play.example', 'https://play.example/app']) expect(() => readConfig({ ...env, TWENTIDE_ORIGIN: origin }), origin).toThrow('TWENTIDE_ORIGIN');
  for (const listen of ['8788', 'localhost:8788', '127.0.0.1:99999']) expect(() => readConfig({ ...env, TWENTIDE_LISTEN: listen }), listen).toThrow('TWENTIDE_LISTEN');
  expect(() => readConfig({ ...env, TWENTIDE_PROXIES: 'caddy' })).toThrow('TWENTIDE_PROXIES');
  expect(() => readConfig({ ...env, TWENTIDE_REGISTRATION: 'all' })).toThrow('TWENTIDE_REGISTRATION');
  expect(() => readConfig({ ...env, TWENTIDE_KEY_FILE: join('data', 'keys') })).toThrow('must be outside');
});
