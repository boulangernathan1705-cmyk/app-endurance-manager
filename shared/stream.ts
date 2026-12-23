import type {EventDetails, EventDraft, Sim, StreamJoin} from './types.ts';

interface NamedStart {
  name?: unknown;
  startsAt?: unknown;
}

// « Annoncer un stream »: an entry of the events calendar (events.sim 'stream') that only tells the community when the
// streamer is live: free activity and description, optional identity/logo, a day and the stream's start and/or race start.
// raceSim remains an internal hint for matching an endurance crew, never a UI restriction.
export const STREAM_SIM = 'stream';
export const STREAM_RACE_SIMS = ['lmu', 'iracing'];
export const STREAM_LOGO_MAX_LENGTH = 12000;
export const STREAM_LOGO_MAX_FILE_SIZE = 5 * 1024 * 1024;
export function streamRaceSim(activity: unknown): Sim | '' {
  const name = String(activity || '')
    .trim()
    .toLowerCase();
  return ['lmu', 'le mans ultimate'].includes(name) ? 'lmu' : name === 'iracing' ? 'iracing' : '';
}
// Inline raster images only, already resized by the browser. Keep the event within the 24 KB JSON request budget.
export function isStreamLogo(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > STREAM_LOGO_MAX_LENGTH) return false;
  const match = value.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!match) return false;
  try {
    const bytes = atob(match[2]);
    return match[1] === 'webp'
      ? bytes.startsWith('RIFF') && bytes.slice(8, 12) === 'WEBP'
      : match[1] === 'png'
        ? bytes.startsWith('\x89PNG\r\n\x1a\n')
        : bytes.startsWith('\xff\xd8\xff');
  } catch {
    return false;
  }
}
export const isStream = (event?: {sim?: string | null} | null): boolean => event?.sim === STREAM_SIM;
// « Je streame une course publique » (Nathan 2026-12-21): a Daily or a championship round of LMU has no entry on the site;
// its stream becomes the case where the community's pilots enter to race with the streamer. details.join says which race.
export const STREAM_JOIN_KINDS = ['daily', 'weekly', 'championship'];
export const STREAM_JOIN_RANKS = ['bronze', 'silver', 'gold', 'platinum'];
const parseDetails = (details: EventDraft['details']): EventDetails => {
  if (typeof details !== 'string') return details || {};
  try {
    return JSON.parse(details) || {};
  } catch {
    return {};
  }
};
export const streamJoin = (event?: EventDraft | null): StreamJoin | null => {
  const join = isStream(event) ? parseDetails(event?.details).join : null;
  return join && STREAM_JOIN_KINDS.includes(join.kind) ? join : null;
};
export const joinableStream = (event?: EventDraft | null): boolean => Boolean(streamJoin(event));
export const streamDetails = (event?: EventDraft | null) => {
  const details = (event?.details || {}) as EventDetails;
  const isRace = typeof details.isRace === 'boolean' ? details.isRace : Boolean(details.raceSim);
  const activity =
    details.activity ?? (({lmu: 'Le Mans Ultimate', iracing: 'iRacing'} as Record<string, string>)[details.raceSim || ''] || '');
  // A race to join is its own case: no endurance crew to look for.
  const raceSim = isRace && !details.join ? streamRaceSim(activity) : '';
  return {
    streamTime: details.streamTime || '',
    streamEnd: details.streamEnd || '',
    raceSim,
    raceTime: isRace ? details.raceTime || '' : '',
    streamUrl: streamUrl(details.streamUrl) || '',
    isRace,
    activity,
    description: details.description || '',
    streamerName: details.streamerName || '',
    logoUrl: isStreamLogo(details.logoUrl) ? details.logoUrl : ''
  };
};
const minutesOf = (time: unknown) => {
  const [hours, minutes] = String(time).split(':').map(Number);
  return hours * 60 + minutes;
};
// « Stream 23h30, départ 0h15 »: the race is the next morning.
export const raceNextDay = (streamTime?: string, raceTime?: string): boolean =>
  Boolean(streamTime && raceTime) && minutesOf(streamTime) - minutesOf(raceTime) > 12 * 60;
// The first of the two times, on the day of the stream.
export const streamStart = (streamTime?: string, raceTime?: string): string =>
  raceNextDay(streamTime, raceTime) ? streamTime! : [streamTime, raceTime].filter(Boolean).sort()[0] || '';
// From the start of the stream to its race, and to its end (0: unknown).
export const minutesToRace = (from: string, raceTime: string): number =>
  minutesOf(raceTime) - minutesOf(from) + (raceNextDay(from, raceTime) ? 1440 : 0);
export function streamMinutes(event?: EventDraft | null): number {
  const {streamTime, streamEnd, raceTime} = streamDetails(event),
    from = streamStart(streamTime, raceTime);
  return from && streamEnd ? (minutesOf(streamEnd) - minutesOf(from) + 1440) % 1440 || 1440 : 0;
}
// « 19h45 ».
export const hourLabel = (time: unknown): string => String(time || '').replace(':', 'h');
// « 19h45–23h », « 21h », « jusqu’à 23h »: when a stream is live, short (Nathan 2026-11-02: start and end on the calendar).
const shortHour = (time: string) => hourLabel(time).replace(/h00$/, 'h');
export const streamSpan = (start?: string, end?: string): string =>
  start && end ? `${shortHour(start)}–${shortHour(end)}` : start ? shortHour(start) : end ? `jusqu’à ${shortHour(end)}` : '';

const STREAM_HOSTS = ['twitch.tv', 'youtube.com', 'youtu.be', 'kick.com'];
// A channel name (« tondeuz » = Twitch) or the address of a Twitch, YouTube or Kick channel. Null when invalid.
export function streamUrl(raw: unknown): string | null {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  if (/^@?[a-zA-Z0-9_]{2,25}$/.test(text)) return `https://www.twitch.tv/${text.replace(/^@/, '').toLowerCase()}`;
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www\.|m\.)/, '');
  if (!STREAM_HOSTS.includes(host) || url.pathname.length < 2 || text.length > 200) return null;
  url.protocol = 'https:';
  return url.toString();
}
// « Twitch », « YouTube », « Kick »: the platform of a stream address, to name the link.
export function streamPlatform(url: unknown): string {
  const host = URL.canParse(String(url || '')) ? new URL(String(url)).hostname.replace(/^www\./, '') : '';
  return /(^|\.)twitch\.tv$/.test(host)
    ? 'Twitch'
    : /(^|\.)(youtube\.com|youtu\.be)$/.test(host)
      ? 'YouTube'
      : /(^|\.)kick\.com$/.test(host)
        ? 'Kick'
        : 'le stream';
}

// « Annoncer un stream » during an endurance start the community streams (« Je streame ce départ »): the same stream,
// told once, by the endurance (Nathan, 2026-11-08: « STREAMS 13H30 & 14H00 » for one stream). startsAt: the stream's
// start; starts: [{startsAt, endsAt}] of the streamed endurance starts. A stream from 3 h before such a start to its end
// is the endurance's.
const MERGE_BEFORE = 3 * 3600000;
export const streamDuringEndurance = (startsAt: unknown, starts: {startsAt: unknown; endsAt?: unknown}[]): boolean =>
  Number.isFinite(Number(startsAt)) &&
  starts.some(
    start => Number(startsAt) >= Number(start.startsAt) - MERGE_BEFORE && Number(startsAt) <= Number(start.endsAt || start.startsAt)
  );

// « Annoncer un stream » of a race shown elsewhere (an event of the calendar): the same race, told once, with its stream
// (Nathan, 2026-11-11). stream: {name, startsAt, time ('HH:MM' of startsAt), raceSim, raceTime}; race: {name, sim, startsAt}.
// Same race: the same name that day, the same sim with a start within an hour of the stream's race (or stream) time,
// or any race starting at the stream's race time (± 15 min).
const clock = (time: unknown) => {
  const [hours, mins] = String(time || '')
    .split(':')
    .map(Number);
  return hours * 60 + mins;
};
// The same race told twice (an event of the calendar and an endurance, or a stream and its race): same name, case aside.
export const sameRaceName = (a: unknown, b: unknown): boolean => Boolean(raceNameKey(a)) && raceNameKey(a) === raceNameKey(b);
const raceNameKey = (value: unknown) =>
  String(value || '')
    .trim()
    .toLowerCase();
// An event of the calendar for the same race as an endurance start: same name, starting within the hour. Told once,
// by the endurance (calendar and morning announcement alike).
export const isEnduranceTwin = (event: NamedStart, endurance: NamedStart): boolean =>
  sameRaceName(event.name, endurance.name) && Math.abs(Number(event.startsAt) - Number(endurance.startsAt)) < 3600000;
export function streamIsRace(
  stream: NamedStart & {time?: string; raceSim?: string; raceTime?: string},
  race: NamedStart & {sim?: string}
): boolean {
  const at = Number(stream.startsAt),
    shift = stream.raceTime && stream.time ? (clock(stream.raceTime) - clock(stream.time)) * 60000 : 0;
  const target = at + (Number.isFinite(shift) ? shift : 0),
    near = Math.abs(Number(race.startsAt) - target);
  return (
    Number.isFinite(near) &&
    ((sameRaceName(stream.name, race.name) && near <= 12 * 3600000) ||
      (Boolean(stream.raceSim) && stream.raceSim === race.sim && near <= 3600000) ||
      (Boolean(stream.raceTime) && near <= 15 * 60000))
  );
}

// « Je streame ce départ »: an end before the start is the next morning. After 6h it is a mistake, unless the race itself
// lasts that long (12 h from 20h: until 8h30).
export const entryStreamEndWrong = (start: string, end: string, raceMinutes: number): boolean =>
  Boolean(start && end) &&
  (end === start || (end < start && end > '06:00' && minutesOf(end) - minutesOf(start) + 1440 > raceMinutes + 180));
