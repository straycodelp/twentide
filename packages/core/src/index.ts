// Public API of @twentide/core.
export { EncodingError, type EncodingErrorCode } from './errors.ts';
export { utf8Decode, utf8Encode } from './encoding/utf8.ts';
export { fromBase64Url, toBase64Url } from './encoding/base64url.ts';
export { assertJson, canonicalBytes, canonicalJson, MAX_JSON_DEPTH, type Json } from './encoding/json.ts';
export { hashJson, sha256 } from './crypto/hash.ts';
export {
  isValidPublicKey,
  PUBLIC_KEY_LENGTH,
  SEED_LENGTH,
  sign,
  SIGNATURE_LENGTH,
  signingKeyFromSeed,
  verify,
  type SigningKeyPair,
} from './crypto/ed25519.ts';
