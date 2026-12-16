// Noise_IK_25519_ChaChaPoly_SHA256 and the rules that bind its keys to devices and tables.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  deviceKeyId,
  IKHandshake,
  NOISE_MAX_MESSAGE,
  NoiseError,
  noiseKeyPairFromSeed,
  noisePublicKey,
  sameKey,
  sign,
  signingKeyFromSeed,
  utf8Decode,
  utf8Encode,
  verify,
  type NoiseKeyPair,
  type NoiseTransport,
} from '../src/index.ts';

const hex = (s: string): Uint8Array => Uint8Array.from(s.match(/../g) ?? [], (h) => parseInt(h, 16));
const toHex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

/** Deterministic test randomness: 32 bytes from a counter. */
let counter = 0;
const seed = (): Uint8Array => {
  counter++;
  return Uint8Array.from({ length: 32 }, (_, i) => (counter * 31 + i * 7) & 0xff);
};

// The vectors give raw X25519 secrets; our devices derive theirs from an Ed25519 seed.
const fromVector = (secret: string): NoiseKeyPair => IKHandshake.keyPairFromX25519Secret(hex(secret));

interface Vector {
  protocol_name: string;
  init_prologue: string;
  init_static: string;
  init_ephemeral: string;
  init_remote_static: string;
  resp_prologue: string;
  resp_static: string;
  resp_ephemeral: string;
  handshake_hash?: string;
  messages: { payload: string; ciphertext: string }[];
}

describe('official IK vectors', () => {
  const file = JSON.parse(readFileSync(new URL('./vectors/noise-ik.json', import.meta.url), 'utf8')) as {
    cacophony: Vector[];
    snow: Vector[];
  };

  for (const [source, list] of Object.entries(file).filter(([k]) => k !== 'source') as [string, Vector[]][]) {
    for (const v of list) {
      it(`${source}: ${v.messages.length} messages`, () => {
        const init = new IKHandshake({
          initiator: true,
          prologue: hex(v.init_prologue),
          staticKey: fromVector(v.init_static),
          remoteStatic: hex(v.init_remote_static),
          ephemeralSecret: hex(v.init_ephemeral),
        });
        const resp = new IKHandshake({
          initiator: false,
          prologue: hex(v.resp_prologue),
          staticKey: fromVector(v.resp_static),
          ephemeralSecret: hex(v.resp_ephemeral),
        });
        const [m0, m1, ...rest] = v.messages;
        if (!m0 || !m1) throw new Error('vector too short');
        const c0 = init.writeMessage1(hex(m0.payload));
        expect(toHex(c0)).toBe(m0.ciphertext);
        expect(toHex(resp.readMessage1(c0))).toBe(m0.payload);
        const c1 = resp.writeMessage2(hex(m1.payload));
        expect(toHex(c1)).toBe(m1.ciphertext);
        expect(toHex(init.readMessage2(c1))).toBe(m1.payload);
        const a = init.transport();
        const b = resp.transport();
        if (v.handshake_hash) expect(toHex(a.handshakeHash)).toBe(v.handshake_hash);
        expect(a.handshakeHash).toEqual(b.handshakeHash);
        rest.forEach((m, i) => {
          const [tx, rx] = i % 2 === 0 ? [a, b] : [b, a];
          const c = tx.encrypt(hex(m.payload));
          expect(toHex(c)).toBe(m.ciphertext);
          expect(toHex(rx.decrypt(c))).toBe(m.payload);
        });
      });
    }
  }
});


// ---------- the join of a device ----------

const PROLOGUE = utf8Encode('twentide/1campaign-123');
const root = signingKeyFromSeed(seed());
const table = signingKeyFromSeed(seed());
const device = signingKeyFromSeed(seed());

interface Certificate { device: Uint8Array; sig: Uint8Array }
const certify = (pub: Uint8Array): Certificate => ({ device: pub, sig: sign(pub, root.secretKey) });
const certValid = (c: Certificate): boolean => verify(c.sig, c.device, root.publicKey);

interface JoinResult { admitted: boolean; leaseOk?: boolean; client?: NoiseTransport; server?: NoiseTransport }

function join(opts: { clientSeed: Uint8Array; cert: Certificate; tableKeyInQr?: Uint8Array; tableSeed?: Uint8Array; prologue?: Uint8Array }): JoinResult {
  const client = new IKHandshake({
    initiator: true,
    prologue: opts.prologue ?? PROLOGUE,
    staticKey: noiseKeyPairFromSeed(opts.clientSeed),
    remoteStatic: noisePublicKey(opts.tableKeyInQr ?? table.publicKey),
    ephemeralSecret: seed(),
  });
  const tableSeed = opts.tableSeed ?? table.secretKey;
  const server = new IKHandshake({ initiator: false, prologue: PROLOGUE, staticKey: noiseKeyPairFromSeed(tableSeed), ephemeralSecret: seed() });

  const hello = server.readMessage1(client.writeMessage1(utf8Encode(JSON.stringify({ device: toHex(opts.cert.device), sig: toHex(opts.cert.sig) }))));
  const got = JSON.parse(utf8Decode(hello)) as { device: string; sig: string };
  const cert = { device: hex(got.device), sig: hex(got.sig) };
  // The table's rule: the authenticated static key is the X25519 form of the certified device key.
  if (!certValid(cert) || !sameKey(server.remoteStaticKey(), noisePublicKey(cert.device))) return { admitted: false };

  const welcome = client.readMessage2(server.writeMessage2(utf8Encode(JSON.stringify({ leaseTable: toHex(signingKeyFromSeed(tableSeed).publicKey) }))));
  const leaseTable = hex((JSON.parse(utf8Decode(welcome)) as { leaseTable: string }).leaseTable);
  // The client's rule: lease.table is the key it just authenticated.
  const leaseOk = sameKey(noisePublicKey(leaseTable), client.remoteStaticKey());
  return { admitted: true, leaseOk, client: client.transport(), server: server.transport() };
}

describe('joining a table', () => {
  it('an honest device is admitted and the lease names the authenticated table', () => {
    const r = join({ clientSeed: device.secretKey, cert: certify(device.publicKey) });
    expect(r).toMatchObject({ admitted: true, leaseOk: true });
  });

  it('transport works both ways; a replayed or altered message is refused', () => {
    const { client, server } = join({ clientSeed: device.secretKey, cert: certify(device.publicKey) });
    if (!client || !server) throw new Error('not joined');
    const roll = client.encrypt(utf8Encode('roll 1d20'));
    expect(utf8Decode(server.decrypt(roll))).toBe('roll 1d20');
    expect(utf8Decode(client.decrypt(server.encrypt(utf8Encode('17'))))).toBe('17');
    expect(() => server.decrypt(roll)).toThrow(NoiseError);
    const altered = client.encrypt(utf8Encode('x'));
    altered[0] = (altered[0] ?? 0) ^ 1;
    expect(() => server.decrypt(altered)).toThrow(NoiseError);
  });

  it('a stolen certificate presented with another key is refused', () => {
    const thief = signingKeyFromSeed(seed());
    expect(join({ clientSeed: thief.secretKey, cert: certify(device.publicKey) }).admitted).toBe(false);
  });

  it('a table with another key cannot read message 1', () => {
    expect(() => join({ clientSeed: device.secretKey, cert: certify(device.publicKey), tableSeed: seed() })).toThrow(NoiseError);
  });

  it('another campaign (prologue) fails', () => {
    expect(() => join({ clientSeed: device.secretKey, cert: certify(device.publicKey), prologue: utf8Encode('twentide/1other') })).toThrow(NoiseError);
  });

  it('every single-byte change of message 1 is detected', () => {
    const ephemeral = seed();
    const m1 = new IKHandshake({ initiator: true, staticKey: noiseKeyPairFromSeed(device.secretKey), remoteStatic: noisePublicKey(table.publicKey), ephemeralSecret: ephemeral }).writeMessage1(utf8Encode('hello'));
    for (let i = 0; i < m1.length; i++) {
      const bad = m1.slice();
      bad[i] = (bad[i] ?? 0) ^ 0x80;
      const server = new IKHandshake({ initiator: false, staticKey: noiseKeyPairFromSeed(table.secretKey), ephemeralSecret: seed() });
      expect(() => server.readMessage1(bad), `byte ${i}`).toThrow(NoiseError);
    }
  });

  it('message 1 can be replayed to a fresh table (a property of IK that the protocol allows for)', () => {
    const m1 = new IKHandshake({ initiator: true, staticKey: noiseKeyPairFromSeed(device.secretKey), remoteStatic: noisePublicKey(table.publicKey), ephemeralSecret: seed() }).writeMessage1(utf8Encode('hello'));
    for (let n = 0; n < 2; n++) {
      const server = new IKHandshake({ initiator: false, staticKey: noiseKeyPairFromSeed(table.secretKey), ephemeralSecret: seed() });
      expect(utf8Decode(server.readMessage1(m1))).toBe('hello');
    }
  });
});

describe('handshake discipline', () => {
  it('steps out of order throw', () => {
    const init = new IKHandshake({ initiator: true, staticKey: noiseKeyPairFromSeed(device.secretKey), remoteStatic: noisePublicKey(table.publicKey), ephemeralSecret: seed() });
    expect(() => init.readMessage2(new Uint8Array(48))).toThrow(NoiseError);
    expect(() => init.transport()).toThrow(NoiseError);
    init.writeMessage1(new Uint8Array());
    expect(() => init.writeMessage1(new Uint8Array())).toThrow(NoiseError);
  });

  it('a responder cannot write first and an initiator needs the table key', () => {
    const resp = new IKHandshake({ initiator: false, staticKey: noiseKeyPairFromSeed(table.secretKey), ephemeralSecret: seed() });
    expect(() => resp.writeMessage2(new Uint8Array())).toThrow(NoiseError);
    expect(() => new IKHandshake({ initiator: true, staticKey: noiseKeyPairFromSeed(device.secretKey), ephemeralSecret: seed() })).toThrow(NoiseError);
  });

  it('the remote static key is unknown to the responder until message 1 is read', () => {
    const resp = new IKHandshake({ initiator: false, staticKey: noiseKeyPairFromSeed(table.secretKey), ephemeralSecret: seed() });
    expect(() => resp.remoteStaticKey()).toThrow(NoiseError);
  });

  it('a short or truncated message 1 is refused', () => {
    const resp = new IKHandshake({ initiator: false, staticKey: noiseKeyPairFromSeed(table.secretKey), ephemeralSecret: seed() });
    expect(() => resp.readMessage1(new Uint8Array(40))).toThrow(NoiseError);
  });

  it('ephemeral secrets must be 32 bytes from the caller', () => {
    expect(() => new IKHandshake({ initiator: false, staticKey: noiseKeyPairFromSeed(table.secretKey), ephemeralSecret: new Uint8Array(16) })).toThrow(NoiseError);
  });

  it('payloads that would not fit one Noise message are refused before sending', () => {
    const { client } = join({ clientSeed: device.secretKey, cert: certify(device.publicKey) });
    if (!client) throw new Error('not joined');
    expect(NOISE_MAX_MESSAGE).toBe(65535);
    expect(() => client.encrypt(new Uint8Array(65535 - 16 + 1))).toThrow(NoiseError);
    expect(client.encrypt(new Uint8Array(65535 - 16))).toHaveLength(65535);
  });

  it('a low-order remote ephemeral key is refused', () => {
    const resp = new IKHandshake({ initiator: false, staticKey: noiseKeyPairFromSeed(table.secretKey), ephemeralSecret: seed() });
    const m1 = new Uint8Array(32 + 48 + 16); // ephemeral = 0: a low-order point
    expect(() => resp.readMessage1(m1)).toThrow(NoiseError);
  });
});

describe('device keys compared in X25519 form', () => {
  it('P and -P share one X25519 key, so they are the same device', () => {
    const negated = device.publicKey.slice();
    negated[31] = (negated[31] ?? 0) ^ 0x80;
    expect(sameKey(noisePublicKey(device.publicKey), noisePublicKey(negated))).toBe(true);
    expect(deviceKeyId(device.publicKey)).toBe(deviceKeyId(negated));
    expect(deviceKeyId(device.publicKey)).not.toBe(deviceKeyId(table.publicKey));
  });

  it('the Noise key pair of a seed matches the X25519 form of its Ed25519 public key', () => {
    expect(sameKey(noiseKeyPairFromSeed(device.secretKey).publicKey, noisePublicKey(device.publicKey))).toBe(true);
  });

  it('small-order or malformed Ed25519 keys have no Noise form', () => {
    const identity = new Uint8Array(32);
    identity[0] = 1;
    expect(() => noisePublicKey(identity)).toThrow();
    expect(() => noisePublicKey(new Uint8Array(31))).toThrow();
  });
});

describe('a failed handshake is spent', () => {
  it('after a bad message 1 the responder refuses everything, even a good message', () => {
    const client = new IKHandshake({ initiator: true, staticKey: noiseKeyPairFromSeed(device.secretKey), remoteStatic: noisePublicKey(table.publicKey), ephemeralSecret: seed() });
    const good = client.writeMessage1(utf8Encode('hello'));
    const bad = good.slice();
    bad[40] = (bad[40] ?? 0) ^ 1;
    const server = new IKHandshake({ initiator: false, staticKey: noiseKeyPairFromSeed(table.secretKey), ephemeralSecret: seed() });
    expect(() => server.readMessage1(bad)).toThrow(NoiseError);
    expect(() => server.readMessage1(good)).toThrow(NoiseError);
    expect(() => server.writeMessage2(new Uint8Array())).toThrow(NoiseError);
  });
});
