// The « Accueil » made for TDZ (tdz.html), after La Praline's own mock-up (Nathan 2026-12-24): « / » for a visitor who is
// not signed in, on TDZ's site only. A member keeps the calendar there, and finds this page at /tdz.
import type {Community, Env, Row} from './types.ts';
import {isDevelopment} from './dev-environment.ts';
import {hasSessionCookie} from './core.ts';
import {soloRacesEnabled} from './community.ts';
import {CIRCUITS, SIMS, parisHour, simForEvent} from '../shared/catalog.ts';
import {shortCircuitName} from '../shared/circuit-names.ts';
import {grindfestEnabled, isGrindfest} from '../shared/grindfest.ts';

const TDZ_PATH = '/tdz';
const asksTdzPage = (pathname: string) => /^\/tdz(?:\.html)?\/?$/.test(pathname);

// The page to serve instead of the one asked, a way back to « / » when this community has no such page, or null.
export function tdzHome(request: Request, env: Env, community: Community | null): Request | Response | null {
  if (!['GET', 'HEAD'].includes(request.method)) return null;
  const url = new URL(request.url),
    tdz = community?.slug === 'tdz';
  const page = () => new Request(new URL(TDZ_PATH, url), request);
  // Dev has no visitor (everyone signs in): the page is tried at its address.
  if (asksTdzPage(url.pathname)) return tdz || isDevelopment(env) ? page() : new Response(null, {status: 302, headers: {Location: '/'}});
  // ?auth=error: the calendar's page explains a refused sign-in. ?accueil: the choice of the simulator.
  if (!tdz || url.pathname !== '/' || url.searchParams.has('auth') || url.searchParams.has('accueil')) return null;
  return hasSessionCookie(request, env) ? null : page();
}

export interface NextEvent {
  when: string;
  what: string;
}
const day = new Intl.DateTimeFormat('fr-FR', {timeZone: 'Europe/Paris', weekday: 'long', day: 'numeric', month: 'long'});

// The next event a newcomer can join, shown without signing in (Nathan 2026-12-24): its day, game, circuits and number of
// entries, never a pilot, a password or a note. Neither a SAFE event, nor a stream, nor a race called off.
export async function nextEvent(env: Env, community: Community | null, at = Date.now()): Promise<NextEvent | null> {
  if (!env.DB || !community || !soloRacesEnabled(env, community)) return null;
  const rows: Row[] =
    (
      await env.DB.prepare(
        `SELECT id,name,sim,circuit,rounds,departures,details FROM events
        WHERE community_id=? AND last_start>? AND format='solo' AND access='open' AND COALESCE(sim,'')<>'stream'
          AND schedule_pending=0 AND official_schedule_status IS NULL ORDER BY last_start LIMIT 20`
      )
        .bind(community.id, at)
        .all()
    ).results || [];
  const gridfest = grindfestEnabled(community, isDevelopment(env));
  const [next] = rows
    .filter(event => gridfest || !isGrindfest(event))
    .flatMap(event =>
      (JSON.parse(event.departures || '[]') as Row[])
        .filter(departure => departure.tbd !== true && Number(departure.startsAt) > at)
        .map(departure => ({event, startsAt: Number(departure.startsAt)}))
    )
    .sort((a, b) => a.startsAt - b.startsAt);
  if (!next) return null;
  const {event, startsAt} = next;
  const entered = await env.DB.prepare(
    "SELECT COUNT(DISTINCT COALESCE(participant_id,id)) AS count FROM registrations WHERE event_id=? AND status<>'unavailable'"
  )
    .bind(event.id)
    .first();
  const count = Number(entered?.count || 0);
  const game = SIMS.find(sim => sim.id === simForEvent(event))?.short || '';
  const rounds = (JSON.parse(event.rounds || '[]') as Row[]).map(round => String(round.circuit || ''));
  const circuits = [...new Set(rounds.length ? rounds : [String(event.circuit || '')])]
    .map(id => shortCircuitName(id, CIRCUITS.find(circuit => circuit.id === id)?.name || id))
    .filter(Boolean);
  return {
    when: `${day.format(startsAt).replace(/\b1 /, '1er ')} · ${parisHour(startsAt)}`,
    what: [
      event.name.toLowerCase().includes(game.toLowerCase()) ? event.name : `${event.name} · ${game}`,
      circuits.slice(0, 3).join(', '),
      count ? `${count} inscrit${count > 1 ? 's' : ''}` : ''
    ]
      .filter(Boolean)
      .join(' · ')
  };
}
export const nextEventHtml = ({when, what}: NextEvent) =>
  `<h2>Prochain évent</h2><p class="next-when">${escaped(when)}</p><p>${escaped(what)}</p>`;
const escaped = (text: string) => text.replace(/[&<>"]/g, character => `&#${character.charCodeAt(0)};`);

// The page with its next event. It changes with the calendar: never kept as is.
export async function withNextEvent(response: Response, env: Env, community: Community | null) {
  if (response.status !== 200 || typeof HTMLRewriter === 'undefined') return response;
  const next = await nextEvent(env, community).catch(() => null);
  const page = new Response(response.body, response);
  page.headers.delete('ETag');
  page.headers.delete('Last-Modified');
  page.headers.set('Cache-Control', 'no-cache');
  if (!next) return page;
  return new HTMLRewriter()
    .on('#next-event', {
      element(slot: {setInnerContent(content: string, options: {html: boolean}): unknown}) {
        slot.setInnerContent(nextEventHtml(next), {html: true});
      }
    })
    .transform(page);
}
