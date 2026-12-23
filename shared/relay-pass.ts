// Laissez-passer du relais en direct (relay/worker.ts) : le site, qui sait qui est connecté et ce qu'il a le droit de
// voir, signe pour quelques minutes qui ouvre quel salon ; le relais, sur un autre compte Cloudflare, le vérifie avec le
// même secret (RELAY_SECRET) sans rien demander au site. Format : <données en base64url>.<signature HMAC-SHA256>.

export type PassRole = 'driver' | 'viewer';
// c : communauté, r : rôle, u : utilisateur, n : nom, col : couleur.
export interface PassData {
  c: string;
  r: PassRole;
  u?: string;
  n?: string;
  col?: string;
}

const encoder = new TextEncoder();
const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const unbase64url = (text: string) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));

// The relay's address (its workers.dev on the second Cloudflare account): the site hands it out with the passes, unless
// its RELAY_URL names another one. Empty: no relay.
export const RELAY_ORIGIN = 'https://app-endurance-manager-relais.espritcanin02.workers.dev';
// Un relais par site, sur le compte du site : wrangler.relay-prod.jsonc et wrangler.relay-dev.jsonc.
export const RELAY_SITES = ['https://relais.endurance-manager.app', 'https://relais-dev.endurance-manager.app'];
// Les relais auxquels les pages ont le droit de se connecter (connect-src, scripts/build.ts).
export const relaySocketOrigins = (): string[] => [RELAY_ORIGIN, ...RELAY_SITES].filter(Boolean).map(origin => relaySocketOrigin(origin));
export const relaySocketOrigin = (origin = RELAY_ORIGIN): string => (origin ? origin.replace(/^http/, 'ws').replace(/\/+$/, '') : '');

// How long a pass opens a connection: the time to connect. The room then asks to reconnect every few hours.
export const PASS_FOR = 5 * 60_000;

async function key(secret: unknown) {
  if (!secret || String(secret).length < 32) throw new Error('RELAY_SECRET manquant ou trop court.');
  return crypto.subtle.importKey('raw', encoder.encode(String(secret)), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign', 'verify']);
}

// data: {c: community id, r: 'driver' | 'viewer', u: user id, n: name, col: colour}.
export async function signPass(secret: unknown, data: PassData, at = Date.now()): Promise<string> {
  const body = base64url(encoder.encode(JSON.stringify({...data, exp: at + PASS_FOR})));
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', await key(secret), encoder.encode(body)));
  return `${body}.${base64url(signature)}`;
}

// The pass's data, or null when it is not one, was not signed with this secret, or is out of date.
export async function readPass(
  secret: unknown,
  pass: string | null | undefined,
  at = Date.now()
): Promise<(PassData & {exp: number}) | null> {
  const [body, signature, extra] = String(pass || '').split('.');
  if (!body || !signature || extra !== undefined || pass!.length > 2000) return null;
  try {
    if (!(await crypto.subtle.verify('HMAC', await key(secret), unbase64url(signature), encoder.encode(body)))) return null;
    const data = JSON.parse(new TextDecoder().decode(unbase64url(body)));
    if (!(data?.exp > at) || typeof data.c !== 'string' || !['driver', 'viewer'].includes(data.r)) return null;
    return data;
  } catch {
    return null;
  }
}

// Where to connect with a pass: the relay's address (https://…) turned into its WebSocket door.
export const relaySocketUrl = (relay: string, pass: string): string =>
  `${String(relay).replace(/^http/, 'ws').replace(/\/+$/, '')}/socket?pass=${encodeURIComponent(pass)}`;
