// What Discord (and the others) shows of a link to the site: Open Graph tags put in the page. Anyone who has the link sees
// them, signed in or not: the race's name, day, starts, simulator and categories, never a pilot, a crew, a number of
// entries or a password (Nathan 2026-12-24). A race not published yet, or of another community: the community's preview.
import type {Community, Env, Row} from './types.ts';
import {appearanceOf} from './community.ts';
import {CIRCUITS, SIMS, gameForEvent, simForEvent} from '../shared/catalog.ts';
import {linkedRace, readRacePath} from '../shared/race-link.ts';
import type {RaceLink} from '../shared/race-link.ts';

const SITE_NAME = 'Endurance Manager';
const SITE_TEXT = 'Inscriptions, disponibilités et équipages pour les courses d’endurance sur Le Mans Ultimate et iRacing.';
const COMMUNITY_TEXT = 'Le calendrier de la communauté, les inscriptions et les équipages.';
const TDZ_HOME = {
  title: 'L’univers de La Praline · TDZ',
  text: 'Créateur de la communauté des Tondeuz Agazon.',
  image: {url: '/images/tdz/la-praline.webp', width: 658, height: 659, small: true}
};
const BAND = {width: 1280, height: 240};

interface Picture {
  url: string;
  width?: number;
  height?: number;
  // Shown small, beside the text: a logo.
  small?: boolean;
}
export interface Preview {
  site: string;
  title: string;
  text: string;
  image: Picture;
  // X only: a taller picture of the circuit, the sides of the band would be cut there (Nathan 2026-12-29).
  tall?: string;
}

// Pages with an address of their own, all served by the game page (front/app/router.ts opens the right one).
export function isAppAddress(request: Request) {
  const url = new URL(request.url);
  if (!['GET', 'HEAD'].includes(request.method)) return false;
  if (url.pathname === '/') return !url.searchParams.has('accueil');
  return /^\/(?:time-attack|solo)\/?$/.test(url.pathname) || Boolean(readRacePath(url.pathname));
}
// The robots that draw the previews do not always say that they accept a page.
export const asksPage = (request: Request) =>
  (request.headers.get('Accept') || '').includes('text/html') ||
  /bot|facebookexternalhit|whatsapp/i.test(request.headers.get('User-Agent') || '');

export async function raceOfLink(env: Env, link: RaceLink): Promise<Row | null> {
  // An id starts with 8 characters before its first dash: the index of the ids is enough to find it.
  const start = link.code.slice(0, 8);
  const rows =
    (
      await env.DB.prepare(
        'SELECT id,name,sim,circuit,categories,departures,schedule_pending,community_id FROM events WHERE id>=? AND id<? ORDER BY id LIMIT 20'
      )
        .bind(start, start + 'g')
        .all()
    ).results || [];
  return linkedRace(rows as (Row & {id: string})[], link) || null;
}

const day = new Intl.DateTimeFormat('fr-FR', {timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long'});
const date = new Intl.DateTimeFormat('fr-FR', {timeZone: 'Europe/Paris', day: 'numeric', month: 'long'});
const time = new Intl.DateTimeFormat('fr-FR', {timeZone: 'Europe/Paris', hour: 'numeric', minute: '2-digit', hourCycle: 'h23'});
const first = (label: string) => label.replace(/\b1 /, '1er ');
const capital = (label: string) => label.charAt(0).toUpperCase() + label.slice(1);
const hour = (at: number) => time.format(at).replace(':', 'h').replace(/h00$/, 'h');
const list = (values: string[]) => (values.length > 1 ? `${values.slice(0, -1).join(', ')} et ${values.at(-1)}` : values[0]);
function parsed(value: unknown): any[] {
  try {
    const read = JSON.parse(String(value));
    return Array.isArray(read) ? read : [];
  } catch {
    return [];
  }
}
// « Samedi 2 janvier · départs 15h, 19h et 21h », « Du 2 au 4 janvier · 5 départs ».
function whenText(race: Row) {
  const departures = parsed(race.departures)
    .map(item => ({at: Number(item?.startsAt), pending: Boolean(race.schedule_pending) || item?.tbd === true}))
    .filter(item => item.at > 0)
    .sort((a, b) => a.at - b.at);
  if (!departures.length) return '';
  const count = departures.length,
    from = departures[0].at,
    to = departures[count - 1].at;
  const pending = departures.every(item => item.pending);
  if (date.format(from) !== date.format(to)) {
    const [startDay, startMonth] = first(date.format(from)).split(' '),
      end = first(date.format(to));
    return `Du ${startDay}${end.endsWith(` ${startMonth}`) ? '' : ` ${startMonth}`} au ${end} · ${pending ? 'horaires à confirmer' : `${count} départs`}`;
  }
  const starts =
    pending || departures.some(item => item.pending)
      ? 'horaire à confirmer'
      : count > 6
        ? `${count} départs`
        : `départ${count > 1 ? 's' : ''} ${list(departures.map(item => hour(item.at)))}`;
  return `${capital(first(day.format(from)))} · ${starts}`;
}
function raceText(race: Row) {
  const sim = simForEvent(race),
    categories = parsed(race.categories).filter(item => typeof item === 'string');
  const what = [sim === 'stream' ? '' : SIMS.find(item => item.id === sim)?.short, categories.slice(0, 8).join(', ')].filter(Boolean);
  return [whenText(race), what.join(' · ')].filter(Boolean).join('\n');
}
// The pictures of the circuit; none for a surprise, a circuit to come or a simulator without pictures.
function circuitPicture(id: string, lmu: string, iracing: string): string | null {
  const circuit = CIRCUITS.find(item => item.id === id);
  if (!circuit || circuit.random || id.endsWith('-tbd')) return null;
  const file = circuit.assetId || circuit.id;
  return `/images/endurance/${file.startsWith('iracing-') ? iracing : lmu}/${file}.webp`;
}
// The band, as on the site, and the picture for X.
export const circuitBand = (id: string) => circuitPicture(id, 'lmu-pano', 'iracing-band');
export const circuitTall = (id: string) => circuitPicture(id, 'lmu-share', 'iracing-pano');

// `community`: null on the main address, which presents the site itself.
export function previewOf(community: Community | null, pathname: string, race: Row | null): Preview {
  const look = community ? appearanceOf(community) : null;
  const logo: Picture = {url: look?.logoUrl || '/images/app-icon-512.png', small: true};
  const site = community?.name || SITE_NAME;
  if (race) {
    const circuit = String(race.circuit || ''),
      band = circuitBand(circuit);
    return {
      site,
      title: race.name,
      text: raceText(race),
      ...(band ? {image: {url: band, ...BAND}, tall: circuitTall(circuit)!} : {image: logo})
    };
  }
  // The « Accueil » made for TDZ (tdz.html): its own title, sentence and portrait.
  if (community?.slug === 'tdz' && /^\/(?:tdz\/?)?$/.test(pathname)) return {site: SITE_NAME, ...TDZ_HOME};
  const image: Picture = !community
    ? {url: '/images/endurance-manager-banner.webp', width: 2048, height: 512}
    : look?.bannerUrl
      ? {url: look.bannerUrl}
      : logo;
  const text = community ? look?.tagline || COMMUNITY_TEXT : SITE_TEXT;
  if (/^\/time-attack\/?$/.test(pathname)) return {site, title: 'Time Attack', text: 'Le défi du mois et les meilleurs chronos.', image};
  if (/^\/solo\/?$/.test(pathname)) return {site, title: 'Courses Solo', text: 'Les courses et championnats de Le Mans Ultimate.', image};
  return {site: SITE_NAME, title: site, text, image};
}

const attribute = (value: unknown) =>
  String(value ?? '').replace(
    /[&<>"]/g,
    character => (({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}) as Record<string, string>)[character]
  );
export function previewTags(preview: Preview, url: URL) {
  const {image} = preview;
  const tags: [string, string, unknown][] = [
    ['property', 'og:type', 'website'],
    ['property', 'og:locale', 'fr_FR'],
    ['property', 'og:site_name', preview.site],
    ['property', 'og:title', preview.title],
    ['property', 'og:description', preview.text],
    ['property', 'og:url', url.origin + url.pathname],
    ['property', 'og:image', new URL(image.url, url).href],
    ['property', 'og:image:width', image.width],
    ['property', 'og:image:height', image.height],
    ['name', 'twitter:card', image.small ? 'summary' : 'summary_large_image'],
    ['name', 'twitter:image', preview.tall && new URL(preview.tall, url).href]
  ];
  return tags
    .filter(([, , content]) => content)
    .map(([kind, name, content]) => `<meta ${kind}="${name}" content="${attribute(content)}">`)
    .join('');
}

const PREVIEW_BOT = /bot|facebookexternalhit|whatsapp|discord|twitter|slack|telegram/i;
const isPreviewPage = (pathname: string) =>
  pathname === '/' || /^\/(?:lmu|iracing|events|time-attack|solo|tdz)\/?$/.test(pathname) || Boolean(readRacePath(pathname));

// `site`: the community of the address, whose races and the official ones are the only ones shown.
export async function withLinkPreview(
  request: Request,
  env: Env,
  response: Response,
  {community, site}: {community: Community | null; site: () => Promise<Community | null>}
) {
  const url = new URL(request.url);
  if (
    !['GET', 'HEAD'].includes(request.method) ||
    response.status !== 200 ||
    !(response.headers.get('Content-Type') || '').includes('text/html') ||
    typeof HTMLRewriter === 'undefined' ||
    (!isPreviewPage(url.pathname) && !PREVIEW_BOT.test(request.headers.get('User-Agent') || ''))
  )
    return response;
  const link = readRacePath(url.pathname);
  const race = link && env.DB ? await raceOfLink(env, link).catch(() => null) : null;
  const shown = race && (race.community_id === 'official' || race.community_id === (community || (await site()))?.id) ? race : null;
  const tags = previewTags(previewOf(community, url.pathname, shown), url);
  const accent = community && /discordbot/i.test(request.headers.get('User-Agent') || '') ? appearanceOf(community).accent : null;
  const page = new Response(response.body, response);
  page.headers.delete('ETag');
  page.headers.delete('Last-Modified');
  if (!/no-store/.test(page.headers.get('Cache-Control') || '')) page.headers.set('Cache-Control', 'no-cache');
  let rewriter = new HTMLRewriter().on('head', {
    element(head: any) {
      head.append(tags, {html: true});
    }
  });
  // The simulator of the race, known before the page starts (front/game-context.ts).
  if (shown)
    rewriter = rewriter.on('html', {
      element(html: any) {
        html.setAttribute('data-game', gameForEvent(shown));
      }
    });
  // The coloured edge of Discord's preview; elsewhere the same tag colours the phone's browser.
  if (accent)
    rewriter = rewriter.on('meta[name="theme-color"]', {
      element(meta: any) {
        meta.setAttribute('content', accent);
      }
    });
  return rewriter.transform(page);
}
