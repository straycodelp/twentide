// The invitation in the address: `#j=<base64url of the QR's payload>`.
import * as v from 'valibot';
import { fromBase64Url, utf8Decode } from '@twentide/core';

const base64url = v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]+$/), v.maxLength(100));

const payloadSchema = v.object({
  v: v.literal(1),
  table: base64url,
  secret: base64url,
  campaign: v.object({ id: v.pipe(v.string(), v.regex(/^cmp_[a-z2-7]{26}$/)), name: v.pipe(v.string(), v.maxLength(200)) }),
});

export type Invitation = v.InferOutput<typeof payloadSchema>;

export type ParsedHash = { readonly kind: 'none' } | { readonly kind: 'bad' } | { readonly kind: 'ok', readonly invitation: Invitation };

export function parseHash(hash: string): ParsedHash {
  if (!hash.startsWith('#j=')) return { kind: 'none' };
  try {
    const parsed = v.safeParse(payloadSchema, JSON.parse(utf8Decode(fromBase64Url(hash.slice(3)))));
    return parsed.success ? { kind: 'ok', invitation: parsed.output } : { kind: 'bad' };
  } catch {
    return { kind: 'bad' };
  }
}
