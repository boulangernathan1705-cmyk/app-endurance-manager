// A notification on a phone or computer, through the service of its browser (Apple, Google, Mozilla, Microsoft): the message
// is encrypted for that browser alone (RFC 8291) and signed with the key of the site (VAPID, RFC 8292).
const encoder = new TextEncoder();
const curve = {name: 'ECDH', namedCurve: 'P-256'};

type Bytes = Uint8Array<ArrayBuffer>;
export const toBase64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
export const fromBase64Url = (text: string): Bytes =>
  Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), char => char.charCodeAt(0));
const join = (...parts: Uint8Array[]): Bytes => {
  const all = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
};

// A key pair as the site keeps it: the public point and the private number, both in base64url.
export interface PushKeys {
  publicKey: string;
  privateKey: string;
}
export async function makePushKeys(): Promise<PushKeys> {
  const pair = (await crypto.subtle.generateKey(curve, true, ['deriveBits'])) as CryptoKeyPair;
  const {x, y, d} = (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey;
  return {publicKey: toBase64Url(join(new Uint8Array([4]), fromBase64Url(x!), fromBase64Url(y!))), privateKey: d!};
}
const privateJwk = ({publicKey, privateKey}: PushKeys): JsonWebKey => {
  const point = fromBase64Url(publicKey);
  return {kty: 'EC', crv: 'P-256', x: toBase64Url(point.slice(1, 33)), y: toBase64Url(point.slice(33)), d: privateKey};
};

async function hkdf(salt: Bytes, secret: Bytes, info: Uint8Array, size: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({name: 'HKDF', hash: 'SHA-256', salt, info: join(info)}, key, size * 8));
}
export interface PushTarget {
  address: string;
  p256dh: string;
  auth: string;
}
// `sender` and `salt` are new for every message (given only by the test of the standard's own example).
export async function encryptPush(
  text: string,
  target: Pick<PushTarget, 'p256dh' | 'auth'>,
  sender: PushKeys,
  salt: Bytes
): Promise<Bytes> {
  const browser = fromBase64Url(target.p256dh),
    own = fromBase64Url(sender.publicKey);
  const secret = new Uint8Array(
    await crypto.subtle.deriveBits(
      // The types of Workers write it `$public`; Workers and Node both read `public`.
      {name: 'ECDH', public: await crypto.subtle.importKey('raw', browser, curve, false, [])} as unknown as SubtleCryptoDeriveKeyAlgorithm,
      await crypto.subtle.importKey('jwk', privateJwk(sender), curve, false, ['deriveBits']),
      256
    )
  );
  const shared = await hkdf(fromBase64Url(target.auth), secret, join(encoder.encode('WebPush: info\0'), browser, own), 32);
  const key = await crypto.subtle.importKey(
    'raw',
    await hkdf(salt, shared, encoder.encode('Content-Encoding: aes128gcm\0'), 16),
    'AES-GCM',
    false,
    ['encrypt']
  );
  const iv = await hkdf(salt, shared, encoder.encode('Content-Encoding: nonce\0'), 12);
  const hidden = new Uint8Array(await crypto.subtle.encrypt({name: 'AES-GCM', iv}, key, join(encoder.encode(text), new Uint8Array([2]))));
  // One record of 4096 bytes at most, then the public key of the message.
  return join(salt, new Uint8Array([0, 0, 16, 0, own.length]), own, hidden);
}

// The proof that the message comes from this site, valid 12 hours for that service only.
export async function pushProof(keys: PushKeys, address: string, site: string, at: number): Promise<string> {
  const part = (value: object) => toBase64Url(encoder.encode(JSON.stringify(value)));
  const signed = `${part({typ: 'JWT', alg: 'ES256'})}.${part({aud: new URL(address).origin, exp: at + 12 * 3600, sub: site})}`;
  const key = await crypto.subtle.importKey('jwk', privateJwk(keys), {name: 'ECDSA', namedCurve: 'P-256'}, false, ['sign']);
  const signature = await crypto.subtle.sign({name: 'ECDSA', hash: 'SHA-256'}, key, encoder.encode(signed));
  return `vapid t=${signed}.${toBase64Url(new Uint8Array(signature))}, k=${keys.publicKey}`;
}

// The services of the browsers, and nothing else: the address comes from the visitor.
const SERVICES = ['fcm.googleapis.com', 'push.services.mozilla.com', 'push.apple.com', 'notify.windows.com'];
export function pushAddress(value: unknown): boolean {
  if (typeof value !== 'string' || value.length > 1000 || !URL.canParse(value)) return false;
  const {protocol, hostname, port, username} = new URL(value);
  return protocol === 'https:' && !port && !username && SERVICES.some(name => hostname === name || hostname.endsWith(`.${name}`));
}

export async function sendPush(target: PushTarget, text: string, keys: PushKeys, site: string, at: number): Promise<number> {
  const body = await encryptPush(text, target, await makePushKeys(), crypto.getRandomValues(new Uint8Array(16)));
  const response = await fetch(target.address, {
    method: 'POST',
    redirect: 'manual',
    signal: AbortSignal.timeout(8000),
    headers: {
      Authorization: await pushProof(keys, target.address, site, at),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '86400',
      Urgency: 'normal'
    },
    body
  });
  return response.status;
}
