// Command nonces for tests: 16 bytes, the number `n` in the last four, so each test's ids stay readable.
import { toBase64Url } from '../src/index.ts';

export function nonceOf(n: number): string {
  const bytes = new Uint8Array(16);
  new DataView(bytes.buffer).setUint32(12, n);
  return toBase64Url(bytes);
}
