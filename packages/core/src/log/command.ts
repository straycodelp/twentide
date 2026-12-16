import { verify, sign, signingKeyFromSeed, PUBLIC_KEY_LENGTH } from '../crypto/ed25519.ts';
import { fromBase64Url, toBase64Url } from '../encoding/base64url.ts';
import { canonicalBytes } from '../encoding/json.ts';
import { DOMAINS, labelled } from '../crypto/domains.ts';
import { LogError } from './errors.ts';
import type { Random } from '../ports/types.ts';
import { assertCounter, assertIntegerJson } from './integers.ts';
import type { Command, CommandKey, UnsignedCommand } from './types.ts';

export const NONCE_BYTES = 16;
const NONCE = /^[A-Za-z0-9_-]{21}[AQgw]$/;

export function commandKey(command: Pick<Command, 'id'>): CommandKey {
  return `${command.id.dev}/${command.id.nonce}`;
}

/** A command id's random part: 128 bits, so two commands never share one. */
export async function newNonce(random: Random): Promise<string> {
  return toBase64Url(await random.bytes(NONCE_BYTES));
}

function checkCommand(command: UnsignedCommand): void {
  assertIntegerJson(command, 'command');
  if (typeof command.id.nonce !== 'string' || !NONCE.test(command.id.nonce)) throw new LogError('format', 'id.nonce must be 16 bytes in base64url');
  assertCounter(command.v, 'v');
}

/** Signs `command` with the key of its author: the secret must belong to `id.dev`. */
export function signCommand(command: UnsignedCommand, deviceSecret: Uint8Array): Command {
  checkCommand(command);
  if (toBase64Url(signingKeyFromSeed(deviceSecret).publicKey) !== command.id.dev) {
    throw new LogError('not-author', 'the key does not belong to id.dev');
  }
  return { ...command, sig: toBase64Url(sign(labelled(DOMAINS.commandSig, canonicalBytes(command)), deviceSecret)) };
}

/** True when the command is well formed and signed by `id.dev`; never throws. */
export function verifyCommand(command: Command): boolean {
  try {
    const { sig, ...unsigned } = command;
    checkCommand(unsigned);
    const key = fromBase64Url(command.id.dev);
    if (key.length !== PUBLIC_KEY_LENGTH) return false;
    return verify(fromBase64Url(sig), labelled(DOMAINS.commandSig, canonicalBytes(unsigned)), key);
  } catch {
    return false;
  }
}
