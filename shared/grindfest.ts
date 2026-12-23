import type {Community, EventDetails, Registration, Streamer} from './types.ts';
import {tdzOnly} from './catalog.ts';
// Entitlement comes from the community row in the database (its `event_tdz` flag), never from a client-supplied flag.
export const grindfestAvailable = tdzOnly;
export const grindfestEnabled = (community?: Community | null, development = false): boolean =>
  grindfestAvailable(community, development) && community?.modules?.grindfest === true;
// Une course, ou une ligne de la base où details est un texte JSON.
type HasDetails = {details?: EventDetails | string | null};
export function eventDetails(event?: HasDetails | null): EventDetails {
  return typeof event?.details === 'string' ? JSON.parse(event.details || '{}') : event?.details || {};
}
// Keep the historical type and module key readable: existing entries and queues keep their identity.
export const isGrindfest = (event?: HasDetails | null): boolean => ['Gridfest', 'Grindfest'].includes(eventDetails(event).type || '');
// The organizer picks the password: up to 30 characters, no spaces.
export const gridfestPasswordValid = (value: unknown): value is string => typeof value === 'string' && /^\S{1,30}$/.test(value);
export const streamersOf = (event?: HasDetails | null): Streamer[] => eventDetails(event).streamers || [];

export function normalizeStreamers(raw: unknown): Streamer[] {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > 12) throw Error('Ajoute entre 2 et 12 streamers.');
  const ids = new Set(),
    names = new Set();
  const result = raw.map(item => {
    const id = String(item?.id || ''),
      name = String(item?.name || '').trim(),
      capacity = Number(item?.capacity);
    if (!/^[a-zA-Z0-9-]{1,64}$/.test(id) || ids.has(id)) throw Error('Identifiant de streamer invalide ou en double.');
    const key = name.normalize('NFKC').toLocaleLowerCase('fr-FR');
    if (!name || name.length > 60 || names.has(key)) throw Error('Chaque streamer doit avoir un nom unique (60 caractères maximum).');
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 120) throw Error('Choisis entre 1 et 120 places par streamer.');
    const twitchUrl = String(item?.twitchUrl || '').trim();
    if (twitchUrl && !/^https:\/\/(www\.)?twitch\.tv\/[a-zA-Z0-9_]{1,25}\/?$/.test(twitchUrl))
      throw Error('Indique un lien Twitch valide ou laisse le champ vide.');
    const logoUrl = String(item?.logoUrl || '').trim();
    if (
      logoUrl &&
      !/^https:\/\/(cdn\.discordapp\.com|static-cdn\.jtvnw\.net|static\.twitchcdn\.net)\/[^\s]{1,400}$/.test(logoUrl) &&
      !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]{1,6000}$/.test(logoUrl)
    )
      throw Error('Importe un logo ou utilise un lien d’image Twitch ou Discord.');
    ids.add(id);
    names.add(key);
    return {id, name, capacity, twitchUrl, logoUrl};
  });
  // Each logo is bounded above; allow all 12 streamers to use their full allowance.
  return result;
}

type Waiting = Pick<Registration, 'status' | 'streamerId' | 'waitlistPosition'>;

// Entries arrive in database order. Deriving ranks avoids overselling when two pilots enter together.
// Removing an entry automatically promotes the first waiting pilot for that streamer only.
export function assignStreamerWaitlist<Entry extends Waiting = any>(
  entries: Entry[],
  streamers: Pick<Streamer, 'id' | 'capacity'>[]
): Entry[] {
  const counts = new Map<string | null, number>(),
    capacities = new Map<string | null, number>(streamers.map(item => [item.id, item.capacity]));
  for (const reg of entries) {
    if (reg.status === 'unavailable') continue;
    const count = (counts.get(reg.streamerId) || 0) + 1;
    counts.set(reg.streamerId, count);
    const capacity = capacities.get(reg.streamerId);
    reg.waitlistPosition = capacity == null ? count : count > capacity ? count - capacity : null;
  }
  return entries;
}
