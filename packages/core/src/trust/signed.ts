// The envelope every trust object shares.
import { signedBodyDomain, labelled } from '../crypto/domains.ts';
import { sign, signingKeyFromSeed, verify, type SigningKeyPair } from '../crypto/ed25519.ts';
import { fromBase64Url, toBase64Url } from '../encoding/base64url.ts';
import { canonicalBytes } from '../encoding/json.ts';
import { assertIntegerJson } from '../log/integers.ts';
import type { Signed } from './types.ts';

const message = (body: { readonly kind: string }): Uint8Array => labelled(signedBodyDomain(body.kind), canonicalBytes(body));

export function signObject<B extends { readonly kind: string }>(body: B, key: SigningKeyPair | { readonly secretKey: Uint8Array }): Signed<B> {
  assertIntegerJson(body, body.kind);
  const pair = 'publicKey' in key ? key : signingKeyFromSeed(key.secretKey);
  return { body, by: toBase64Url(pair.publicKey), sig: toBase64Url(sign(message(body), pair.secretKey)) };
}

/** True when `object` is signed by `object.by` under the label of its kind; never throws. */
export function verifySigned(object: Signed<{ readonly kind: string }>): boolean {
  try {
    assertIntegerJson(object.body, 'body');
    return verify(fromBase64Url(object.sig), message(object.body), fromBase64Url(object.by));
  } catch {
    return false;
  }
}
