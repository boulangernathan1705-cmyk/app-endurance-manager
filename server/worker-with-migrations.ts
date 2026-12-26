import type {Actor, Community, Env, Row} from './types.ts';
import worker from './worker.ts';
import {purgeAgendaLinks} from './agenda.ts';
import {purgeAlerts, sendAlerts} from './alerts.ts';
import {followAllCrewCalls, followCrewCalls} from './crew-calls.ts';
import {homePage} from './home.ts';
import {tdzHome, withNextEvent} from './tdz-home.ts';
import {isWeeklyDiscordMutation, mutationTarget} from './discord-weekly-format.ts';
import {syncWeeklyDiscord, syncDueRecaps} from './discord-weekly.ts';
import {cleanup, communityLabel, origin, privateDevelopment, devAccountAllowed, identity} from './core.ts';
import {importNextCommunity, syncIracingEvents} from './iracing-import.ts';
import {lmuAutoSyncDue, syncLmuEvents} from './lmu-sync.ts';
import {refreshShowcaseIfDue} from './demo.ts';
import {refreshMemberships} from './access.ts';
import {checkAccessRoles} from './accesses.ts';
import {solicitEventReviews, purgeEventDiscussions} from './event-reviews.ts';
import {purgeStreamReviews} from './stream-reviews.ts';
import {purgeUnifiedFeedback} from './event-feedback.ts';
import {purgeNotifications} from './notifications.ts';
import {cleanupEventRecaps, addThreadMembers} from './recap-discord.ts';
import {syncCrewDiscord, cleanupOrphanCrewDiscord} from './crew-discord.ts';
import {syncAnnouncements} from './discord-announce.ts';
import {syncTimeAttackAnnouncements} from './time-attack-discord.ts';
import {syncCalendarPings} from './discord-calendar-ping.ts';
import {allCommunities, currentCommunity, communityById, communitySlug, appearanceOf} from './community.ts';
import {isDevelopment, devRobots, markDevelopmentResponse, withoutProductionCookies} from './dev-environment.ts';
import {isCommunityPage, freshPageRequest, withCommunityLook, framedForPreview} from './community-look.ts';
import {isAppAddress, withLinkPreview} from './link-preview.ts';
import {cleanCrewRequestCards} from './crew-request-discord.ts';
import {retryGridfestPasswords} from './gridfest-discord.ts';
import {publishDue, purgeDrafts, remindUnpublished} from './planning.ts';
import {enqueueGoogleAgendaForCommunity, flushGoogleAgendaOutbox, purgeExpiredGoogleAgendaStates} from './google-agenda-sync.ts';
// The team's live room of the mur des stands (Durable Object, binding LIVE in the wrangler files).
export {LiveRoom} from './live.ts';

async function runWeeklySync(env: Env, community: Community, eventId: string | null = null): Promise<Row> {
  return syncWeeklyDiscord(env, Date.now(), community, eventId);
}
// The race changed by a request, read before it runs (a deleted entry or crew can no longer be looked up).
export async function discordMutationTarget(env: Env, request: Request) {
  const target = mutationTarget(request);
  if (!target) {
    if (request.method === 'POST' && /\/api\/(?:events|races)$/.test(new URL(request.url).pathname)) {
      try {
        if ((await request.clone().json<Row>()).official === true) return {eventId: null, communityId: null, shared: true};
      } catch {}
    }
    return null;
  }
  if (target.kind === 'events') {
    // Official race entries can belong to a different community than the current site.
    let communityId = null;
    if (/^(POST .*\/(registrations|crews)|PUT .*\/entries)$/.test(`${request.method} ${new URL(request.url).pathname}`)) {
      try {
        const input = await request.clone().json<Row>();
        communityId = input.communityId || null;
        // Entries already there keep their community (server/entries.ts), read before they are removed.
        const known = [input.items, input.remove].flat().find(item => item?.id)?.id;
        if (known)
          communityId =
            (await env.DB.prepare('SELECT community_id FROM registrations WHERE id=?').bind(String(known)).first())?.community_id ||
            communityId;
      } catch {}
    }
    const direct = /\/api\/(?:events|races)\/[^/]+(?:\/official)?$/.test(new URL(request.url).pathname);
    if (direct) {
      const event = await env.DB.prepare('SELECT community_id FROM events WHERE id=?').bind(target.id).first();
      if (event?.community_id === 'official' || /\/official$/.test(new URL(request.url).pathname))
        return {eventId: target.id, communityId, shared: true};
    }
    return {eventId: target.id, communityId};
  }
  try {
    // Read before deletion; the registration/crew determines which Discord must be updated.
    const row = await env.DB.prepare(`SELECT event_id,community_id FROM ${target.kind} WHERE id=?`).bind(target.id).first();
    return row ? {eventId: row.event_id, communityId: row.community_id} : null;
  } catch {
    return null;
  }
}

// After a change of races or entries: this community's Discord is noted, and followed within 2 minutes (flushDiscord).
export function queueWeeklySync(
  env: Env,
  ctx: ExecutionContext,
  request: Request,
  eventId: string | null = null,
  communityId: string | null = null,
  shared = false
) {
  if (!env?.DB || !ctx?.waitUntil) return;
  // Official race changes affect every configured Discord, not just the editing site.
  if (shared) {
    const at = Date.now();
    ctx.waitUntil(
      env.DB.batch([
        env.DB.prepare(
          `INSERT INTO discord_pending(community_id,event_id,queued_at)
        SELECT community_id,?,? FROM community_recap_settings WHERE enabled=1
        ON CONFLICT(community_id) DO UPDATE SET event_id=excluded.event_id`
        ).bind(eventId, at),
        ...(eventId
          ? [
              env.DB.prepare(
                `INSERT INTO discord_pending_races(community_id,event_id,queued_at)
        SELECT community_id,?,? FROM community_recap_settings WHERE enabled=1
        ON CONFLICT(community_id,event_id) DO UPDATE SET queued_at=excluded.queued_at`
              ).bind(eventId, at)
            ]
          : [])
      ]).catch(error => console.error('Discord shared sync failed', error.message))
    );
    return;
  }
  ctx.waitUntil(
    (communityId ? communityById(env, communityId) : currentCommunity(env, request))
      .then(async community => {
        if (!community) return;
        const at = Date.now();
        await env.DB.batch([
          env.DB.prepare(
            'INSERT INTO discord_pending(community_id,event_id,queued_at) VALUES(?,?,?) ON CONFLICT(community_id) DO UPDATE SET event_id=excluded.event_id'
          ).bind(community.id, eventId, at),
          // Every race changed is remembered, not only the last one (server/recap-discord.ts, syncLocked).
          ...(eventId
            ? [
                env.DB.prepare(
                  'INSERT INTO discord_pending_races(community_id,event_id,queued_at) VALUES(?,?,?) ON CONFLICT(community_id,event_id) DO UPDATE SET queued_at=excluded.queued_at'
                ).bind(community.id, eventId, at)
              ]
            : [])
        ]);
      })
      .catch(error => {
        console.error('Discord sync failed', error instanceof Error ? error.message : 'unknown');
      })
  );
}
// The communities noted since the last pass, the oldest first: one recap pass and one crews pass each, whatever the
// number of changes (several entries in a minute make one edit on Discord).
export async function flushDiscord(env: Env, limit = 3) {
  const rows =
    (await env.DB.prepare('SELECT community_id,event_id FROM discord_pending ORDER BY queued_at LIMIT ?').bind(limit).all()).results || [];
  for (const row of rows) {
    // Taken off first: a change during the pass notes it again for the next one.
    await env.DB.prepare('DELETE FROM discord_pending WHERE community_id=?').bind(row.community_id).run();
    const community = await communityById(env, row.community_id);
    if (!community) continue;
    const result = await runWeeklySync(env, community, row.event_id).catch((error): Row => {
      console.error('Discord weekly sync failed', error instanceof Error ? error.message : 'unknown');
      return {ok: false};
    });
    // A failed or locked pass must not lose the update. A concurrent new change wins;
    // otherwise retry at the back of the queue so other communities can still advance.
    if (!result?.ok || result.queued || result.partial || result.more) {
      await env.DB.prepare(
        'INSERT INTO discord_pending(community_id,event_id,queued_at) VALUES(?,?,?) ON CONFLICT(community_id) DO NOTHING'
      )
        .bind(row.community_id, row.event_id, Date.now())
        .run();
    }
    // « Chercher un pilote »: posted once the race's thread is open, then as its crew changes.
    await followCrewCalls(env, community).catch(error =>
      console.error('Crew calls failed', error instanceof Error ? error.message : 'unknown')
    );
    // The voices of its crews on Discord follow (a new pilot, another car…).
    if (community.modules?.crewChannels === true)
      await syncCrewDiscord(env, Date.now(), {community, requests: 6}).catch(error =>
        console.error('Crew Discord sync failed', error instanceof Error ? error.message : 'unknown')
      );
  }
  return rows.length;
}

// Logo of the community whose site this is (the icon of its Discord server), or null on the main site.
async function communityLogo(request: Request, env: Env) {
  let community = null;
  try {
    community = await currentCommunity(env, request);
  } catch {}
  const onCommunitySite = Boolean(community && communityLabel(new URL(request.url), env));
  return {community: onCommunitySite ? community : null, logo: onCommunitySite ? appearanceOf(community!).logoUrl : null};
}

// Installable app. On a community's site, its icons are the icon of its Discord server only (phones and
// computers otherwise pick the site's logo, maskable or same address); the icon's id in the address makes a new
// Discord icon a new file.
async function appManifest(request: Request, env: Env) {
  const {community, logo} = await communityLogo(request, env);
  const version = logo ? logo.match(/\/([a-f0-9_]+)\.png/)?.[1] || '' : '';
  const icons = logo
    ? [192, 512].map(size => ({src: `/app-icon.png?size=${size}&v=${version}`, sizes: `${size}x${size}`, type: 'image/png'}))
    : [
        {src: '/images/app-icon-192.png', sizes: '192x192', type: 'image/png'},
        {src: '/images/app-icon-512.png', sizes: '512x512', type: 'image/png'},
        {src: '/images/app-icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable'}
      ];
  const manifest = {
    id: '/',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    lang: 'fr',
    background_color: '#0a0b0c',
    theme_color: '#0a0b0c',
    name: community ? `${community.name} · Endurance Manager` : 'Endurance Manager',
    short_name: community ? community.shortName : 'Endurance',
    description: 'Organisation des courses d’endurance simracing : inscriptions, disponibilités et équipages.',
    icons
  };
  return new Response(JSON.stringify(manifest), {
    headers: {'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'public, max-age=3600'}
  });
}

// The app's icon at the site's own address (home screen of the iPhone, installed app): the community's
// Discord icon, or the site's logo when there is none or Discord does not answer.
async function appIcon(request: Request, env: Env) {
  const url = new URL(request.url),
    size = [180, 512].includes(Number(url.searchParams.get('size'))) ? Number(url.searchParams.get('size')) : 192;
  const {logo} = await communityLogo(request, env);
  if (logo) {
    const image = await fetch(logo.replace('size=256', `size=${size > 256 ? 512 : 256}`), {
      cf: {cacheTtl: 86400, cacheEverything: true}
    }).catch(() => null);
    if (image?.ok) return new Response(image.body, {headers: {'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400'}});
  }
  return env.ASSETS.fetch(new Request(new URL(`/images/app-icon-${size}.png`, url)));
}

function communityNotFound() {
  const page = `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Communauté introuvable · ENDURANCE MANAGER</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0d0f;color:#e6ecea;font-family:system-ui,sans-serif;text-align:center;padding:24px}main{max-width:520px}h1{font-size:28px;margin:0 0 12px}p{color:#c7d0d4;line-height:1.6}</style></head>
<body><main><h1>Communauté introuvable</h1><p>Aucune communauté n’existe à cette adresse. Vérifie le lien qu’on t’a donné, ou demande-le aux administrateurs de ta communauté.</p></main></body></html>`;
  return new Response(page, {
    status: 404,
    headers: {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex'}
  });
}

// HTML pages carry "no-transform": Cloudflare then injects no script of its own (JavaScript detections), which
// our CSP (script-src 'self') would block with an error on every page.
export function withoutEdgeScripts(response: Response) {
  if (!(response.headers.get('Content-Type') || '').includes('text/html')) return response;
  const kept = new Response(response.body, response),
    cache = kept.headers.get('Cache-Control');
  if (!/no-transform/i.test(cache || '')) kept.headers.set('Cache-Control', cache ? `${cache}, no-transform` : 'no-transform');
  return kept;
}

// Keep the existing crews and maintenance slots. Previously idle minutes can drain the durable Discord queue
// or the Monday rollover, without running a second Discord batch in the same invocation.
export function scheduledJob(minute: number) {
  if (minute % 2 === 0) return 'discord';
  if (minute % 10 === 1 || minute % 10 === 5) return 'crews';
  return [7, 23, 37, 53].includes(minute) ? 'maintenance' : 'discord-fast';
}

// Reserve turns for each kind of work, rather than letting a busy announcement/queue starve the others.
// Fast slots never run the expensive background maintenance. A reserved slot falls through when it has no work.
export function discordPassOrder(minute: number) {
  if (scheduledJob(minute) === 'discord-fast') return minute % 4 === 3 ? ['week', 'queue', 'pending'] : ['queue', 'week', 'pending'];
  const preferred = {0: 'announce', 2: 'queue', 4: 'week', 6: 'ping', 8: Math.floor(minute / 10) % 2 ? 'members' : 'pending'}[minute % 10];
  const order = ['week', 'queue', 'announce', 'ping', 'pending', 'members'];
  return preferred ? [preferred, ...order.filter(task => task !== preferred)] : [];
}

// The private DEV login page is intentionally standalone: no public assets or community data.
export function privateDevDenied(request: Request, user: Actor['user']) {
  const url = new URL(request.url);
  const denied = Boolean(user) || url.searchParams.get('auth') === 'denied';
  const status = denied ? 403 : 401;
  const message = denied
    ? 'Ce compte Discord ne dispose pas d’un accès à cet environnement.'
    : 'Cet environnement est réservé aux administrateurs et testeurs autorisés.';
  const headers = {'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff'};
  if (request.method === 'GET' && (url.pathname === '/' || (request.headers.get('Accept') || '').includes('text/html'))) {
    return new Response(
      `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Accès privé · Endurance Manager</title><body style="background:#0b0d0f;color:#e6ecea;font:16px system-ui;padding:32px"><main><h1>Endurance Manager — DEV privé</h1><p>${message}</p><p><a style="color:#5fd3dc" href="/api/auth/discord?return=%2F">Se connecter avec Discord</a></p></main></body></html>`,
      {
        status,
        headers: {
          ...headers,
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"
        }
      }
    );
  }
  return Response.json({error: message}, {status, headers});
}
export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const pathname = new URL(request.url).pathname;
    const development = isDevelopment(env);
    if (development) request = withoutProductionCookies(request);
    if (privateDevelopment(env)) {
      if (pathname === '/robots.txt' && ['GET', 'HEAD'].includes(request.method)) return devRobots();
      // OAuth is the only public login flow. Plugin calls authenticate their own keys
      // and use communityAccess, which applies the very same private allowlist.
      const oauth = request.method === 'GET' && ['/api/auth/discord', '/api/auth/discord/callback'].includes(pathname);
      const plugin = pathname.startsWith('/api/combos/plugin/');
      if (!oauth && !plugin) {
        const actor = await identity(request, env);
        if (!actor.user || !devAccountAllowed(env, actor.user.id)) return privateDevDenied(request, actor.user);
      }
    }
    // A page of a community's site: its look is put in the page itself (server/community-look.ts).
    const lookOf =
      env?.DB && isCommunityPage(request, communityLabel(new URL(request.url), env))
        ? await currentCommunity(env, request).catch(() => null)
        : null;
    const asked = request;
    const preview = (page: Response) =>
      withLinkPreview(asked, env, page, {community: lookOf, site: () => currentCommunity(env, asked).catch(() => null)});
    // « / », a race, Time Attack, Courses Solo: the game page, which opens the page its address names.
    // The « Accueil » made for TDZ, for those who are not signed in (server/tdz-home.ts).
    const own = tdzHome(request, env, lookOf);
    if (own instanceof Response) return own;
    const appAddress = !own && isAppAddress(request);
    if (own) request = freshPageRequest(own);
    if (lookOf || appAddress) request = freshPageRequest(request);
    if (appAddress) request = new Request(new URL('/lmu/' + new URL(request.url).search, request.url), request);
    if (development && pathname === '/robots.txt') return devRobots();
    // The former « À propos » page: its text is on the « Confidentialité » page (its #connexion and #security too).
    if (/^\/about(?:\.html)?$/.test(pathname)) return new Response(null, {status: 301, headers: {Location: '/privacy.html'}});
    if (pathname === '/manifest.webmanifest' && env?.DB) return appManifest(request, env);
    if (pathname === '/app-icon.png' && env?.DB && env?.ASSETS) return appIcon(request, env);
    // The community of the main address has no <slug>.BASE_DOMAIN of its own (e.g. commu-dev.endurance-manager.app
    // on production): only its main address serves it.
    if (
      env?.DB &&
      communityLabel(new URL(request.url), env) === communitySlug(env, null) &&
      new URL(request.url).hostname !== new URL(origin(env)).hostname
    )
      return communityNotFound();
    // A page of <slug>.BASE_DOMAIN for a community that does not exist: a plain "not found" page.
    if (
      env?.DB &&
      communityLabel(new URL(request.url), env) &&
      !pathname.startsWith('/api/') &&
      (request.headers.get('Accept') || '').includes('text/html') &&
      !lookOf &&
      !(await env.DB.prepare('SELECT 1 FROM communities WHERE slug=?')
        .bind(communityLabel(new URL(request.url), env))
        .first())
    )
      return communityNotFound();
    if (pathname === '/' && !own && !appAddress && ['GET', 'HEAD'].includes(request.method) && env?.ASSETS) {
      const home = withoutEdgeScripts(await preview(withCommunityLook(await homePage(request, env), lookOf)));
      return development ? markDevelopmentResponse(home, env) : home;
    }
    const weeklyMutation = isWeeklyDiscordMutation(request);
    const target = weeklyMutation && env?.DB ? await discordMutationTarget(env, request) : null;
    const answer = async () => {
      const page = await worker.fetch(request, env, ctx);
      return own ? withNextEvent(page, env, lookOf || (await currentCommunity(env, asked).catch(() => null))) : page;
    };
    const response = framedForPreview(asked, await preview(withCommunityLook(await answer(), lookOf)));
    if (weeklyMutation && response.ok) {
      queueWeeklySync(env, ctx, request, target?.eventId, target?.communityId, target?.shared);
      if (env?.DB && ctx?.waitUntil) {
        ctx.waitUntil(
          enqueueGoogleAgendaForCommunity(env, target?.communityId ?? null, 'mutation', Boolean(target?.shared))
            .then(queued => (queued > 0 ? flushGoogleAgendaOutbox(env, {limit: 5}) : 0))
            .catch((error: unknown) =>
              console.error('Google Agenda mutation sync failed', error instanceof Error ? error.message : 'unknown')
            )
        );
      }
    }
    // A WebSocket opening (mur des stands) goes back untouched: a copied response would lose its socket.
    if (response.status === 101) return response;
    const page = withoutEdgeScripts(response);
    if (privateDevelopment(env)) {
      const headers = new Headers(page.headers);
      headers.set('Cache-Control', 'private, no-store');
      return markDevelopmentResponse(new Response(page.body, {status: page.status, statusText: page.statusText, headers}), env);
    }
    return development ? markDevelopmentResponse(page, env) : page;
  },

  // One Cron Trigger, every minute (Cloudflare's free plan allows 5 for the whole account, shared with other Workers).
  // Each minute runs at most one job, so each run keeps its own request budget.
  async scheduled(controller: ScheduledController | undefined, env: Env, ctx: ExecutionContext) {
    if (!env?.DB) return;
    const at = new Date(controller?.scheduledTime || Date.now());
    const job = scheduledJob(at.getUTCMinutes());
    const run = (label: string, task: () => Promise<unknown>) =>
      ctx.waitUntil(task().catch((error: unknown) => console.error(label, error instanceof Error ? error.message : 'unknown')));
    // The planning's events go online at the minute chosen (one indexed read when nothing is due).
    run('Planning publication failed', () => publishDue(env, at.getTime()));
    // What the bell received, on Discord and on the devices of the pilots who asked for it.
    run('Alerts failed', () => sendAlerts(env, Math.floor(at.getTime() / 1000)));
    if (!job) return;
    // About every 5 minutes: crew vocals and race reminders.
    if (job === 'crews') {
      run('Crew Discord sync failed', () => syncCrewDiscord(env, at.getTime(), {requests: 8, largeCleanup: true}));
      run('Google Agenda outbox failed', () => flushGoogleAgendaOutbox(env, {limit: 5, atMs: at.getTime()}));
      // Gridfest MPs refused for a reason that may pass: sent again by the bot (2 pilots, at most 12 requests).
      if (!isDevelopment(env)) run('Gridfest MP retry failed', () => retryGridfestPasswords(env, Math.floor(at.getTime() / 1000)));
      return;
    }
    // One bounded Discord batch per invocation. Spare minutes serve the priority queue, week rollover and pending recap continuations.
    if (job === 'discord' || job === 'discord-fast') {
      const voices = (community: Community) =>
        community.modules?.crewChannels === true ? syncCrewDiscord(env, Date.now(), {community, requests: 6}) : null;
      const tasks: Record<string, () => Promise<unknown>> = {
        announce: async () =>
          (await syncAnnouncements(env, at.getTime())) ||
          (at.getUTCMinutes() % 10 === 0 && (await syncTimeAttackAnnouncements(env, at.getTime()))),
        ping: () => syncCalendarPings(env, at.getTime()),
        queue: () => flushDiscord(env, 1),
        week: () => syncDueRecaps(env, 1, at.getTime(), {weekTurn: true}),
        pending: () => syncDueRecaps(env, 1, at.getTime(), {pending: true, then: voices}),
        members: () => addThreadMembers(env, at.getTime(), 25)
      };
      if (env.DISCORD_BOT_TOKEN)
        ctx.waitUntil(
          (async () => {
            for (const key of discordPassOrder(at.getUTCMinutes())) if (await tasks[key]()) return;
          })().catch(error => console.error('Discord pass failed', error instanceof Error ? error.message : 'unknown'))
        );
      return;
    }
    const slot = Math.floor(at.getUTCMinutes() / 15);
    // Expired sessions, OAuth states and rate-limit counters are purged here too, not only on Discord login.
    run('Scheduled cleanup failed', () => cleanup(env));
    // Notifications of the bell older than 30 days.
    run('Notifications cleanup failed', () => purgeNotifications(env));
    run('Alerts cleanup failed', () => purgeAlerts(env));
    run('Agenda links cleanup failed', () => purgeAgendaLinks(env));
    run('Google Agenda state cleanup failed', () => purgeExpiredGoogleAgendaStates(env, Math.floor(at.getTime() / 1000)));
    run('Planning reminder failed', () => remindUnpublished(env, at.getTime()));
    run('Planning cleanup failed', () => purgeDrafts(env, at.getTime()));
    run('Event review solicitations failed', () => solicitEventReviews(env, at.getTime()));
    run('Unified feedback expiry failed', () => purgeUnifiedFeedback(env, at.getTime()));
    run('Event review expiry failed', () => purgeEventDiscussions(env, at.getTime()));
    run('Stream review expiry failed', () => purgeStreamReviews(env, at.getTime()));
    // Races changed in a community whose Discord does not follow the site (no recap set): forgotten after a day.
    run('Discord queue cleanup failed', () =>
      env.DB.prepare('DELETE FROM discord_pending_races WHERE queued_at<?')
        .bind(at.getTime() - 86400000)
        .run()
    );
    // Crew sync has its own minutes, so it is not duplicated here.
    run('Orphan crew Discord cleanup failed', () => cleanupOrphanCrewDiscord(env, at.getTime()));
    run('Event recap cleanup failed', () => cleanupEventRecaps(env, at.getTime()));
    // The Discord cards of crew requests no longer useful (start passed, pilot placed or gone).
    if (env.DISCORD_BOT_TOKEN) run('Crew request cards cleanup failed', () => cleanCrewRequestCards(env, at.getTime()));
    run('Crew calls cleanup failed', () => followAllCrewCalls(env));
    // :07 Members and Discord roles not checked for a day are checked again by the bot, a few at a time.
    if (slot === 0 && env.DISCORD_BOT_TOKEN)
      run('Membership check failed', async () => refreshMemberships(env, await allCommunities(env), 12));
    // The roles that open the site, compared with Discord: renamed, deleted or become administrator.
    if (slot === 0 && env.DISCORD_BOT_TOKEN) run('Role check failed', async () => checkAccessRoles(env, await allCommunities(env)));
    // The existing trigger checks every 30 minutes; the calendar itself is due every six hours.
    if (slot === 1 && env.IRACING_IMPORT !== 'off')
      run('iRacing calendar failed', async () => {
        const result = await importNextCommunity(env, at);
        if (result.deferred) await syncIracingEvents(env, {timestamp: at.getTime(), scheduled: true, specialOnly: true});
      });
    // :37 The weekly Discord recaps checked longest ago.
    if (slot === 2) run('Discord weekly scheduled sync failed', () => syncDueRecaps(env, 3));
    // :07 and :53: a Discord setting still being put in place (or taken off) goes on (not next to the iRacing import).
    else if (slot !== 1) run('Discord pending sync failed', () => syncDueRecaps(env, 1, at.getTime(), {pending: true}));
    if (slot === 3 && env.IRACING_IMPORT !== 'off')
      run('iRacing special event times failed', () =>
        syncIracingEvents(env, {timestamp: at.getTime(), scheduled: true, specialOnly: true})
      );
    if (slot === 3) run('Showcase refresh failed', () => refreshShowcaseIfDue(env, at));
    // Official LMU calendar: Tuesday and Thursday at 20:00 Paris time (server/lmu-sync.ts).
    if (env.LMU_SYNC !== 'off')
      run('LMU calendar failed', async () => {
        if (await lmuAutoSyncDue(env, at.getTime())) await syncLmuEvents(env, {timestamp: at.getTime(), mode: 'auto'});
      });
  }
};
