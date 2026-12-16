// The keys at rest on the DM's PC, sealed by the operating system through Electron's safeStorage: DPAPI for this
// Windows user, the Keychain on macOS, the desktop's secret service on Linux.
import { safeStorage } from 'electron';
import { fromBase64Url, toBase64Url } from '@twentide/core';
import type { KeySealer } from '@twentide/server';

/** Throws when the system offers no protection: the program does not keep keys in the clear. */
export async function systemSealer(): Promise<KeySealer> {
  if (!(await safeStorage.isAsyncEncryptionAvailable())) throw new Error('this system offers no protected storage for the program keys');
  if (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text') {
    throw new Error('no secret service (GNOME Keyring or KWallet) is running to protect the program keys');
  }
  return {
    kind: 'system',
    seal: async (plain) => new Uint8Array(await safeStorage.encryptStringAsync(toBase64Url(plain))),
    open: async (sealed) => fromBase64Url((await safeStorage.decryptStringAsync(Buffer.from(sealed))).result),
  };
}
