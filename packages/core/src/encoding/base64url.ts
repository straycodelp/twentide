// base64url without padding, via @scure/base. Decoding is strict: no padding, no other alphabet, no
// whitespace, and the unused bits of the last character must be zero, so one byte string has one encoding.
import { base64urlnopad } from '@scure/base';
import { EncodingError } from '../errors.ts';

export function toBase64Url(bytes: Uint8Array): string {
  return base64urlnopad.encode(bytes);
}

export function fromBase64Url(text: string): Uint8Array {
  let bytes: Uint8Array;
  try {
    bytes = base64urlnopad.decode(text);
  } catch (cause) {
    throw new EncodingError('bad-base64url', `not base64url: ${cause instanceof Error ? cause.message : String(cause)}`);
  }
  if (base64urlnopad.encode(bytes) !== text) throw new EncodingError('bad-base64url', 'not the canonical encoding');
  return bytes;
}
