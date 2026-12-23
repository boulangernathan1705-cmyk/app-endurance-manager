// « À vérifier », the first page of the manager's space (gestionnaire.html): everything that asks for a decision, of every
// community, one line each. The number next to « Espace gestionnaire » in the account menu is the length of this list.
import type {Env, Row} from './types.ts';
import {allCommunities} from './community.ts';
import {discordGuild} from './access.ts';
import {botInvite} from './api-community.ts';
import {fail} from './core.ts';
import {applicableIssue, awaitsIracing} from './iracing-supervision.ts';

const DAY = 86400;
const ERROR_DAYS = 14;
const all = async (env: Env, sql: string, ...params: unknown[]): Promise<Row[]> =>
  (
    await env.DB.prepare(sql)
      .bind(...params)
      .all()
  ).results || [];

// The errors sent by the browsers, one line per message and page whatever the community. « C'est réglé » deletes them:
// the line comes back only if the error happens again.
export async function errorGroups(env: Env, timestamp = Date.now()) {
  const since = Math.floor(timestamp / 1000) - ERROR_DAYS * DAY;
  const rows = await all(
    env,
    `SELECT e.kind, e.message, e.page, e.api_path, e.method, e.detail, e.user_agent, e.viewport, e.online, e.created_at, c.name AS community
    FROM client_errors e LEFT JOIN communities c ON c.id=e.community_id WHERE e.created_at>=? ORDER BY e.created_at DESC LIMIT 500`,
    since
  );
  const groups = new Map<string, Row>();
  for (const row of rows) {
    const key = JSON.stringify([row.message || '', row.page || '']);
    const group = groups.get(key) || {
      key,
      message: row.message || '',
      page: row.page || '',
      count: 0,
      last: row.created_at,
      communities: [],
      times: [],
      sample: row
    };
    group.count++;
    if (row.community && !group.communities.includes(row.community)) group.communities.push(row.community);
    if (group.times.length < 5) group.times.push(row.created_at);
    groups.set(key, group);
  }
  return [...groups.values()];
}
export async function closeErrorGroup(env: Env, input: Row) {
  if (typeof input.message !== 'string' || typeof input.page !== 'string' || !Number.isSafeInteger(input.last))
    fail(400, 'Erreur invalide.');
  // An error received since the list was read stays.
  const result = await env.DB.prepare("DELETE FROM client_errors WHERE COALESCE(message,'')=? AND COALESCE(page,'')=? AND created_at<=?")
    .bind(input.message, input.page, input.last)
    .run();
  return {ok: true, removed: result.meta.changes};
}

// The problems the testers report from the SimHub plugin; the text of one is read on its own. The journals received before
// 23/12/2026 are not shown: they go with their age (server/combos.ts).
const pluginReports = (env: Env) =>
  all(
    env,
    `SELECT r.id, r.created_at AS at, r.version, r.kind, r.note, c.name AS community, COALESCE(NULLIF(m.nickname,''), u.name) AS pilot
    FROM plugin_reports r JOIN users u ON u.id=r.user_id JOIN communities c ON c.id=r.community_id
    LEFT JOIN memberships m ON m.user_id=r.user_id AND m.community_id=r.community_id
    WHERE r.read_at IS NULL AND r.kind<>'journal' ORDER BY r.created_at DESC LIMIT 50`
  );
export async function pluginReport(env: Env, id: string) {
  const row = await env.DB.prepare('SELECT body FROM plugin_reports WHERE id=?').bind(id).first();
  if (!row) fail(404, 'Retour introuvable.');
  let data = null;
  try {
    data = JSON.parse(row.body);
  } catch {
    // An unreadable journal still opens: its note is in the list.
  }
  return {data};
}
export async function readPluginReport(env: Env, id: string, at: number) {
  const result = await env.DB.prepare('UPDATE plugin_reports SET read_at=? WHERE id=?').bind(at, id).run();
  if (!result.meta.changes) fail(404, 'Retour introuvable.');
  return {ok: true};
}

const conflicts = async (env: Env, table: 'lmu_sync_conflicts' | 'iracing_sync_conflicts') =>
  (
    await all(
      env,
      `SELECT c.source_key AS key, c.event_id AS eventId, c.name, c.details,
      (SELECT COUNT(*) FROM registrations WHERE event_id=c.event_id) AS registrations
      FROM ${table} c WHERE c.resolved_at IS NULL ORDER BY c.updated_at DESC LIMIT 60`
    )
  )
    // What iRacing has not published yet asks for nothing: « Calendriers » shows it.
    .filter(row => table === 'lmu_sync_conflicts' || !awaitsIracing(row.eventId, parsed(row.details)))
    .map(({details, ...row}) => ({...row, reason: reasonOf(parsed(details))}));
// What the line says about the race: the only field that differs, else the reason of the report.
function reasonOf(details: Row) {
  const fields = Array.isArray(details.fields) ? details.fields : [],
    decided = fields.filter(applicableIssue);
  return {reason: details.reason || '', fields: (decided.length ? decided : fields).map((item: Row) => item.field).filter(Boolean)};
}
function parsed(raw: string): Row {
  try {
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
}

// The bot of each community: absent from the server, or an error it wrote down (server/recap-discord.ts, crew-discord.ts).
async function botProblems(env: Env) {
  const [communities, errors] = await Promise.all([
    allCommunities(env),
    all(
      env,
      `SELECT c.id, s.last_error AS recap, v.last_error AS voices FROM communities c
      LEFT JOIN community_recap_settings s ON s.community_id=c.id LEFT JOIN community_crew_discord v ON v.community_id=c.id
      WHERE s.last_error IS NOT NULL OR v.last_error IS NOT NULL`
    )
  ]);
  const linked = communities.filter(item => item.discordGuildId);
  const guilds = await Promise.all(linked.map(item => discordGuild(env, item.discordGuildId!).catch(() => null)));
  // Nobody answers: Discord is down (or the bot has no key), not every server without its bot.
  const silent = linked.length > 1 && guilds.every(guild => !guild);
  const items: Row[] = silent ? [{type: 'discord'}] : [];
  linked.forEach((community, index) => {
    const error = errors.find(row => row.id === community.id);
    if (!guilds[index] && !silent)
      items.push({
        type: 'bot',
        slug: community.slug,
        name: community.name,
        absent: true,
        inviteUrl: botInvite(env, community.discordGuildId)
      });
    else if (error) items.push({type: 'bot', slug: community.slug, name: community.name, error: error.recap || error.voices});
  });
  return items;
}

export async function platformTodo(env: Env): Promise<{items: Row[]}> {
  const [requests, bots, lmu, iracing, errors, reports] = await Promise.all([
    all(
      env,
      `SELECT r.id, r.community_name AS name, r.members, r.games, r.created_at AS at, u.name AS requester
      FROM community_requests r JOIN users u ON u.id=r.user_id WHERE r.status='pending' ORDER BY r.created_at`
    ),
    botProblems(env),
    conflicts(env, 'lmu_sync_conflicts'),
    conflicts(env, 'iracing_sync_conflicts'),
    errorGroups(env),
    pluginReports(env)
  ]);
  return {
    items: [
      ...requests.map(row => ({type: 'request', ...row})),
      ...bots,
      ...lmu.map(row => ({type: 'conflict', game: 'lmu', ...row})),
      ...iracing.map(row => ({type: 'conflict', game: 'iracing', ...row})),
      ...errors.map(row => ({type: 'error', ...row})),
      ...reports.map(row => ({type: 'report', ...row}))
    ]
  };
}
