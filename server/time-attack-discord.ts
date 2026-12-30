import type {Env, Row} from './types.ts';
import {discordRequest} from './recap-discord.ts';
import {communityById} from './community.ts';
import {siteOf} from './discord-weekly-snapshot.ts';
import {isDevelopment} from './dev-environment.ts';
import {timeAttackAvailable} from './time-attack.ts';
import {EVENT_SIMS} from '../shared/catalog.ts';
import {flagEmoji} from '../shared/circuit-flags.ts';
import {parisMonth} from '../shared/season.ts';

const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Paris',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
});
export function timeAttackAnnouncementDue(timestamp: number) {
  const parts = Object.fromEntries(clock.formatToParts(timestamp).map(p => [p.type, p.value]));
  return parts.day === '01' && Number(parts.hour) >= 8;
}
const OLD_SIMS: Record<string, string> = {ac: 'Assetto Corsa', acc: 'Assetto Corsa Competizione', other: 'Autre simulateur'};
export function timeAttackAnnouncementPayload(row: Row, site?: string) {
  const sim = EVENT_SIMS.find(s => s.id === row.sim)?.name || OLD_SIMS[row.sim] || row.sim;
  const month = new Intl.DateTimeFormat('fr-FR', {month: 'long', year: 'numeric', timeZone: 'UTC'}).format(
    new Date(row.month + '-01T12:00:00Z')
  );
  const content = [
    '🏁 **Time Attack TDZ — ' + month + '**',
    sim + ' · ' + row.car + ' · ' + `${row.sim === 'acrally' ? '' : flagEmoji(row.circuit)} ${row.circuit}`.trim(),
    row.conditions ? 'Conditions : ' + row.conditions : '',
    row.announcement || row.description || 'À vos tondeuses ! Ajoute ton meilleur chrono sur Endurance Manager.',
    site ? site + '/lmu/#time-attack' : ''
  ]
    .filter(Boolean)
    .join('\n\n');
  return {content: content.slice(0, 2000), allowed_mentions: {parse: []}};
}
// Uses an existing Discord scheduler slot, only on the first day of the month.
// One challenge per pass. A durable claim precedes the send; ambiguous failures never auto-repost.
export async function syncTimeAttackAnnouncements(env: Env, timestamp = Date.now(), request = discordRequest) {
  if (!env?.DB || !env.DISCORD_BOT_TOKEN || isDevelopment(env) || !timeAttackAnnouncementDue(timestamp)) return false;
  const month = parisMonth(timestamp);
  const rows =
    (
      await env.DB.prepare(
        `SELECT c.community_id,c.month,c.sim,c.car,c.circuit,c.conditions,c.announcement,c.description,s.channel_id
  FROM time_attack_challenges c JOIN time_attack_announcement_settings s ON s.community_id=c.community_id AND s.enabled=1
  LEFT JOIN time_attack_announcement_log l ON l.community_id=c.community_id AND l.month=c.month AND l.sim=c.sim
  WHERE c.month=? AND l.community_id IS NULL ORDER BY c.community_id,c.sim LIMIT 3`
      )
        .bind(month)
        .all()
    ).results || [];
  for (const row of rows) {
    const community = await communityById(env, row.community_id);
    if (!community?.discordGuildId || !timeAttackAvailable(env, community)) continue;
    const claim = await env.DB.prepare(
      `INSERT INTO time_attack_announcement_log(community_id,month,sim,channel_id,status,attempted_at)
   SELECT c.community_id,c.month,c.sim,s.channel_id,'sending',? FROM time_attack_challenges c JOIN time_attack_announcement_settings s ON s.community_id=c.community_id
   WHERE c.community_id=? AND c.month=? AND c.sim=? AND s.enabled=1 AND s.channel_id=? ON CONFLICT(community_id,month,sim) DO NOTHING`
    )
      .bind(timestamp, row.community_id, row.month, row.sim, row.channel_id)
      .run();
    if (!claim.meta.changes) continue;
    try {
      const budget = {left: 2};
      const channel = await request(env, 'GET', '/channels/' + row.channel_id, null, budget);
      if (String(channel?.guild_id) !== String(community.discordGuildId) || ![0, 5].includes(channel?.type))
        throw Error('Salon Time Attack invalide.');
      const sent = await request(
        env,
        'POST',
        '/channels/' + row.channel_id + '/messages',
        timeAttackAnnouncementPayload(row, siteOf(env, community).url),
        budget
      );
      await env.DB.prepare("UPDATE time_attack_announcement_log SET status='sent',message_id=? WHERE community_id=? AND month=? AND sim=?")
        .bind(String(sent.id), row.community_id, row.month, row.sim)
        .run();
    } catch (error) {
      // A definite rate-limit rejection did not create a message; let the existing cron retry later.
      if (error.status === 429)
        await env.DB.prepare("DELETE FROM time_attack_announcement_log WHERE community_id=? AND month=? AND sim=? AND status='sending'")
          .bind(row.community_id, row.month, row.sim)
          .run();
      else
        await env.DB.prepare("UPDATE time_attack_announcement_log SET status='error' WHERE community_id=? AND month=? AND sim=?")
          .bind(row.community_id, row.month, row.sim)
          .run();
      console.error('Time Attack announcement failed', community.slug, error instanceof Error ? error.message : 'unknown');
    }
    return true;
  }
  return false;
}
