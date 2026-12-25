// The platform managers' actions, behind the page « Espace gestionnaire » (called by server/worker.ts).
import type {ApiCall, Form} from './types.ts';
import {grindfestAvailable} from '../shared/grindfest.ts';
import {fail, now, baseDomain, json, body, text, rateLimit} from './core.ts';
import {closeCommunityRequest} from './community-requests.ts';
import {allCommunities, appearanceOf, communityUrl, communitySlug} from './community.ts';
import {isDevelopment} from './dev-environment.ts';
import {communityAdmins, discordGuild} from './access.ts';
import {closeErrorGroup, platformTodo, pluginReport, readPluginReport} from './platform-todo.ts';
import {notify} from './notifications.ts';
import {fillTdzCopy, removeTdzCopy} from './demo-tdz.ts';
import {setupOfficialServer} from './official-discord.ts';
import {botInvite} from './api-community.ts';
import {syncIracingEvents} from './iracing-import.ts';
import {iracingSupervision, resolveIracingConflict} from './iracing-supervision.ts';
import {lmuSupervision, saveLmuConfig, syncLmuEvents, importPastedLmu, resolveLmuConflict} from './lmu-sync.ts';
import {checkClosedDiscordThread, discordSupervision} from './discord-supervision.ts';
import {discordPreviewAvailable, diagnoseDiscordPreview} from './discord-test-preview.ts';
import {realDiscordPreview} from './discord-real-preview.ts';
// What a new community starts with, from its simulators: its admins turn the rest on or off. Nothing on Discord.
const FIRST_MODULES: Record<string, string[]> = {
  lmu: ['soloRaces', 'lmuWeeklySolo'],
  iracing: ['iracingImport', 'soloRaces'],
  both: ['iracingImport', 'soloRaces', 'lmuWeeklySolo']
};
// Answers the request when it is one of the platform's actions, else null.
export async function platformApi({path, method, request, env, actor, community, mainAddress}: ApiCall): Promise<Response | null> {
  if (path === '/api/platform/todo' && method === 'GET') {
    if (!actor.manager) fail(403, 'Réservé aux gestionnaires de la plateforme.');
    return json(await platformTodo(env));
  }
  if (path === '/api/platform/errors' && method === 'DELETE') {
    if (!actor.manager) fail(403, 'Réservé aux gestionnaires de la plateforme.');
    return json(await closeErrorGroup(env, await body(request)));
  }
  const report = path.match(/^\/api\/platform\/reports\/([a-f0-9-]{36})$/);
  if (report && ['GET', 'PATCH'].includes(method)) {
    if (!actor.manager) fail(403, 'Réservé aux gestionnaires de la plateforme.');
    return json(await (method === 'GET' ? pluginReport(env, report[1]) : readPluginReport(env, report[1], now())));
  }
  if (path === '/api/platform/iracing' && ['GET', 'POST', 'PATCH'].includes(method)) {
    if (!actor.manager) fail(403, 'Réservé aux gestionnaires de la plateforme.');
    if (method === 'GET') return json(await iracingSupervision(env));
    if (method === 'PATCH') {
      const input = await body(request);
      if (typeof input.key !== 'string' || input.key.length > 150 || !Number.isSafeInteger(input.revision)) fail(400, 'Conflit invalide.');
      return json(await resolveIracingConflict(env, input.key, input.revision, input.action));
    }
    try {
      const result = await syncIracingEvents(env);
      return json(result, result.busy ? 409 : 200);
    } catch {
      fail(502, 'Le calendrier iRacing est momentanément indisponible. Consulte le suivi des sources.');
    }
  }
  if (path === '/api/platform/lmu/config' && method === 'PUT') {
    if (!actor.manager) fail(403, 'Réservé aux gestionnaires de la plateforme.');
    const input = await body(request, 2048);
    return json(await saveLmuConfig(env, input));
  }
  if (path === '/api/platform/lmu' && ['GET', 'POST', 'PATCH'].includes(method)) {
    if (!actor.manager) fail(403, 'Réservé aux gestionnaires de la plateforme.');
    if (method === 'GET') return json(await lmuSupervision(env));
    if (method === 'PATCH') {
      const input = await body(request);
      if (typeof input.key !== 'string' || input.key.length > 180 || !Number.isSafeInteger(input.revision))
        fail(400, 'Signalement invalide.');
      return json(await resolveLmuConflict(env, input.key, input.revision, input.action));
    }
    const input = await body(request, 65_536).catch((): Form => ({}));
    if (typeof input?.paste === 'string') {
      const result = await importPastedLmu(env, input.paste, {preview: input.preview === true});
      return json(result, result.busy ? 409 : 200);
    }
    try {
      const result = await syncLmuEvents(env);
      return json(result, result.busy ? 409 : 200);
    } catch {
      fail(502, 'La synchronisation LMU a échoué. Consulte le suivi des sources.');
    }
  }
  if (path === '/api/platform/discord/test-preview') {
    if (!isDevelopment(env) || new URL(request.url).origin !== 'https://dev.endurance-manager.app') fail(404, 'Fonction indisponible.');
    if (!actor.user || !actor.manager) fail(403, 'Réservé aux gestionnaires de la plateforme.');
    if (method !== 'POST') fail(405, 'Méthode non autorisée.');
    if (request.headers.get('Origin') !== 'https://dev.endurance-manager.app') fail(403, 'Origine refusée.');
    const input = await body(request, 256);
    if (!['APERÇU', 'DIAGNOSTIC', 'PREPARER_LOGOS'].includes(input.confirm) || Object.keys(input).length !== 1)
      fail(400, 'Confirme l’envoi du test.');
    const diagnose = input.confirm === 'DIAGNOSTIC';
    await rateLimit(request, env, diagnose ? 'discord-test-diagnostic' : 'discord-test-preview', diagnose ? 8 : 4);
    const result: Form = diagnose ? {...(await diagnoseDiscordPreview(env)), sent: 0} : await realDiscordPreview(env, actor, input.confirm);
    // Deliberately log only safe status fields: never the webhook URL, token, raw Discord response or user data.
    console.log('discord-test-preview', {
      action: diagnose ? 'diagnostic' : input.confirm === 'PREPARER_LOGOS' ? 'logos' : 'send',
      ok: result.ok,
      stage: result.stage || 'finished',
      httpStatus: result.httpStatus || 0,
      discordCode: result.discordCode || 0,
      sent: result.sent || 0
    });
    return json(result);
  }
  if (path === '/api/platform/discord/supervision' && method === 'GET') {
    if (!actor.manager) fail(403, 'Réservé aux gestionnaires de la plateforme.');
    return json({
      ...(await discordSupervision(env)),
      testPreviewAvailable:
        isDevelopment(env) && Boolean(request?.url) && new URL(request.url).origin === 'https://dev.endurance-manager.app',
      testPreviewConfigured: discordPreviewAvailable(env)
    });
  }
  if (path === '/api/platform/discord/supervision/thread' && method === 'GET') {
    if (!actor.manager) fail(403, 'Réservé aux gestionnaires de la plateforme.');
    const params = new URL(request.url).searchParams;
    const slug = params.get('community'),
      eventId = params.get('event');
    if (!slug || !eventId) fail(400, 'Choisis une communauté et un fil.');
    const result = await checkClosedDiscordThread(env, slug, eventId);
    if (!result) fail(404, 'Fil fermé introuvable dans le suivi de cette communauté.');
    return json(result);
  }
  // The development site only: weeks like those of the TDZ, fictional, in the community shown (server/demo-tdz.ts).
  if (path === '/api/platform/tdz-copy' && ['POST', 'DELETE'].includes(method)) {
    if (!isDevelopment(env)) fail(404, 'Fonction indisponible.');
    if (!actor.manager) fail(403, 'Réservé aux gestionnaires de la plateforme.');
    return json({ok: true, ...(await (method === 'POST' ? fillTdzCopy : removeTdzCopy)(env, community))});
  }
  // The official Discord server: the bot makes the categories, channels, forums and roles that are missing.
  if (path === '/api/platform/official/setup' && method === 'POST') {
    if (!actor.manager) fail(403, 'Réservé aux gestionnaires de la plateforme.');
    if (!mainAddress || !community.discordGuildId) fail(400, 'Relie d’abord le Discord officiel à l’adresse principale.');
    try {
      const result = await setupOfficialServer(env, community.discordGuildId);
      // The races' categories go right under « 📌 INFOS » (anchor of the recap in « une catégorie par course »).
      if (result.anchor)
        await env.DB.prepare(
          `UPDATE community_recap_settings SET destination_id=CASE WHEN destination_id<>'' THEN ?1 ELSE '' END,
        destination_name=CASE WHEN destination_id<>'' THEN ?2 ELSE '' END,iracing_destination_id=CASE WHEN iracing_destination_id<>'' THEN ?1 ELSE '' END,
        iracing_destination_name=CASE WHEN iracing_destination_id<>'' THEN ?2 ELSE '' END,revision=revision+1 WHERE community_id=?3 AND mode='events' AND guild_id=?4`
        )
          .bind(result.anchor, '📌 INFOS', community.id, community.discordGuildId)
          .run();
      // What @everyone, the Staff and the Organisateur may do on the site.
      await env.DB.batch(
        Object.entries(result.site).map(([role, permissions]) =>
          env.DB.prepare(
            `INSERT INTO community_role_permissions(community_id,discord_role_id,permissions,updated_at) VALUES(?,?,?,?)
        ON CONFLICT(community_id,discord_role_id) DO UPDATE SET permissions=excluded.permissions,updated_at=excluded.updated_at`
          ).bind(community.id, role, JSON.stringify(permissions), now())
        )
      );
      const {site, ...shown} = result;
      return json({ok: true, ...shown});
    } catch (error) {
      return json({error: error.message, made: error.made || [], kept: error.kept || []}, error.status || 502);
    }
  }
  // A community with no race and no pilot yet (made by mistake): its settings and members go with it. Never the
  // community of the main address.
  const platformCommunity = path.match(/^\/api\/platform\/communities\/([a-z0-9-]{3,40})$/);
  if (platformCommunity && method === 'DELETE') {
    if (!actor.manager) fail(403, 'Réservé aux gestionnaires de la plateforme.');
    const row = await env.DB.prepare('SELECT id, slug FROM communities WHERE slug=?').bind(platformCommunity[1]).first();
    if (!row) fail(404, 'Communauté introuvable.');
    if (row.slug === communitySlug(env, null)) fail(400, 'La communauté de l’adresse principale ne se supprime pas.');
    const used = await env.DB.prepare(
      'SELECT (SELECT COUNT(*) FROM events WHERE community_id=?) + (SELECT COUNT(*) FROM participants WHERE community_id=?) AS n'
    )
      .bind(row.id, row.id)
      .first();
    if (Number(used?.n) > 0) fail(409, 'Cette communauté a déjà des courses ou des pilotes : elle ne peut pas être supprimée.');
    await env.DB.batch([
      ...[
        'iracing_imports',
        'memberships',
        'community_role_permissions',
        'community_accesses',
        'community_recaps',
        'discord_weekly_state',
        'community_banners',
        'community_event_logos'
      ].map(table => env.DB.prepare(`DELETE FROM ${table} WHERE community_id=?`).bind(row.id)),
      env.DB.prepare('DELETE FROM communities WHERE id=?').bind(row.id)
    ]);
    return json({ok: true});
  }
  // The « Plugin SimHub » module (permission and data « combos »): opened for a community by the platform managers only.
  if (platformCommunity && method === 'PATCH') {
    if (!actor.manager) fail(403, 'Réservé aux gestionnaires de la plateforme.');
    const input = await body(request);
    if (typeof input.plugin !== 'boolean') fail(400, 'Réglage inconnu.');
    const row = await env.DB.prepare('SELECT id FROM communities WHERE slug=?').bind(platformCommunity[1]).first();
    if (!row) fail(404, 'Communauté introuvable.');
    await env.DB.prepare(`UPDATE communities SET modules=json_set(COALESCE(modules,'{}'),'$.combos',json(?)) WHERE id=?`)
      .bind(String(input.plugin), row.id)
      .run();
    return json({ok: true, plugin: input.plugin});
  }
  if (path === '/api/platform/communities' && method === 'GET') {
    if (!actor.manager) fail(403, 'Réservé aux gestionnaires de la plateforme.');
    const list = [];
    const [communities, {results: counts}] = await Promise.all([
      allCommunities(env),
      env.DB.prepare(
        `SELECT c.id,
          (SELECT COUNT(*) FROM memberships m WHERE m.community_id=c.id) AS members,
          (SELECT COUNT(*) FROM participants p WHERE p.community_id=c.id AND p.user_id IS NOT NULL) AS pilots,
          (SELECT COUNT(*) FROM participants p WHERE p.community_id=c.id)
            + (SELECT COUNT(*) FROM events e WHERE e.community_id=c.id) AS used
        FROM communities c`
      ).all()
    ]);
    const guilds = await Promise.all(
      communities.map(item => (item.discordGuildId ? discordGuild(env, item.discordGuildId).catch(() => null) : null))
    );
    // Administrators of their Discord server, or by one of their roles (« Administrer »).
    const admins = (await Promise.all(communities.map(item => communityAdmins(env, item)))).flat();
    const {results: names} = await env.DB.prepare(
      `SELECT m.community_id, COALESCE(NULLIF(m.nickname,''), u.name) AS name FROM json_each(?) j
        JOIN memberships m ON m.user_id=json_extract(j.value,'$.user_id') AND m.community_id=json_extract(j.value,'$.community_id')
        JOIN users u ON u.id=m.user_id ORDER BY name COLLATE NOCASE`
    )
      .bind(JSON.stringify(admins))
      .all();
    for (const [index, item] of communities.entries()) {
      const discord = guilds[index],
        count = counts.find(row => row.id === item.id),
        look = appearanceOf(item);
      list.push({
        slug: item.slug,
        name: item.name,
        url: communityUrl(env, item),
        guildId: item.discordGuildId,
        discordServer: discord?.name || null,
        botPresent: Boolean(discord),
        botInviteUrl: botInvite(env, item.discordGuildId),
        plugin: item.modules?.combos === true,
        shortName: item.shortName,
        accent: look.accent,
        logoUrl: look.logoUrl,
        bannerUrl: look.bannerUrl ? communityUrl(env, item) + look.bannerUrl : null,
        members: Number(count?.members) || 0,
        pilots: Number(count?.pilots) || 0,
        admins: names.filter(row => row.community_id === item.id).map(row => row.name),
        modules: Object.keys(item.modules || {}).filter(key => item.modules[key] === true),
        main: item.slug === communitySlug(env, null),
        gridfest: grindfestAvailable(item, isDevelopment(env)),
        // An empty community (no race, no pilot) is the only one that can be deleted, never the main address's.
        deletable: !Number(count?.used) && item.slug !== communitySlug(env, null)
      });
    }
    return json({
      communities: list,
      baseDomain: baseDomain(env) || null,
      testSite: isDevelopment(env),
      official: mainAddress && community.discordGuildId ? list.find(item => item.guildId === community.discordGuildId) || null : null
    });
  }
  if (path === '/api/platform/communities' && method === 'POST') {
    if (!actor.manager) fail(403, 'Réservé aux gestionnaires de la plateforme.');
    // The test site has its own database: a community made there could never be reached at its address.
    if (isDevelopment(env))
      fail(403, 'Ce site est la version de test : une communauté créée ici n’est pas accessible. Crée-la depuis endurance-manager.app.');
    const input = await body(request);
    const name = text(input.name, 80, 'Nom de la communauté'),
      shortName = text(input.shortName, 12, 'Nom court');
    const slug = String(input.slug || '')
      .trim()
      .toLowerCase();
    if (!/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(slug))
      fail(400, 'L’adresse : 3 à 40 caractères, lettres minuscules, chiffres et tirets (pas au début ni à la fin).');
    const guildId = String(input.guildId || '').trim();
    if (!/^\d{15,22}$/.test(guildId))
      fail(400, 'L’ID du serveur Discord : un nombre de 17 à 20 chiffres (clic droit sur le serveur → Copier l’identifiant du serveur).');
    const games = String(input.games || '');
    if (games && !Object.hasOwn(FIRST_MODULES, games)) fail(400, 'Choisis le ou les simulateurs de la communauté.');
    const modules = Object.fromEntries((FIRST_MODULES[games] || []).map(key => [key, true]));
    if (await env.DB.prepare('SELECT 1 FROM communities WHERE discord_guild_id=?').bind(guildId).first())
      fail(409, 'Ce serveur Discord est déjà relié à une communauté.');
    try {
      await env.DB.prepare('INSERT INTO communities(id,slug,name,short_name,discord_guild_id,modules,created_at) VALUES(?,?,?,?,?,?,?)')
        .bind(crypto.randomUUID(), slug, name, shortName, guildId, JSON.stringify(modules), now())
        .run();
    } catch (error) {
      if (/UNIQUE|CHECK|constraint/i.test(String(error?.message)))
        fail(409, 'Cette adresse est déjà prise ou réservée : choisis-en une autre.');
      throw error;
    }
    // Created from a request of the page « Demander un espace »: that request is done.
    const requester = await closeCommunityRequest(env, input.requestId);
    const url = communityUrl(env, {slug}),
      told = requester
        ? await notify(
            env,
            [{user_id: requester, community_id: 'official'}],
            'community_ready',
            {id: null, name, community_id: 'official'},
            {url}
          )
        : 0;
    return json({ok: true, url, botInviteUrl: botInvite(env, guildId), told: told > 0}, 201);
  }
  return null;
}
