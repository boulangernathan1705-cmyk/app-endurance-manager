import type {Actor, Community, Env, Form, Row} from './types.ts';
import {communitySeason} from './season.ts';
import {grindfestAvailable, grindfestEnabled, isGrindfest} from '../shared/grindfest.ts';
import {discordInteraction} from './discord-interactions.ts';
import {oauthCallback, oauthStart} from './discord-oauth.ts';
import {announceStream} from './discord-announce.ts';
import {gridfestPasswordStatus, sendGridfestPasswords} from './gridfest-discord.ts';
import {
  HttpError,
  fail,
  now,
  id,
  token,
  hash,
  cookie,
  setCookie,
  cookieNames,
  siteOrigin,
  communityLabel,
  baseDomain,
  json,
  jsonText,
  origin,
  administrators,
  identity,
  registrationSelect,
  registrationParticipant,
  communityName,
  body,
  rateLimit,
  validateEvent,
  validateRegistration
} from './core.ts';
import {ingestClientError} from './telemetry.ts';
import {communityRequestsApi} from './community-requests.ts';
import {racesPath} from './races-path.ts';
import {eventListTag, matchesEventTag} from './event-revision.ts';
import {measureRequest} from './request-metrics.ts';
import {agendaApi, agendaFeed} from './agenda.ts';
import {alertsApi, hasAlertChannel} from './alerts.ts';
import {crewCallsApi} from './crew-calls.ts';
import {TDZ_EVENT_TYPES, normalizeTdzDetails, tdzOnly, eventsLabel} from '../shared/catalog.ts';
import {
  soloRacesEnabled,
  currentCommunity,
  appearanceOf,
  allCommunities,
  communityUrl,
  hasOwnBand,
  communitySlug,
  communityById,
  communityFromRow
} from './community.ts';
import {isDevelopment, lmuSoloAvailable} from './dev-environment.ts';
import {STREAM_SIM, joinableStream} from '../shared/stream.ts';
import {eventMinutes} from '../shared/duration.ts';
import {
  communityAccess,
  requirePermission,
  displayRole,
  ALL_PERMISSIONS,
  membershipsPermissions,
  isViewing,
  readerPermissions,
  roleAccess,
  viewedRole,
  refreshPrivateDisplayIdentity
} from './access.ts';
// Solo races: a module each community turns on or off (settings of the members page).
import {iracingSoloEnabled} from './iracing-visibility.ts';
import {communityApi} from './api-community.ts';
import {platformApi} from './api-platform.ts';
import {crewsApi, listCrewRequests} from './api-crews.ts';
import {pilotsApi, readOwnPilotProfilePrefs} from './api-pilots.ts';
import {isStreamer, registrationStream, mayStream, saveEntries} from './entries.ts';
import {OFFICIAL, eventById, actingCommunity, departureById, slotFor, can, canManageRegistration, requireShown} from './api-shared.ts';
import {listEvents, listPilotCalendar} from './event-list.ts';
import {plainSoloInput, checkNewEvent, insertEvent, tellManagersOfficialLookalike} from './event-create.ts';
import {planningApi} from './planning.ts';
import {combosApi, combosPlugin, combosEnabled} from './combos.ts';
import {pitCatalogueDownload} from './pit-catalogue.ts';

import {botRecapSettings} from './recap-discord.ts';
import {eventReviewsApi} from './event-reviews.ts';
import {unifiedFeedbackApi} from './event-feedback.ts';
import {getLmuWeeklySolo} from './lmu-sync.ts';
import {timeAttackApi, timeAttackAvailable} from './time-attack.ts';
import {notify, notificationsApi, departurePilots, eventPilots, crewPilots} from './notifications.ts';
import {officialCheck, makeOfficial} from './official-match.ts';
import {dropEmptyCommonStart, waitingMoves, askToChooseStart} from './event-departures.ts';
// "Mes communautés": the communities where the player is a member (managers: all of them), with the address of
// each site. A feature of the platform (not a community module): empty unless the player has several communities.
// His permissions in all of them are read at once (server/access.ts, membershipsPermissions).
// The showcase (community of the main address, when that address is the platform's domain) is never one of them.
function showcaseSlug(env: Env) {
  const domain = baseDomain(env);
  try {
    return domain && new URL(env.APP_ORIGIN).hostname === domain ? communitySlug(env, null) : '';
  } catch {
    return '';
  }
}
// The communities his calendar reads, with his permissions in each: those where he has « Accès »; for a platform
// manager (every permission everywhere), the same communities as his list (myCommunities), so that every address shows
// him the same calendar (Nathan 2026-12-16: the TDZ events were missing from the FMT address).
async function calendarGrants(env: Env, actor: Actor) {
  if (!actor.manager) return readerPermissions(env, actor);
  const showcase = showcaseSlug(env);
  return new Map(
    (await allCommunities(env))
      .filter(item => item.slug !== showcase || item.discordGuildId)
      .map(item => [item.id, {community: item, permissions: new Set(ALL_PERMISSIONS)}])
  );
}
async function myCommunities(env: Env, actor: Actor, community: Community, granted: Map<string, Row> | null = null) {
  const domain = baseDomain(env);
  if (!domain || !actor.user) return [];
  const permissionsOf = granted || (await readerPermissions(env, actor));
  const list = actor.manager ? await allCommunities(env) : [...permissionsOf.values()].map(item => item.community);
  const showcase = showcaseSlug(env);
  return list
    .filter(item => item.slug !== showcase || item.discordGuildId)
    .sort((x, y) => x.name.localeCompare(y.name, 'fr'))
    .map(item => {
      const permissions = actor.manager ? new Set(ALL_PERMISSIONS) : permissionsOf.get(item.id)?.permissions || new Set();
      if (!permissions.has('access')) return null;
      // What his calendar shows from this community, and where its own pages are (Time Attack, mur des stands).
      return {
        id: item.id,
        slug: item.slug,
        name: item.name,
        shortName: item.shortName,
        logoUrl: appearanceOf(item).logoUrl,
        accent: appearanceOf(item).accent,
        url: `${communityUrl(env, item)}/`,
        current: item.slug === community.slug,
        member: permissionsOf.has(item.id),
        home: item.id === actor.user!.homeCommunityId,
        bannerUrl: appearanceOf(item).bannerUrl?.replace('?', `?community=${item.slug}&`) || null,
        bannerFocus: appearanceOf(item).bannerFocus,
        ownBand: hasOwnBand(env, item),
        iracingSolo: iracingSoloEnabled(env, item),
        iracingImport: item.modules?.iracingImport === true,
        categoryEntry: item.modules?.categoryEntry === true,
        // The organisers' pages he has there (front/community-switch.ts).
        manageCrews: permissions.has('crews'),
        createRaces: permissions.has('create_race'),
        administer: permissions.has('admin'),
        combos: combosEnabled(item) && permissions.has('combos'),
        soloRaces: soloRacesEnabled(env, item),
        timeAttack: timeAttackAvailable(env, item),
        lmuWeeklySolo: lmuSoloAvailable(env) && item.modules?.lmuWeeklySolo === true
      };
    })
    .filter(item => item !== null);
}
async function api(request: Request, env: Env, ctx?: ExecutionContext) {
  if (!env.DB) fail(503, 'La base partagée n’est pas encore configurée.');
  const url = new URL(request.url),
    path = racesPath(url.pathname),
    method = request.method;
  // The main address, or a community address of the platform (BASE_DOMAIN).
  const canonical = siteOrigin(request, env);
  if (url.origin !== canonical) fail(403, 'Utilise l’adresse principale du site pour cette action.');
  // The SimHub plugin of the fiches combo (server/combos.ts): no browser, only the pilot's own key.
  if (path.startsWith('/api/combos/plugin/')) return combosPlugin(path, request, env, ctx);
  // The pilot's races, read by the calendar of his phone (server/agenda.ts): no browser either, its address is the key.
  const agenda = await agendaFeed(path, method, env, request);
  if (agenda) return agenda;
  if (!['GET', 'HEAD'].includes(method)) {
    if (request.headers.get('Origin') !== canonical) fail(403, 'Origine de la requête refusée.');
    if (isViewing(request)) fail(403, 'Tu regardes seulement : rien n’est enregistré.');
    await rateLimit(request, env, 'write', 80);
  }
  if (path === '/api/auth/discord' && method === 'GET') return oauthStart(request, env);
  if (path === '/api/auth/discord/callback' && method === 'GET') return oauthCallback(request, env);
  // Public community images (banner, solo event logo) live in D1: keep them in Cloudflare's edge cache when available
  // so fresh visitors and Discord preview bots do not hit D1 on every load.
  const serveCachedCommunityImage = async (load: () => Promise<Row | null>, notFoundMessage: string, versioned: boolean) => {
    const cache = typeof caches !== 'undefined' ? (caches as unknown as {default?: Cache}).default : undefined;
    const cacheKey = cache ? new Request(url.href, {method: 'GET'}) : null;
    if (cache && cacheKey) {
      const hit = await cache.match(cacheKey).catch(() => undefined);
      if (hit) return hit;
    }
    const row = await load();
    if (!row) fail(404, notFoundMessage);
    const response = new Response(new Uint8Array(row.image), {
      headers: {
        'Content-Type': row.content_type,
        'Cache-Control': versioned ? 'public, max-age=31536000, immutable' : 'public, max-age=300',
        'X-Content-Type-Options': 'nosniff'
      }
    });
    if (cache && cacheKey) {
      const put = cache.put(cacheKey, response.clone()).catch(() => {});
      if (ctx?.waitUntil) ctx.waitUntil(put);
      else await put;
    }
    return response;
  };
  // Banner of the community: public (shown on the welcome screen too), cached for good (its address changes with it),
  // answered before the sign-in and access checks it does not need.
  if (path === '/api/community/banner' && method === 'GET') {
    const slug = /^[a-z0-9-]{1,40}$/.test(url.searchParams.get('community') || '')
      ? url.searchParams.get('community')
      : communitySlug(env, request);
    return serveCachedCommunityImage(
      () =>
        env.DB.prepare('SELECT b.image, b.content_type FROM community_banners b JOIN communities c ON c.id=b.community_id WHERE c.slug=?')
          .bind(slug)
          .first(),
      'Aucune bannière.',
      Boolean(url.searchParams.get('v'))
    );
  }
  // Logo of its solo events: the same rules as the banner.
  if (path === '/api/community/event-logo' && method === 'GET') {
    const slug = url.searchParams.get('community') || '';
    return serveCachedCommunityImage(
      () =>
        /^[a-z0-9-]{1,40}$/.test(slug)
          ? env.DB.prepare(
              'SELECT l.image, l.content_type FROM community_event_logos l JOIN communities c ON c.id=l.community_id WHERE c.slug=?'
            )
              .bind(slug)
              .first()
          : Promise.resolve(null),
      'Aucun logo.',
      Boolean(url.searchParams.get('v'))
    );
  }
  // « Contact » (legal.html): the invite of the official Discord server, set in the Administration of the main address.
  if (path === '/api/contact' && method === 'GET') {
    const official = await currentCommunity(env, null);
    return new Response(null, {
      status: 302,
      headers: {Location: official.discordInviteUrl || '/legal.html#contact', 'Cache-Control': 'no-store'}
    });
  }
  const actor = await identity(request, env);
  // Every request below works inside one community (separation entry point, server/community.ts), with
  // the permissions the player's Discord roles give in it (server/access.ts).
  const community = await currentCommunity(env, request);
  // The main address of the platform (endurance-manager.app) is a showcase: fictional races anyone can look at.
  // Once the official Discord server is linked to it, it is the official community, like any other.
  // Its own community only: another one named by the request keeps its doors.
  const mainAddress = Boolean(baseDomain(env)) && url.hostname === baseDomain(env) && community.slug === communitySlug(env, null);
  const openSite = mainAddress && !community.discordGuildId;
  let access = await communityAccess(env, actor, community, {
    open: openSite,
    write: !['GET', 'HEAD'].includes(method),
    later: ctx?.waitUntil ? work => ctx.waitUntil(work) : undefined
  });
  const viewed = access.manager ? viewedRole(request) : '';
  if (viewed) {
    access = await roleAccess(env, community, viewed);
    actor.viewing = new Map([[community.id, {community, permissions: access.permissions}]]);
  }
  actor.permissions = access.permissions;
  actor.manager = access.manager;
  if (actor.user) actor.user = {...actor.user, role: displayRole(access)};
  const isSession = path === '/api/session' && method === 'GET';
  const sessionGranted = isSession && actor.user ? await readerPermissions(env, actor) : null;
  if (isSession && actor.user && access.status === 'member') {
    const memberRow = sessionGranted?.get(community.id)?.row;
    actor.user.name = memberRow
      ? memberRow.nickname || actor.user.name
      : (await communityName(env, actor.user.id, community.id)) || actor.user.name;
  }
  // Requests for a new community: sent by anyone signed in with Discord, from any site (server/community-requests.ts).
  const requests = await communityRequestsApi(path, method, request, env, actor);
  if (requests) return requests;
  // Each opening of the site renews the sign-in (once a day at most), so it never runs out for a pilot who comes back.
  if (isSession) {
    // Both session lists derive from one freshly authorized community enumeration.
    const allowedCommunities = await myCommunities(env, actor, community, sessionGranted);
    // Vision pilote: his main community (account menu) gives the banner and the colour on every address.
    const homeEntry = allowedCommunities.find(item => item.home && item.member);
    const home =
      homeEntry && !homeEntry.current
        ? {
            slug: homeEntry.slug,
            name: homeEntry.name,
            logoUrl: homeEntry.logoUrl,
            accent: homeEntry.accent,
            bannerUrl: homeEntry.bannerUrl,
            bannerFocus: homeEntry.bannerFocus,
            ownBand: homeEntry.ownBand
          }
        : null;
    // The session name has already been resolved in this community. Read the
    // stream settings at most once for the two display fields, not for writes.
    const member = access.status === 'member';
    const adminStream = access.permissions.has('admin');
    const streamSettings =
      member && (soloRacesEnabled(env, community) || (actor.user && !adminStream))
        ? await botRecapSettings(env, community).catch(() => null)
        : null;
    return json(
      {
        user: actor.user,
        discordReady: !!(env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET),
        adminConfigured: administrators(env).length > 0,
        soloRaces: soloRacesEnabled(env, community),
        iracingImport: community.modules?.iracingImport === true,
        eventReviews: member,
        categoryEntry: community.modules?.categoryEntry === true,
        soloLabel: eventsLabel(community, isDevelopment(env)),
        eventTdz: tdzOnly(community, isDevelopment(env)),
        timeAttackPreview:
          access.status === 'member' && Boolean(actor.user) && access.permissions.has('access') && timeAttackAvailable(env, community),
        timeAttackLive:
          access.status === 'member' && Boolean(actor.user) && access.permissions.has('access') && timeAttackAvailable(env, community),
        tdzSeason:
          access.status === 'member' && soloRacesEnabled(env, community) && tdzOnly(community, isDevelopment(env))
            ? await communitySeason(env, community).catch(() => null)
            : null,
        eventTypes: !tdzOnly(community, isDevelopment(env))
          ? []
          : grindfestEnabled(community, isDevelopment(env))
            ? [...TDZ_EVENT_TYPES, 'Gridfest']
            : TDZ_EVENT_TYPES,
        grindfest: grindfestEnabled(community, isDevelopment(env)),
        grindfestAvailable: grindfestAvailable(community, isDevelopment(env)),
        safeGuideUrl: community.modules?.safeGuideUrl || '',
        // The community's stream link (« Annonce du jour »), for the events it streams on the week (members only).
        mayStream: member && (adminStream || Boolean(actor.user && isStreamer(actor.user.name, streamSettings))),
        communityStreamUrl: member && soloRacesEnabled(env, community) ? announceStream(streamSettings) : '',
        combos: combosEnabled(community) && access.permissions.has('combos'),
        lmuWeeklySolo: member && lmuSoloAvailable(env) && community.modules?.lmuWeeklySolo === true,
        lmuSoloAvailable: lmuSoloAvailable(env),
        community: {
          id: community.id,
          slug: community.slug,
          name: community.name,
          shortName: community.shortName,
          discordInviteUrl: community.discordInviteUrl,
          appearance: {...appearanceOf(community), ownBand: hasOwnBand(env, community)}
        },
        ...(url.searchParams.has('crewRequests') && access.status === 'member' && actor.user
          ? {crewRequests: await listCrewRequests(env, actor, community).catch(() => null)}
          : {}),
        access: access.status,
        permissions: [...access.permissions],
        manager: access.manager,
        communities: allowedCommunities.length >= 2 ? allowedCommunities : [],
        home,
        // First sign-in with several communities: he chooses his main one (front/community-intro.ts, askHomeCommunity).
        askHome:
          access.status === 'member' &&
          Boolean(actor.user) &&
          !actor.user!.homeCommunityId &&
          allowedCommunities.filter(item => item.member).length >= 2,
        // D4: ask once on first/next sign-in how the pilot wants to be notified outside the site.
        askAlerts:
          access.status === 'member' &&
          Boolean(actor.user) &&
          !openSite &&
          !actor.user!.alertsPromptDismissed &&
          !(await hasAlertChannel(env, actor.user!.id)),
        // M1: ask once for the pilot's LMU name (shown only to crew organisers on LMU races).
        askLmuName:
          access.status === 'member' && Boolean(actor.user) && !openSite && !actor.user!.lmuName && !actor.user!.lmuNamePromptDismissed,
        ...(access.status === 'member' && actor.user ? {pilotProfile: await readOwnPilotProfilePrefs(env, actor.user!.id)} : {}),
        // His communities, his main one first: an address where he is not a member leads him to his calendar there.
        elsewhere: ['not-member', 'forbidden'].includes(access.status)
          ? allowedCommunities
              .filter(item => !item.current && item.member !== false)
              .sort((x, y) => Number(y.home) - Number(x.home))
              .map(({name, slug, url, logoUrl}) => ({name, slug, url, logoUrl}))
          : [],
        openSite,
        platformDiscordUrl: /^https:\/\/(discord\.gg|discord\.com\/invite)\//.test(env.PLATFORM_DISCORD_URL || '')
          ? env.PLATFORM_DISCORD_URL
          : null
      },
      200,
      actor.user && actor.renew ? await actor.renew().catch(() => []) : []
    );
  }
  // « Nouveautés » page: the pilot's communities and whether he administers each one (front/changelog.ts).
  if (path === '/api/changelog-audience' && method === 'GET') {
    if (!actor.user || actor.manager) return json({all: Boolean(actor.manager), communities: []});
    const communities = [...(await readerPermissions(env, actor)).values()].map(({community: item, permissions}) => ({
      names: [item.slug, item.shortName, item.name].filter(Boolean),
      admin: permissions.has('admin')
    }));
    return json({all: false, communities});
  }
  // Vision pilote: his main community (its banner on every address), one of those where he has « Accès », or none.
  if (path === '/api/me/home-community' && method === 'PUT') {
    if (!actor.user) fail(401, 'Connecte-toi avec Discord.');
    const wanted = String((await body(request)).communityId || '');
    if (wanted && !(await membershipsPermissions(env, actor.user.id)).has(wanted)) fail(403, 'Tu n’es pas membre de cette communauté.');
    await env.DB.prepare('UPDATE users SET home_community_id=? WHERE id=?')
      .bind(wanted || null, actor.user.id)
      .run();
    return json({ok: true, communityId: wanted});
  }
  // Official races: the community he always enters with, or none (he is asked each time).
  if (path === '/api/me/entry-community' && method === 'PUT') {
    if (!actor.user) fail(401, 'Connecte-toi avec Discord.');
    const wanted = String((await body(request)).communityId || '');
    if (wanted && !actor.manager && !(await membershipsPermissions(env, actor.user.id)).has(wanted))
      fail(403, 'Tu n’es pas membre de cette communauté.');
    await env.DB.prepare('UPDATE users SET entry_community_id=? WHERE id=?')
      .bind(wanted || null, actor.user.id)
      .run();
    return json({ok: true, communityId: wanted});
  }
  // M1: pilot's exact Le Mans Ultimate name (used only by crew organisers when registering crews).
  if (path === '/api/me/lmu-name' && method === 'PUT') {
    if (!actor.user) fail(401, 'Connecte-toi avec Discord.');
    const input = await body(request);
    if (input.dismiss === true) {
      await env.DB.prepare('UPDATE users SET lmu_name_prompt_dismissed=1 WHERE id=?').bind(actor.user.id).run();
      return json({ok: true, lmuName: actor.user.lmuName || '', dismissed: true});
    }
    const raw = typeof input.lmuName === 'string' ? input.lmuName : '';
    const cleaned = input.clear === true ? '' : raw.trim();
    if (!cleaned && input.clear !== true) fail(400, 'Indique ton nom dans LMU ou choisis Plus tard.');
    if (/[\r\n\t]/.test(raw) || cleaned.length > 60) fail(400, 'Nom LMU invalide (60 caractères maximum).');
    await env.DB.prepare('UPDATE users SET lmu_name=?, lmu_name_prompt_dismissed=1 WHERE id=?')
      .bind(cleaned || null, actor.user.id)
      .run();
    return json({ok: true, lmuName: cleaned});
  }
  const agendaLink = await agendaApi(path, method, env, actor.user?.id);
  if (agendaLink) return agendaLink;
  const alerts = await alertsApi(path, method, request, env, actor.user?.id);
  if (alerts) return alerts;
  // The explanation of communities has been read: not shown again, on any device.
  if (path === '/api/me/community-intro' && method === 'POST') {
    if (!actor.user) fail(401, 'Connecte-toi avec Discord.');
    await env.DB.prepare('UPDATE users SET community_intro_seen=1 WHERE id=?').bind(actor.user.id).run();
    return json({ok: true});
  }
  if (path === '/api/auth/logout' && method === 'POST') {
    const names = cookieNames(env),
      raw = cookie(request, names.session);
    if (raw)
      await env.DB.prepare('DELETE FROM sessions WHERE token_hash=?')
        .bind(await hash(raw))
        .run();
    return json({ok: true}, 200, [
      setCookie(names.session, '', 0, names.domain),
      `em_discord_avatar=; Path=/;${names.domain ? ` Domain=${names.domain};` : ''} Secure; SameSite=Lax; Max-Age=0`
    ]);
  }
  // Entries without an account are gone: a community is only open to the members of its Discord server.
  if (path === '/api/guest/recover' || path === '/api/guest/link')
    fail(410, 'Les inscriptions sans compte Discord ne sont plus possibles.');
  // Everything below needs a member of the community (or a platform manager).
  if (access.status === 'anonymous') fail(401, 'Connecte-toi avec Discord pour accéder à cette communauté.');
  if (access.status === 'forbidden')
    fail(403, 'Tu n’as pas l’autorisation d’accéder à Endurance Manager dans cette communauté. Demande à un administrateur du Discord.');
  if (access.status !== 'member')
    fail(
      403,
      access.status === 'not-member'
        ? `Cette communauté est réservée aux membres du serveur Discord « ${community.name} ».`
        : 'L’accès à cette communauté ne peut pas être vérifié pour le moment. Réessaie plus tard.'
    );
  // The bell next to the account (server/notifications.ts).
  const notifications = await notificationsApi(path, method, env, actor, community, request);
  if (notifications) return notifications;
  // Private DEV access is not conditioned on Discord. Only these screens need the optional decoration.
  if (
    method === 'GET' &&
    (path === '/api/time-attack' || /^\/api\/events\/[^/]+\/(?:review\/(?:threads|messages\/[^/]+\/replies))$/.test(path))
  ) {
    await refreshPrivateDisplayIdentity(env, community, actor.user?.id);
  }
  const timeAttack = await timeAttackApi(path, method, request, env, actor, community);
  if (timeAttack) return timeAttack;
  const feedback = await unifiedFeedbackApi(path, method, request, env, actor, community);
  if (feedback) return feedback;
  const reviews = await eventReviewsApi(path, method, request, env, actor, community);
  if (reviews) return reviews;
  // Fiches combo (server/combos.ts).
  const combos = await combosApi(path, method, request, env, actor, community, ctx);
  if (combos) return combos;
  if (path === '/api/lmu/weekly-solo' && method === 'GET') {
    // Without the page (module off, or not open yet in production), the streamer still finds his race in the planning
    // (Nathan 2026-12-22).
    const allowed =
      can(actor, 'create_race') || (lmuSoloAvailable(env) && (actor.manager === true || community.modules?.lmuWeeklySolo === true));
    if (!allowed) fail(403, 'Le module Courses Solo LMU n’est pas activé sur cette communauté.');
    return json(await getLmuWeeklySolo(env));
  }
  const gridfestPasswords = path.match(/^\/api\/events\/([a-f0-9-]{36})\/gridfest\/passwords$/);
  if (gridfestPasswords && ['GET', 'POST'].includes(method)) {
    requirePermission(actor, 'admin');
    const event = await eventById(env, gridfestPasswords[1], community);
    if (!isGrindfest(event) || event.community_id !== community.id) fail(404, 'Gridfest introuvable.');
    if (method === 'GET') return json(await gridfestPasswordStatus(env, community, event));
    const input = await body(request);
    if (input.version !== event.version) fail(409, 'Le Gridfest a changé. Actualise la page avant l’envoi.');
    return json(await sendGridfestPasswords(env, community, event, input.cursor || ''));
  }
  if (path === '/api/events' && method === 'GET') {
    const requestedGame = url.searchParams.get('game');
    const game = requestedGame === 'lmu' || requestedGame === 'iracing' ? requestedGame : '';
    const requestedScope = url.searchParams.get('scope');
    const scope = requestedScope === 'upcoming' || requestedScope === 'archived' ? requestedScope : '';
    // Authentication and community access above still run for every conditional request.
    const at = Date.now();
    // « everywhere »: the pilot's calendar (all his communities), asked by the site when he has several.
    const granted = url.searchParams.get('everywhere') === '1' && actor.user && !openSite ? await calendarGrants(env, actor) : null;
    const everywhere = Boolean(granted && [...granted.keys()].some(id => id !== community.id));
    const streamUrls = new Map();
    if (everywhere) {
      const ids = [
        ...new Set(
          [community, ...[...granted!.values()].map(item => item.community)]
            .filter(item => soloRacesEnabled(env, item))
            .map(item => item.id)
        )
      ];
      for (const id of ids) streamUrls.set(id, '');
      const rows = ids.length
        ? (
            await env.DB.prepare(
              'SELECT community_id, layout FROM community_recap_settings WHERE community_id IN (SELECT value FROM json_each(?))'
            )
              .bind(JSON.stringify(ids))
              .all()
              .catch(() => null)
          )?.results || []
        : [];
      for (const row of rows) {
        const link = announceStream(row);
        if (link) streamUrls.set(row.community_id, link);
      }
    }
    // The tag covers every community read, with the permissions, modules and stream links used for each.
    const tagActor = everywhere
      ? {
          ...actor,
          permissions: new Set([
            ...actor.permissions!,
            ...[...granted!].flatMap(([id, item]) => [...item.permissions].map(permission => `${id}:${permission}`))
          ])
        }
      : actor;
    const tagCommunity = everywhere
      ? {
          id: JSON.stringify([
            community.id,
            community.modules,
            [...streamUrls.entries()].sort(),
            ...[...granted!.values()].map(item => [item.community.id, item.community.modules])
          ])
        }
      : community;
    const tag = await eventListTag(env, tagActor, tagCommunity, {game, scope, origin: url.origin, at});
    if (matchesEventTag(request.headers.get('If-None-Match'), tag)) {
      return new Response(null, {status: 304, headers: {ETag: tag!, 'Cache-Control': 'no-store', Vary: 'Cookie'}});
    }
    const siteOf = (item: Community) => {
      const link = soloRacesEnabled(env, item) ? streamUrls.get(item.id) || '' : '';
      return {
        id: item.id,
        slug: item.slug,
        name: item.name,
        shortName: item.shortName || item.name,
        accent: appearanceOf(item).accent,
        logoUrl: appearanceOf(item).logoUrl,
        eventLogoUrl: appearanceOf(item).eventLogoUrl,
        url: `${communityUrl(env, item)}/`,
        eventTdz: tdzOnly(item, isDevelopment(env)),
        ...(link ? {streamUrl: link} : {})
      };
    };
    const events = everywhere
      ? await listPilotCalendar(env, actor, game, scope, community, at, granted, siteOf, streamUrls)
      : await listEvents(env, actor, game, scope, community, at, granted);
    const payload = {events};
    const serialized = JSON.stringify(payload);
    const response = jsonText(serialized);
    response.headers.set('X-Endurance-Game', game || 'all');
    response.headers.set('X-Endurance-Scope', scope || 'all');
    response.headers.set('X-Endurance-Events', String(events.length));
    response.headers.set('X-Endurance-Approx-Bytes', String(new TextEncoder().encode(serialized).length));
    if (tag) response.headers.set('ETag', tag);
    response.headers.set('Vary', 'Cookie');
    return response;
  }
  if (path === '/api/participants' && method === 'GET') {
    if (!actor.user) fail(401, 'Connecte-toi avec Discord pour choisir un pilote.');
    // The members of this community only (its Discord server), with their pilot entry here.
    // The main address has no members (anyone signed in only looks): the players with a pilot entry here, never
    // every account of the platform (the other communities' players stay out of sight).
    if (openSite)
      return json({
        participants: (
          await env.DB.prepare(
            `SELECT u.id,p.name,p.id AS participantId
      FROM participants p JOIN users u ON u.id=p.user_id
      WHERE p.community_id=? AND u.id NOT LIKE 'system:%'
      ORDER BY lower(p.name),u.id`
          )
            .bind(community.id)
            .all()
        ).results
      });
    return json({
      participants: (
        await env.DB.prepare(
          `SELECT u.id,COALESCE(NULLIF(m.nickname,''),u.name) AS name,p.id AS participantId
      FROM memberships m JOIN users u ON u.id=m.user_id
      LEFT JOIN participants p ON p.user_id=u.id AND p.community_id=m.community_id
      WHERE m.community_id=? AND m.status='member'
      ORDER BY lower(COALESCE(NULLIF(m.nickname,''),u.name)),u.id`
        )
          .bind(community.id)
          .all()
      ).results
    });
  }
  // « Chercher un pilote » for a crew (server/crew-calls.ts).
  const callAnswer = await crewCallsApi(path, method, env, actor, community);
  if (callAnswer) return callAnswer;
  // Crews and crew requests (server/api-crews.ts).
  const crewAnswer = await crewsApi({path, method, request, env, actor, community});
  if (crewAnswer) return crewAnswer;
  // The streamer's planning (server/planning.ts).
  const planningAnswer = await planningApi({path, method, request, env, actor, community});
  if (planningAnswer) return planningAnswer;
  if (path === '/api/events' && method === 'POST') {
    requirePermission(actor, 'create_race', 'Tu n’as pas l’autorisation de créer une course dans cette communauté.');
    // Allow twelve inline logos (6000 base64 characters each) plus event fields.
    const {data, owner} = checkNewEvent(env, community, await body(request, 96000), {manager: actor.manager}),
      eventId = id();
    await (await insertEvent(env, {eventId, data, owner, userId: actor.user!.id})).run();
    // Looks like an official race: the platform managers are told, and decide (« Rendre officielle »).
    if (owner !== OFFICIAL) await tellManagersOfficialLookalike(env, community, eventId, actor.user!.id).catch(() => {});
    return json({id: eventId}, 201);
  }
  // « Rendre officielle »: a race of the community becomes common to every community (managers), or merges into the
  // official copy already on the site; its entries and crews stay in their community.
  const officialMatch = path.match(/^\/api\/events\/([a-f0-9-]{36})\/official$/);
  if (officialMatch && ['GET', 'POST'].includes(method)) {
    if (!actor.manager) fail(403, 'Seuls les gestionnaires de la plateforme rendent une course officielle.');
    const event = await eventById(env, officialMatch[1], community);
    // GET: the check shown before confirming (the official race it looks like, what differs).
    if (method === 'GET') return json(await officialCheck(env, event));
    const input = await body(request);
    const told = event.community_id === OFFICIAL ? [] : await eventPilots(env, event.id);
    const result = await makeOfficial(env, event, {version: input.version, apply: input.apply});
    // Merged: the pilots of the community race are now on the official one, which their notification opens.
    const raceId = result.mergedInto || event.id;
    if (told.length)
      await notify(
        env,
        told,
        'race_official',
        {...event, id: raceId, name: result.name || event.name, community_id: OFFICIAL},
        {skip: [actor.user?.id]}
      );
    return json(result);
  }
  const editDetails = path.match(/^\/api\/events\/([a-f0-9-]{36})\/edit-details$/);
  if (editDetails && method === 'GET') {
    const event = await eventById(env, editDetails[1], community);
    if (event.community_id === OFFICIAL && !actor.manager)
      fail(403, 'Une course officielle se modifie par les gestionnaires de la plateforme.');
    if (!can(actor, 'manage_races') && !(can(actor, 'create_race') && event.created_by === actor.user?.id))
      requirePermission(actor, 'manage_races');
    return json({details: normalizeTdzDetails(JSON.parse(event.details || '{}'))});
  }
  const eventMatch = path.match(/^\/api\/events\/([a-f0-9-]{36})$/);
  if (eventMatch && ['PATCH', 'DELETE'].includes(method)) {
    const event = await eventById(env, eventMatch[1], community),
      input = await body(request, 96000);
    if (event.community_id === OFFICIAL && !actor.manager)
      fail(403, 'Une course officielle se modifie par les gestionnaires de la plateforme.');
    // Every race with "Gérer toutes les courses"; one's own races with "Créer une course".
    if (!can(actor, 'manage_races') && !(can(actor, 'create_race') && event.created_by === actor.user?.id))
      requirePermission(actor, 'manage_races', 'Tu n’as pas l’autorisation de modifier cette course.');
    if (input.version !== event.version) fail(409, 'Cet événement a changé. Actualise avant de réessayer.');
    if (method === 'DELETE') {
      const told = await eventPilots(env, event.id);
      const result = await env.DB.prepare('DELETE FROM events WHERE id=? AND version=?').bind(event.id, input.version).run();
      if (!result.meta.changes) fail(409, 'Cet événement a changé. Actualise avant de réessayer.');
      await notify(env, told, 'race_deleted', event, {skip: [actor.user?.id]});
      return json({ok: true});
    }
    const data = validateEvent(plainSoloInput(env, community, input), event);
    if (isGrindfest(data) && !grindfestEnabled(community, isDevelopment(env))) fail(403, 'Gridfest n’est pas activé.');
    // The provisional start is an event-level waiting area, not a real time slot.
    // Keep its entries (and crews) when an organiser publishes actual start times.
    const oldCommon = JSON.parse(event.departures || '[]').find((d: Row) => d.tbd);
    const oldCommonUsed =
      oldCommon &&
      (await env.DB.prepare(
        'SELECT 1 FROM registrations WHERE event_id=? AND departure_id=? UNION SELECT 1 FROM crews WHERE event_id=? AND departure_id=? LIMIT 1'
      )
        .bind(event.id, oldCommon.id, event.id, oldCommon.id)
        .first());
    if (oldCommonUsed) {
      const reused = data.departures.find((d: Row) => d.id === oldCommon.id);
      if (reused && !reused.tbd) reused.id = id(); // A real start cannot take over waiting entries.
      if (!data.departures.some((d: Row) => d.id === oldCommon.id)) data.departures.unshift(oldCommon);
    }
    // A start removed with pilots on it: they go back to the waiting start ("Horaire à définir") and pick a time again.
    const moves = await waitingMoves(env, event, data);
    if (!moves) await dropEmptyCommonStart(env, event.id, data);
    const newlyPublished = Boolean(
      oldCommonUsed && data.departures.some((d: Row) => !d.tbd) && !JSON.parse(event.departures || '[]').some((d: Row) => !d.tbd)
    );
    const cats = JSON.stringify(data.categories),
      deps = JSON.stringify(data.departures);
    const update = env.DB.prepare(
      `UPDATE events SET name=?,duration_hours=?,duration_minutes=?,event_type=?,circuit=?,schedule_pending=?,driver_change_required=?,access=?,capacity=?,rounds=?,categories=?,departures=?,sim=?,details=?,version=version+1 WHERE id=? AND version=?
      AND NOT EXISTS (SELECT 1 FROM registrations r WHERE r.event_id=events.id AND
        (NOT EXISTS (SELECT 1 FROM json_each(?) d WHERE json_extract(d.value,'$.id')=r.departure_id)
      OR (r.category NOT IN ('','*') AND NOT EXISTS (SELECT 1 FROM json_each(?) c WHERE c.value=r.category))
      OR (r.streamer_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM json_each(?) s WHERE json_extract(s.value,'$.id')=r.streamer_id))
      OR EXISTS (SELECT 1 FROM json_each(?) h WHERE instr(',' || r.status || ',', ',' || h.value || ',') > 0)))`
    ).bind(
      data.name,
      data.durationHours,
      data.durationMinutes,
      data.eventType,
      data.circuit,
      data.schedulePending ? 1 : 0,
      data.driverChangeRequired == null ? null : data.driverChangeRequired ? 1 : 0,
      data.access,
      data.capacity,
      JSON.stringify(data.rounds),
      cats,
      deps,
      data.sim,
      JSON.stringify(data.details),
      event.id,
      input.version,
      deps,
      cats,
      JSON.stringify(data.details.streamers || []),
      JSON.stringify(Array.from({length: 24 - data.durationHours}, (_, i) => `h${data.durationHours + i + 1}`))
    );
    const refused =
      'Modification impossible : événement modifié ailleurs, catégorie encore utilisée, ou disponibilités au-delà de la nouvelle durée. Ajuste les disponibilités concernées avant de raccourcir la course.';
    if (moves) {
      // One transaction: the entries move only if the race itself is saved (the last statement fails otherwise).
      try {
        await env.DB.batch([
          ...moves.statements(input.version),
          update,
          env.DB.prepare("SELECT CASE WHEN (SELECT version FROM events WHERE id=?)<>? THEN json('refused') END").bind(
            event.id,
            input.version + 1
          )
        ]);
      } catch {
        fail(409, refused);
      }
    } else if (!(await update.run()).meta.changes) fail(409, refused);
    // The entered pilots are told what changed for them: the starts, the track, the length or the name.
    const starts = (list: string) => JSON.stringify(JSON.parse(list).map((d: Row) => [d.id, d.startsAt, Boolean(d.tbd)]));
    const changes = [
      starts(event.departures) !== starts(deps) && 'starts',
      (event.circuit || '') !== data.circuit && 'circuit',
      (Number(event.duration_minutes) || Number(event.duration_hours) * 60) !== data.durationMinutes && 'duration',
      event.name !== data.name && 'name'
    ].filter(Boolean);
    // Pilots waiting for a time are asked to pick one (crews: their manager), as soon as real times exist.
    const saved = {...event, name: data.name, circuit: data.circuit},
      waiting = data.departures.find((d: Row) => d.tbd);
    const told =
      waiting && (newlyPublished || moves) && data.departures.some((d: Row) => !d.tbd)
        ? await askToChooseStart(env, saved, waiting.id)
        : [];
    if (changes.length)
      await notify(env, await eventPilots(env, event.id), 'race_changed', saved, {
        skip: [actor.user?.id, ...told],
        changes,
        previousName: event.name !== data.name ? event.name : undefined
      });
    return json({ok: true});
  }
  // « Je serai absent » on an event or an endurance, for oneself; entering the event withdraws it.
  const absenceMatch = path.match(/^\/api\/events\/([a-f0-9-]{36})\/absence$/);
  if (absenceMatch && ['PUT', 'DELETE'].includes(method)) {
    const event = await eventById(env, absenceMatch[1], community);
    if (!actor.user) fail(401, 'Connecte-toi avec Discord.');
    // After the last start, nothing changes any more; « Absent » is for those who could enter.
    if (Math.max(...JSON.parse(event.departures || '[]').map((d: Row) => Number(d.startsAt) || 0)) <= Date.now())
      fail(409, 'Cet événement est passé.');
    if (method === 'PUT' && event.sim === STREAM_SIM && !joinableStream(event)) fail(409, 'Un stream n’a pas d’inscription.');
    if (method === 'DELETE') {
      await env.DB.prepare('DELETE FROM event_absences WHERE event_id=? AND user_id=? AND community_id=?')
        .bind(event.id, actor.user.id, community.id)
        .run();
      return json({ok: true});
    }
    if (
      !(event.format === 'solo' && tdzOnly(community, isDevelopment(env))
        ? can(actor, 'solo_open') || can(actor, 'solo_safe')
        : can(actor, 'endurance'))
    )
      fail(403, 'Tu n’as pas l’autorisation de t’inscrire à cet événement.');
    if (
      await env.DB.prepare(
        "SELECT 1 FROM registrations WHERE event_id=? AND user_id=? AND community_id=? AND COALESCE(status,'')!='unavailable' LIMIT 1"
      )
        .bind(event.id, actor.user.id, community.id)
        .first()
    )
      fail(409, 'Tu es inscrit à cet événement : retire d’abord ton inscription.');
    await env.DB.prepare('INSERT OR IGNORE INTO event_absences(event_id,user_id,community_id,created_at) VALUES(?,?,?,?)')
      .bind(event.id, actor.user.id, community.id, now())
      .run();
    return json({ok: true});
  }
  // An endurance: one pilot's categories and starts, saved together (server/entries.ts).
  const entriesMatch = path.match(/^\/api\/events\/([a-f0-9-]{36})\/entries$/);
  if (entriesMatch && method === 'PUT')
    return json(
      await saveEntries({env, actor, community, event: await eventById(env, entriesMatch[1], community), input: await body(request)})
    );
  const departureMatch = path.match(/^\/api\/events\/([a-f0-9-]{36})\/departures\/([a-f0-9-]{36})\/registrations$/);
  if (departureMatch && method === 'POST') {
    const event = await eventById(env, departureMatch[1], community);
    if (event.official_schedule_status) fail(409, 'Les inscriptions sont suspendues pour cette course iRacing.');
    const departure = departureById(event, departureMatch[2]);
    if (departure.startsAt <= Date.now()) fail(409, 'Ce départ est passé. Les inscriptions sont fermées.');
    // Real times known: a new entry goes on one of them, not on the waiting start.
    if (departure.tbd && JSON.parse(event.departures).some((d: Row) => !d.tbd && d.startsAt > Date.now()))
      fail(409, 'Les horaires sont connus : choisis l’un d’eux.');
    if (event.sim === STREAM_SIM && !joinableStream(event)) fail(409, 'Un stream n’a pas d’inscription.');
    const input = await body(request);
    // Official race: an own entry is made for the community chosen at its first step (another pilot: the site's).
    if (
      input.communityId &&
      input.communityId !== community.id &&
      (input.forOther === true || input.participantUserId || input.participantId)
    )
      fail(400, 'Un autre pilote s’inscrit dans la communauté du site.');
    const {community: here, actor: who} = await actingCommunity(env, actor, community, input.communityId, event);
    requireShown(event, here);
    const solo = (event.format || 'endurance') === 'solo';
    // Own entry: "S'inscrire". Someone else's (Discord pilot or typed name): "Inscrire un autre pilote".
    const forOther = input.forOther === true || Boolean(input.participantUserId);
    if (forOther)
      requirePermission(who, 'manage_registrations', 'Tu n’as pas l’autorisation d’inscrire un autre pilote dans cette communauté.');
    // Solo races: OPEN for "Courses solo OPEN" or "SAFE", SAFE only for "SAFE". Endurances: "Endurances".
    else if (solo && !tdzOnly(here, isDevelopment(env)))
      requirePermission(who, 'endurance', 'Tu n’as pas l’autorisation de t’inscrire aux événements de cette communauté.');
    else if (solo && event.access === 'safe')
      requirePermission(who, 'solo_safe', 'Cet événement est réservé aux pilotes SAFE. Demande à un administrateur du Discord.');
    else if (solo) {
      if (!can(who, 'solo_safe'))
        requirePermission(who, 'solo_open', 'Tu n’as pas l’autorisation de t’inscrire aux événements de cette communauté.');
    } else requirePermission(who, 'endurance', 'Tu n’as pas l’autorisation de t’inscrire aux endurances de cette communauté.');
    const data = validateRegistration(input, event);
    const stream = !solo && !forOther && (await mayStream(env, who, here, actor)) ? registrationStream(input, event) : {time: '', end: ''};
    const participant = (await registrationParticipant(env, who, input, data, here))!;
    if (
      solo &&
      (await env.DB.prepare('SELECT 1 FROM registrations WHERE event_id=? AND departure_id=? AND participant_id=? LIMIT 1')
        .bind(event.id, departure.id, participant.id)
        .first())
    )
      fail(409, 'Ce pilote est déjà inscrit à cette course. Modifie son inscription.');
    const userId = participant.user_id;
    // Official race: a Discord account enters a start once, whatever the community.
    if (
      userId &&
      event.community_id === OFFICIAL &&
      (await env.DB.prepare('SELECT 1 FROM registrations WHERE event_id=? AND departure_id=? AND user_id=? AND community_id<>? LIMIT 1')
        .bind(event.id, departure.id, userId, here.id)
        .first())
    )
      fail(
        409,
        forOther
          ? 'Ce pilote est déjà inscrit à ce départ avec une autre de ses communautés.'
          : 'Tu es déjà inscrit à ce départ avec une autre de tes communautés : modifie ton inscription depuis son site.'
      );
    const guestHash = userId ? null : participant.guest_hash || (await hash(token()));
    const ownerUserId = actor.user?.id || null;
    const regId = id();
    if (input.participantId) {
      data.name = participant.name;
      data.nameKey = data.name.normalize('NFKC').toLocaleLowerCase('fr-FR');
    }
    // Another category on a start the pilot is already entered on: the others were told the first time.
    const alreadyThere = Boolean(
      await env.DB.prepare('SELECT 1 FROM registrations WHERE event_id=? AND departure_id=? AND participant_id=? LIMIT 1')
        .bind(event.id, departure.id, participant.id)
        .first()
    );
    const result = await env.DB.prepare(
      `INSERT INTO registrations(id,event_id,departure_id,user_id,owner_user_id,guest_hash,name,name_key,category,car,car_preferences,car_any,status,preferred_pilot,comment,created_at,participant_id,round_choices,solo_driver,community_id,game_name,streamer_id,streamer_order)
      SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,CASE WHEN ? IS NOT NULL THEN (SELECT COALESCE(MAX(streamer_order),0)+1 FROM registrations WHERE event_id=?) ELSE NULL END FROM events WHERE id=? AND version=? AND (community_id=? OR community_id=?)`
    )
      .bind(
        regId,
        event.id,
        departure.id,
        userId,
        ownerUserId,
        guestHash,
        data.name,
        data.nameKey,
        data.category,
        data.car,
        JSON.stringify(data.cars),
        data.carAny ? 1 : 0,
        data.status,
        data.preferredPilot,
        data.comment || '',
        now(),
        participant.id,
        JSON.stringify(data.roundChoices || []),
        data.soloDriver ? 1 : 0,
        here.id,
        data.gameName || '',
        data.streamerId || null,
        data.streamerId || null,
        event.id,
        event.id,
        event.version,
        community.id,
        OFFICIAL
      )
      .run();
    if (!result.meta.changes) fail(409, 'Cet événement a changé. Actualise avant de t’inscrire.');
    // An admin entering himself on an endurance can say he streams this start.
    if (stream.time)
      await env.DB.prepare('UPDATE registrations SET stream_time=?,stream_end=? WHERE id=?').bind(stream.time, stream.end, regId).run();
    if (userId && data.status !== 'unavailable')
      await env.DB.prepare('DELETE FROM event_absences WHERE event_id=? AND user_id=? AND community_id=?')
        .bind(event.id, userId, here.id)
        .run();
    if (!alreadyThere && data.status !== 'unavailable')
      await notify(env, await departurePilots(env, event.id, departure.id, here.id), 'entry', event, {
        departure,
        skip: [actor.user?.id, userId],
        pilot: data.name,
        category: data.category
      });
    if (forOther && userId && userId !== actor.user?.id)
      await notify(env, [{user_id: userId, community_id: here.id}], 'entered_by', event, {
        departure,
        by: actor.user!.name,
        category: data.category
      });
    return json({id: regId}, 201);
  }
  // A pilot without a crew on the common "Horaire à définir" start picks one of the official slots.
  const regMove = path.match(/^\/api\/registrations\/([a-f0-9-]{36})\/departure$/);
  if (regMove && method === 'PATCH') {
    // An entry of the site's community, or of another of the player's communities on an official race.
    const reg = await env.DB.prepare(
      registrationSelect +
        ` WHERE r.id=? AND (r.community_id=? OR EXISTS (SELECT 1 FROM events oe WHERE oe.id=r.event_id AND oe.community_id='official'))`
    )
      .bind(regMove[1], community.id)
      .first();
    if (!reg) fail(404, 'Inscription introuvable.');
    const {actor: who, community: regCommunity} = await actingCommunity(env, actor, community, reg.community_id);
    if (!canManageRegistration(reg, who)) fail(403, 'Tu n’as pas l’autorisation de modifier cette inscription.');
    const input = await body(request);
    if (input.version !== reg.version) fail(409, 'Cette inscription a changé. Actualise la page.');
    const event = await eventById(env, reg.event_id, community),
      target = slotFor(event, departureById(event, reg.departure_id), input.departureId);
    // Entered in several categories: all of them move, the pilot is on one start (Nathan 2026-12-22).
    const mine = [reg.event_id, reg.departure_id, reg.participant_id, reg.community_id],
      same = (row: string) => `${row}.event_id=? AND ${row}.departure_id=? AND ${row}.participant_id=? AND ${row}.community_id=?`;
    if (
      await env.DB.prepare('SELECT 1 FROM registrations WHERE event_id=? AND departure_id=? AND participant_id=? LIMIT 1')
        .bind(reg.event_id, target.id, reg.participant_id)
        .first()
    )
      fail(409, 'Ce pilote est déjà inscrit sur ce départ.');
    const result = await env.DB.prepare(
      `UPDATE registrations SET departure_id=?,version=version+1 WHERE ${same('registrations')}
      AND (SELECT version FROM registrations WHERE id=?)=?
      AND NOT EXISTS(SELECT 1 FROM crew_members m JOIN registrations o ON o.id=m.registration_id WHERE ${same('o')})`
    )
      .bind(target.id, ...mine, reg.id, input.version, ...mine)
      .run();
    if (!result.meta.changes) fail(409, 'Rejoins ou quitte d’abord ton équipage : c’est lui qui choisit le départ.');
    return json({ok: true, departureId: target.id});
  }
  const regMatch = path.match(/^\/api\/registrations\/([a-f0-9-]{36})$/);
  if (regMatch && ['PATCH', 'DELETE'].includes(method)) {
    const reg = await env.DB.prepare(
      registrationSelect +
        ` WHERE r.id=? AND (r.community_id=? OR EXISTS (SELECT 1 FROM events oe WHERE oe.id=r.event_id AND oe.community_id='official'))`
    )
      .bind(regMatch[1], community.id)
      .first();
    if (!reg) fail(404, 'Inscription introuvable.');
    const {actor: who, community: regCommunity} = await actingCommunity(env, actor, community, reg.community_id);
    if (!canManageRegistration(reg, who)) fail(403, 'Tu n’as pas l’autorisation de modifier cette inscription.');
    const event = await eventById(env, reg.event_id, community),
      departure = departureById(event, reg.departure_id);
    if (departure.startsAt <= Date.now()) fail(409, 'Ce départ est passé. Les inscriptions sont verrouillées.');
    const input = await body(request);
    if (input.version !== reg.version) fail(409, 'Cette inscription a changé. Actualise la page.');
    let result;
    // A pilot leaving the race: his crew is told (and he is, when someone else takes him off).
    const crewOfEntry =
      method === 'DELETE'
        ? await env.DB.prepare('SELECT c.id,c.name FROM crew_members cm JOIN crews c ON c.id=cm.crew_id WHERE cm.registration_id=?')
            .bind(reg.id)
            .first()
        : null;
    if (method === 'DELETE')
      result = await env.DB.prepare('DELETE FROM registrations WHERE id=? AND version=?').bind(reg.id, input.version).run();
    else {
      const data = validateRegistration(input, event);
      const ownStream =
        input.stream !== undefined &&
        (event.format || 'endurance') !== 'solo' &&
        reg.participant_user_id &&
        reg.participant_user_id === actor.user?.id &&
        (await mayStream(env, who, regCommunity, actor));
      const stream = ownStream ? registrationStream(input, event) : null;
      // A pilot linked to Discord keeps his Discord name: an edit cannot show him as another member.
      if (reg.participant_user_id) {
        data.name = (await communityName(env, reg.participant_user_id, reg.community_id)) || reg.participant_name || data.name;
        data.nameKey = data.name.normalize('NFKC').toLocaleLowerCase('fr-FR');
      }
      const results = await env.DB.batch([
        env.DB.prepare(
          `UPDATE registrations SET name=?,name_key=?,category=?,car=?,car_preferences=?,car_any=?,status=?,preferred_pilot=?,comment=?,round_choices=?,solo_driver=?,game_name=?,streamer_order=CASE WHEN COALESCE(streamer_id,'')!=COALESCE(?,'') THEN (SELECT COALESCE(MAX(streamer_order),0)+1 FROM registrations WHERE event_id=?) ELSE streamer_order END,streamer_id=?,version=version+1 WHERE id=? AND version=? AND EXISTS(SELECT 1 FROM events WHERE id=? AND version=?)`
        ).bind(
          data.name,
          data.nameKey,
          data.category,
          data.car,
          JSON.stringify(data.cars),
          data.carAny ? 1 : 0,
          data.status,
          data.preferredPilot,
          data.comment || '',
          JSON.stringify(data.roundChoices || []),
          data.soloDriver ? 1 : 0,
          data.gameName || '',
          data.streamerId || null,
          event.id,
          data.streamerId || null,
          reg.id,
          input.version,
          event.id,
          event.version
        ),
        env.DB.prepare('UPDATE participants SET name=? WHERE id=? AND changes()=1').bind(data.name, reg.participant_id)
      ]);
      result = results[0];
      // His own entry: an admin streams this start or no longer does (an older page leaves it as it is).
      if (result.meta.changes && stream) {
        await env.DB.prepare('UPDATE registrations SET stream_time=?,stream_end=? WHERE id=?').bind(stream.time, stream.end, reg.id).run();
      }
    }
    if (!result.meta.changes) fail(409, 'Les données ont changé. Actualise avant de réessayer.');
    if (method === 'DELETE') {
      const pilot = reg.participant_name || reg.name;
      if (crewOfEntry)
        await notify(env, await crewPilots(env, crewOfEntry.id), 'withdrawn', event, {
          departure,
          skip: [actor.user?.id, reg.participant_user_id],
          pilot,
          crewName: crewOfEntry.name
        });
      if (reg.participant_user_id && reg.participant_user_id !== actor.user?.id)
        await notify(env, [{user_id: reg.participant_user_id, community_id: reg.community_id}], 'removed_by', event, {
          departure,
          by: actor.user?.name || '',
          category: reg.category
        });
    }
    return json({ok: true});
  }
  // Pilot profiles (server/api-pilots.ts), community settings, then platform managers' actions.
  const settings =
    (await pilotsApi({path, method, request, env, actor, community})) ||
    (await communityApi({path, method, request, env, actor, community})) ||
    (await platformApi({path, method, request, env, actor, community, mainAddress}));
  if (settings) return settings;
  if (path.startsWith('/api/members/')) fail(410, 'Les rôles se gèrent maintenant sur le serveur Discord de la communauté.');
  fail(404, 'Action introuvable.');
}
// An address that leads nowhere (old link, typo): a page saying so, with the way back, instead of a blank page.
function pageNotFound() {
  const page = `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Page introuvable · ENDURANCE MANAGER</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0d0f;color:#e6ecea;font-family:system-ui,sans-serif;text-align:center;padding:24px}main{max-width:520px}h1{font-size:28px;margin:0 0 12px}p{color:#c7d0d4;line-height:1.6}a{color:#5fd3dc}</style></head>
<body><main><h1>Page introuvable</h1><p>Cette page n’existe pas ou plus. Le lien est peut-être ancien ou incomplet.</p><p><a href="/">Revenir à l’accueil</a></p></main></body></html>`;
  return new Response(page, {
    status: 404,
    headers: {'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex'}
  });
}
export default {
  async fetch(request: Request, env: Env, ctx?: ExecutionContext) {
    const pathname = new URL(request.url).pathname;
    if (pathname === '/telemetry/client-error') {
      try {
        return await ingestClientError(request, env);
      } catch {
        return new Response(null, {status: 204});
      }
    }
    // The buttons of the races' threads on Discord (server/discord-interactions.ts).
    if (pathname === '/discord/interactions') return discordInteraction(request, env);
    if (!pathname.startsWith('/api/')) {
      if (pathname.startsWith('/downloads/simhub/pits/v1/')) {
        try {
          const answer = await pitCatalogueDownload(request, env);
          if (answer) return answer;
        } catch {
          return json({error: 'Catalogue momentanément indisponible.'}, 503);
        }
      }
      const asset = await env.ASSETS.fetch(request);
      return asset.status === 404 && (request.headers.get('Accept') || '').includes('text/html') ? pageNotFound() : asset;
    }
    try {
      return await measureRequest(request, env, measuredEnv => api(request, measuredEnv, ctx));
    } catch (error) {
      if (error instanceof HttpError) return json({error: error.message}, error.status);
      const message = String(error.message);
      if (message.includes('participant_already_assigned'))
        return json(
          {
            error:
              'Ce pilote est déjà affecté à un équipage sur ce départ. Modifie son inscription existante, ou retire-le de l’équipage avant de changer de catégorie ou de le déclarer indisponible.'
          },
          409
        );
      if (message.includes('participant_required') || message.includes('participant_fixed'))
        return json({error: 'Recharge le site pour retrouver la fiche du pilote.'}, 409);
      if (message.includes('community_mismatch') || message.includes('community_fixed') || message.includes('community_invalid'))
        return json({error: 'Action refusée : ces données appartiennent à une autre communauté.'}, 403);
      if (message.includes('UNIQUE constraint failed: crew_members.'))
        return json({error: 'Ce pilote appartient déjà à un équipage sur ce départ. Actualise la page.'}, 409);
      if (message.includes('crew_category_in_use'))
        return json(
          {error: 'Ce pilote est affecté à un équipage de cette catégorie. Retire d’abord son affectation pour changer de catégorie.'},
          409
        );
      if (message.includes('crew_event_in_use'))
        return json(
          {error: 'Un équipage utilise encore ce départ ou cette catégorie. Supprime ou modifie cet équipage avant de continuer.'},
          409
        );
      if (message.includes('crew_membership_invalid') || message.includes('crew_invalid'))
        return json(
          {error: 'Affectation impossible : vérifie le départ, la catégorie et la disponibilité du pilote, puis actualise.'},
          409
        );
      if (message.includes('UNIQUE constraint failed: registrations.'))
        return json(
          {
            error:
              'Ce pilote ou ce pseudo est déjà inscrit dans cette catégorie pour ce départ. Modifie l’inscription existante ou choisis une autre catégorie.'
          },
          409
        );
      console.error('API failure', error instanceof Error ? error.message.replace(/[a-f0-9]{64}/g, '[redacted]') : 'unknown');
      return json(
        {error: 'Le service est momentanément indisponible. Tes changements ne sont pas confirmés ; réessaie dans un instant.'},
        503
      );
    }
  }
};
