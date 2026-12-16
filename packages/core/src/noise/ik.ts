// Noise_IK_25519_ChaChaPoly_SHA256 (https://noiseprotocol.org/noise.html, revision 34).
//   <- s
//   ...
//   -> e, es, s, ss
//   <- e, ee, se
// Pure JavaScript over @noble, no Web Crypto: it runs on a LAN page served over plain HTTP and in a bare engine.
// Ephemeral secrets come from the caller, since core has no randomness of its own.
import { chacha20poly1305 } from '@noble/ciphers/chacha.js';
import { x25519 } from '@noble/curves/ed25519.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { utf8Encode } from '../encoding/utf8.ts';
import { NoiseError } from './errors.ts';
import { x25519KeyPair, type NoiseKeyPair } from './keys.ts';

export const NOISE_PROTOCOL_NAME = 'Noise_IK_25519_ChaChaPoly_SHA256';
/** Largest Noise message; bigger payloads are split by the caller. */
export const NOISE_MAX_MESSAGE = 65535;
const HASHLEN = 32;
const DHLEN = 32;
const TAGLEN = 16;
const MAX_NONCE = 2n ** 64n - 1n; // reserved by the specification

const concat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
};

const checkSize = (message: Uint8Array): Uint8Array => {
  if (message.length > NOISE_MAX_MESSAGE) throw new NoiseError('too-large', `message of ${message.length} bytes`);
  return message;
};

// Section 4.3: HKDF with HMAC-SHA256, two outputs.
function hkdf2(chainingKey: Uint8Array, input: Uint8Array): [Uint8Array, Uint8Array] {
  const temp = hmac(sha256, chainingKey, input);
  const first = hmac(sha256, temp, Uint8Array.of(1));
  return [first, hmac(sha256, temp, concat(first, Uint8Array.of(2)))];
}

function dh(own: NoiseKeyPair, remotePublic: Uint8Array): Uint8Array {
  try {
    return x25519.getSharedSecret(own.secretKey, remotePublic); // noble refuses low-order points
  } catch {
    throw new NoiseError('bad-message', 'invalid public key in the handshake');
  }
}

class CipherState {
  private nonce = 0n;
  private readonly key: Uint8Array | null;

  constructor(key: Uint8Array | null = null) {
    this.key = key;
  }

  private nextNonce(): Uint8Array {
    if (this.nonce >= MAX_NONCE) throw new NoiseError('nonce-exhausted', 'too many messages on one key');
    const bytes = new Uint8Array(12);
    new DataView(bytes.buffer).setBigUint64(4, this.nonce, true);
    return bytes;
  }

  encrypt(ad: Uint8Array, plaintext: Uint8Array): Uint8Array {
    if (!this.key) return plaintext;
    const out = chacha20poly1305(this.key, this.nextNonce(), ad).encrypt(plaintext);
    this.nonce++;
    return out;
  }

  decrypt(ad: Uint8Array, ciphertext: Uint8Array): Uint8Array {
    if (!this.key) return ciphertext;
    let out: Uint8Array;
    try {
      out = chacha20poly1305(this.key, this.nextNonce(), ad).decrypt(ciphertext);
    } catch {
      throw new NoiseError('decrypt-failed', 'message failed authentication');
    }
    this.nonce++; // only after authentication succeeds (section 5.1)
    return out;
  }
}

class SymmetricState {
  hash: Uint8Array;
  private chainingKey: Uint8Array;
  private cipher = new CipherState();

  constructor() {
    const name = utf8Encode(NOISE_PROTOCOL_NAME);
    this.hash = name.length <= HASHLEN ? concat(name, new Uint8Array(HASHLEN - name.length)) : sha256(name);
    this.chainingKey = this.hash;
  }

  mixKey(input: Uint8Array): void {
    const [chainingKey, key] = hkdf2(this.chainingKey, input);
    this.chainingKey = chainingKey;
    this.cipher = new CipherState(key);
  }

  mixHash(data: Uint8Array): void {
    this.hash = sha256(concat(this.hash, data));
  }

  encryptAndHash(plaintext: Uint8Array): Uint8Array {
    const ciphertext = this.cipher.encrypt(this.hash, plaintext);
    this.mixHash(ciphertext);
    return ciphertext;
  }

  decryptAndHash(ciphertext: Uint8Array): Uint8Array {
    const plaintext = this.cipher.decrypt(this.hash, ciphertext);
    this.mixHash(ciphertext);
    return plaintext;
  }

  split(): [CipherState, CipherState] {
    const [first, second] = hkdf2(this.chainingKey, new Uint8Array(0));
    return [new CipherState(first), new CipherState(second)];
  }
}

/** The channel after the handshake: in-order, authenticated, each message accepted once. */
export class NoiseTransport {
  private readonly sending: CipherState;
  private readonly receiving: CipherState;
  /** Unique to this session; usable as a channel binding. */
  readonly handshakeHash: Uint8Array;
  /** The peer's authenticated X25519 static key. */
  readonly remoteStatic: Uint8Array;

  constructor(sending: CipherState, receiving: CipherState, handshakeHash: Uint8Array, remoteStatic: Uint8Array) {
    this.sending = sending;
    this.receiving = receiving;
    this.handshakeHash = handshakeHash;
    this.remoteStatic = remoteStatic;
  }

  encrypt(plaintext: Uint8Array): Uint8Array {
    if (plaintext.length > NOISE_MAX_MESSAGE - TAGLEN) throw new NoiseError('too-large', 'payload too large: split it');
    return this.sending.encrypt(new Uint8Array(0), plaintext);
  }

  decrypt(ciphertext: Uint8Array): Uint8Array {
    return this.receiving.decrypt(new Uint8Array(0), checkSize(ciphertext));
  }
}

export interface IKOptions {
  readonly initiator: boolean;
  /** "twentide/1" followed by the campaign id; both sides must agree. */
  readonly prologue?: Uint8Array;
  readonly staticKey: NoiseKeyPair;
  /** The responder's static key: the client knows the table's key from the QR, the link or a past join. */
  readonly remoteStatic?: Uint8Array;
  /** 32 random bytes from the caller's random source. */
  readonly ephemeralSecret: Uint8Array;
}

type Step = 'start' | 'sent-or-read-1' | 'done' | 'failed';

/**
 * One side of the two-message handshake. The client is the initiator, the table the responder.
 * After any error the handshake is spent: every later step throws, and the caller starts a new one.
 */
export class IKHandshake {
  private readonly state = new SymmetricState();
  private readonly initiator: boolean;
  private readonly staticKey: NoiseKeyPair;
  private readonly ephemeral: NoiseKeyPair;
  private remoteStatic: Uint8Array | null;
  private remoteEphemeral: Uint8Array | null = null;
  private step: Step = 'start';
  private result: NoiseTransport | null = null;

  /** For test vectors, which give raw X25519 secrets. */
  static keyPairFromX25519Secret(secretKey: Uint8Array): NoiseKeyPair {
    return x25519KeyPair(secretKey);
  }

  constructor(options: IKOptions) {
    if (options.ephemeralSecret.length !== DHLEN) throw new NoiseError('bad-key', 'the ephemeral secret has 32 bytes');
    if (options.initiator && !options.remoteStatic) throw new NoiseError('bad-key', 'the initiator needs the table key');
    this.initiator = options.initiator;
    this.staticKey = options.staticKey;
    this.ephemeral = x25519KeyPair(options.ephemeralSecret);
    this.remoteStatic = options.initiator ? (options.remoteStatic ?? null) : null;
    this.state.mixHash(options.prologue ?? new Uint8Array(0));
    // Pre-message "<- s": both sides hash the responder's static key.
    this.state.mixHash(options.initiator ? (options.remoteStatic as Uint8Array) : options.staticKey.publicKey);
  }

  /** Initiator: -> e, es, s, ss, then the payload. */
  writeMessage1(payload: Uint8Array): Uint8Array {
    return this.guard(() => this.writeMessage1Unguarded(payload));
  }

  private writeMessage1Unguarded(payload: Uint8Array): Uint8Array {
    this.expect(true, 'start');
    const remote = this.remoteStatic as Uint8Array;
    this.state.mixHash(this.ephemeral.publicKey);
    this.state.mixKey(dh(this.ephemeral, remote));
    const encryptedStatic = this.state.encryptAndHash(this.staticKey.publicKey);
    this.state.mixKey(dh(this.staticKey, remote));
    const encryptedPayload = this.state.encryptAndHash(payload);
    this.step = 'sent-or-read-1';
    return checkSize(concat(this.ephemeral.publicKey, encryptedStatic, encryptedPayload));
  }

  /** Responder: reads message 1 and returns its payload. The client's key is then remoteStaticKey(). */
  readMessage1(message: Uint8Array): Uint8Array {
    return this.guard(() => this.readMessage1Unguarded(message));
  }

  private readMessage1Unguarded(message: Uint8Array): Uint8Array {
    this.expect(false, 'start');
    checkSize(message);
    if (message.length < DHLEN + DHLEN + TAGLEN + TAGLEN) throw new NoiseError('bad-message', 'message 1 too short');
    const remoteEphemeral = message.slice(0, DHLEN);
    this.state.mixHash(remoteEphemeral);
    this.state.mixKey(dh(this.staticKey, remoteEphemeral));
    const remoteStatic = this.state.decryptAndHash(message.slice(DHLEN, DHLEN + DHLEN + TAGLEN));
    this.state.mixKey(dh(this.staticKey, remoteStatic));
    const payload = this.state.decryptAndHash(message.slice(DHLEN + DHLEN + TAGLEN));
    this.remoteEphemeral = remoteEphemeral;
    this.remoteStatic = remoteStatic;
    this.step = 'sent-or-read-1';
    return payload;
  }

  /** Responder: <- e, ee, se, then the payload. */
  writeMessage2(payload: Uint8Array): Uint8Array {
    return this.guard(() => this.writeMessage2Unguarded(payload));
  }

  private writeMessage2Unguarded(payload: Uint8Array): Uint8Array {
    this.expect(false, 'sent-or-read-1');
    this.state.mixHash(this.ephemeral.publicKey);
    this.state.mixKey(dh(this.ephemeral, this.remoteEphemeral as Uint8Array));
    this.state.mixKey(dh(this.ephemeral, this.remoteStatic as Uint8Array));
    const message = checkSize(concat(this.ephemeral.publicKey, this.state.encryptAndHash(payload)));
    this.finish();
    return message;
  }

  /** Initiator: reads message 2 and returns its payload. */
  readMessage2(message: Uint8Array): Uint8Array {
    return this.guard(() => this.readMessage2Unguarded(message));
  }

  private readMessage2Unguarded(message: Uint8Array): Uint8Array {
    this.expect(true, 'sent-or-read-1');
    checkSize(message);
    if (message.length < DHLEN + TAGLEN) throw new NoiseError('bad-message', 'message 2 too short');
    const remoteEphemeral = message.slice(0, DHLEN);
    this.state.mixHash(remoteEphemeral);
    this.state.mixKey(dh(this.ephemeral, remoteEphemeral));
    this.state.mixKey(dh(this.staticKey, remoteEphemeral));
    const payload = this.state.decryptAndHash(message.slice(DHLEN));
    this.remoteEphemeral = remoteEphemeral;
    this.finish();
    return payload;
  }

  /** The peer's X25519 static key: known to the initiator from the start, to the responder after message 1. */
  remoteStaticKey(): Uint8Array {
    if (!this.remoteStatic) throw new NoiseError('wrong-step', 'the remote key is not known yet');
    return this.remoteStatic.slice();
  }

  /** The transport, once both messages have been exchanged. */
  transport(): NoiseTransport {
    if (!this.result) throw new NoiseError('wrong-step', 'the handshake is not finished');
    return this.result;
  }

  private guard(run: () => Uint8Array): Uint8Array {
    try {
      return run();
    } catch (error) {
      // A step called out of order changes nothing; any other error may leave the state half-mixed.
      if (!(error instanceof NoiseError && error.code === 'wrong-step')) this.step = 'failed';
      throw error;
    }
  }

  private expect(initiator: boolean, step: Step): void {
    if (this.initiator !== initiator || this.step !== step) throw new NoiseError('wrong-step', 'handshake step out of order');
  }

  private finish(): void {
    const [first, second] = this.state.split();
    const [sending, receiving] = this.initiator ? [first, second] : [second, first];
    this.result = new NoiseTransport(sending, receiving, this.state.hash, this.remoteStatic as Uint8Array);
    this.step = 'done';
  }
}
