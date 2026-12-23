import { expect, it } from 'vitest';
import { pageTitle } from '../src/shared/useTitle.ts';

it('puts what the page is before the name of the app', () => {
  expect(pageTitle('La Rocca')).toBe('La Rocca · Twentide');
});

it('is the name of the app alone while there is nothing to say', () => {
  expect(pageTitle(undefined)).toBe('Twentide');
  expect(pageTitle('')).toBe('Twentide');
});
