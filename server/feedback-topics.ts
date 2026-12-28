import type {Community, Env, Row} from './types.ts';
import {getLmuWeeklySolo} from './lmu-sync.ts';
import {raceTopic, roundTopic, timeAttackTopic} from '../shared/feedback-topics.ts';
import {fail} from './core.ts';
import {lmuSoloAvailable} from './dev-environment.ts';
import {roundStartsFromRules} from '../shared/lmu-schedule.ts';
import {REVIEW_WINDOW, REVIEW_REPLY_WINDOW, REVIEW_RETENTION} from './review-rules.ts';
import {timeAttackAvailable} from './time-attack.ts';
const DAY = 86400000;
function startsFor(item: Row, week: string): number[] {
  const dated = (item.starts || []).filter(Number.isFinite);
  if (dated.length) return dated;
  const anchor = Date.parse(week + 'T00:00:00Z');
  if (!Number.isFinite(anchor)) return [];
  const dow = new Date(anchor).getUTCDay();
  return (item.scheduleRules || []).flatMap((rule: Row) =>
    (rule.days || []).flatMap((day: number) =>
      (rule.times || [])
        .filter((t: Row) => Number.isInteger(t.h) && Number.isInteger(t.min))
        .map((t: Row) => anchor + ((day - dow + 7) % 7) * DAY + (t.h * 60 + t.min) * 60000)
    )
  );
}
function period(start: number, end: number, name: string, key: string) {
  if (!Number.isFinite(start) || !Number.isFinite(end)) fail(404, 'Période non renseignée.');
  return {
    id: key,
    name,
    topicTiming: {
      opensAt: start,
      ratingEndsAt: end + REVIEW_WINDOW,
      replyEndsAt: end + REVIEW_REPLY_WINDOW,
      discussionEndsAt: end + REVIEW_RETENTION
    }
  };
}
export async function resolveFeedbackTopic(env: Env, community: Community, key: string): Promise<Row> {
  let parts;
  try {
    parts = JSON.parse(key);
  } catch {
    fail(404, 'Discussion introuvable.');
  }
  if (!Array.isArray(parts) || key.length > 1000) fail(404, 'Discussion introuvable.');
  if (parts[0] === 'ta' && parts.length === 3 && timeAttackAvailable(env, community)) {
    const row = await env.DB.prepare('SELECT month,sim,car FROM time_attack_challenges WHERE community_id=? AND month=? AND sim=?')
      .bind(community.id, parts[1], parts[2])
      .first();
    if (
      row &&
      timeAttackTopic(row) === key &&
      row.month <= new Date(Date.now()).toLocaleDateString('sv-SE', {timeZone: 'Europe/Paris'}).slice(0, 7)
    ) {
      const start = Date.parse(row.month + '-01T00:00:00Z'),
        next = new Date(start);
      next.setUTCMonth(next.getUTCMonth() + 1);
      return period(start, +next, row.car, key);
    }
  }
  if (lmuSoloAvailable(env) && community.modules?.lmuWeeklySolo === true && (parts[0] === 'lmu' || parts[0] === 'champ')) {
    // Catalogue is official and shared; all writes remain in the authenticated community.
    const data = await getLmuWeeklySolo(env);
    for (const week of data?.weeks || []) {
      for (const rank of ['bronze', 'silver', 'gold', 'weekly']) {
        const races = rank === 'weekly' ? week.weekly : week.daily?.[rank]?.races;
        for (const race of races || [])
          if (raceTopic(week.weekStart, rank, race) === key) {
            const day = Date.parse(week.weekStart + 'T10:00:00Z');
            // Daily races recur during their published week: open ratings at the week boundary,
            // not at an invented individual departure. Hebdo still requires a dated start.
            const starts = startsFor(race, week.weekStart);
            return period(
              starts.length ? Math.min(...starts) : rank === 'weekly' ? day + 7 * DAY : day,
              day + 7 * DAY,
              race.name || race.title,
              key
            );
          }
      }
    }
    for (const series of data?.season?.soloChampionships || [])
      for (const round of series.rounds || [])
        if (roundTopic(data.season, series, round) === key) {
          const day = Date.parse(round.weekStart + 'T10:00:00Z');
          const dated = (round.starts || []).filter(Number.isFinite),
            starts = dated.length ? dated : roundStartsFromRules(series.scheduleRules, round.weekStart, series.opensMinutes);
          return period(starts.length ? Math.min(...starts) : day + 7 * DAY, day + 7 * DAY, series.name, key);
        }
  }
  // A synchronized week can leave the catalogue before its discussion retention ends.
  const saved = await env.DB.prepare('SELECT * FROM topic_feedback_sessions WHERE event_id=? AND community_id=?')
    .bind(key, community.id)
    .first();
  if (saved)
    return {
      id: key,
      name: saved.title,
      topicTiming: {
        opensAt: saved.opens_at,
        ratingEndsAt: saved.rating_ends_at,
        replyEndsAt: saved.reply_ends_at,
        discussionEndsAt: saved.expires_at
      }
    };
  fail(404, 'Discussion introuvable.');
}
