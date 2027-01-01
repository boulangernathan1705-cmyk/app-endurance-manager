import type {Env} from './types.ts';

// An undo is authorised by a short-lived receipt of the actual transition, not by a client-provided previous status.
// Bind it to the manager, community, crew, version and roster. No DB migration and no notification suppression flag
// that another caller could forge.
export interface CrewEntryUndo {
  actorId: string;
  communityId: string;
  crewId: string;
  version: number;
  entered: boolean;
  review: boolean;
  previousEntered: boolean;
  previousReview: boolean;
  roster: string[];
  expires: number;
}
const encoder = new TextEncoder();
const payload = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const unpayload = (text: string) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
const signed = (body: string) => encoder.encode('em:crew-entry-undo:v1:' + body);
const key = (secret: string) =>
  crypto.subtle.importKey('raw', encoder.encode(secret), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign', 'verify']);

export async function makeCrewEntryUndo(env: Env, data: Omit<CrewEntryUndo, 'expires'>) {
  // An authenticated Discord site has this secret. If unavailable, don't offer an insecure undo.
  if (!env.DISCORD_CLIENT_SECRET) return null;
  const body = payload(encoder.encode(JSON.stringify({...data, expires: Date.now() + 30000})));
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', await key(env.DISCORD_CLIENT_SECRET), signed(body)));
  return body + '.' + payload(signature);
}

export async function readCrewEntryUndo(env: Env, token: unknown): Promise<CrewEntryUndo | null> {
  if (!env.DISCORD_CLIENT_SECRET || typeof token !== 'string' || token.length > 20000) return null;
  const [body, signature, extra] = token.split('.');
  if (!body || !signature || extra !== undefined) return null;
  try {
    if (!(await crypto.subtle.verify('HMAC', await key(env.DISCORD_CLIENT_SECRET), unpayload(signature), signed(body)))) return null;
    const data: CrewEntryUndo = JSON.parse(new TextDecoder().decode(unpayload(body)));
    return data.expires > Date.now() ? data : null;
  } catch {
    return null;
  }
}
