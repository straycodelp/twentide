import { newId, toBase64Url } from '@twentide/core';

const random = (length: number): Uint8Array => crypto.getRandomValues(new Uint8Array(length));

export const characterId = (): string => newId('chr', random(16));
export const itemId = (): string => newId('itm', random(16));
/** A person's key: 16 random bytes, base64url. */
export const personId = (): string => toBase64Url(random(16));
export const effectId = (): string => newId('eff', random(16));
export const concentrationId = (): string => newId('con', random(16));
export const combatId = (): string => newId('cmb', random(16));
export const encounterId = (): string => newId('enc', random(16));
export const noteId = (): string => newId('note', random(16));
export const combatantId = (): string => newId('cbt', random(16));
