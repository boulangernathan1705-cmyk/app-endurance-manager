import type {Community, Env, Row} from './types.ts';
import {id, now} from './core.ts';
import {notificationPayload} from './notifications.ts';

export const BELL_REMINDER_WINDOW = 24 * 3600_000;
const MAX_STARTS_PER_RUN = 3;
const MAX_PILOTS_PER_START = 200;
const PILOTS_PER_BATCH = 25;

// The bell, 24 h before a start: every pilot entered there in the community, with their crew and its voice channel.
// Tracked per pilot and start time in race_bell_reminders so late entries and moved starts are notified,
// with mark + notification written together in one D1 batch transaction.
export async function bellReminders(env: Env, timestamp: number, communities: Community[]) {
  if (!communities.length) return 0;
  let told = 0;
  // The starts of the coming 24 h with at least one eligible pilot not reminded yet for this start time.
  // The coming races are read once (CROSS JOIN keeps this order), not once per community.
  // Apply the indexed lower bound before reading departures. The last start can be beyond 24 h
  // while one of the earlier departures of the same race still needs a reminder.
  const starts =
    (
      await env.DB.prepare(
        `SELECT k.value AS community_id, e.id, e.name, e.circuit, e.community_id AS event_community,
      json_extract(j.value,'$.id') AS departure_id, CAST(json_extract(j.value,'$.startsAt') AS INTEGER) AS starts_at
    FROM events e CROSS JOIN json_each(e.departures) j CROSS JOIN json_each(?) k
    WHERE (e.community_id=k.value OR e.community_id='official') AND e.last_start > ?
      AND e.schedule_pending=0 AND COALESCE(json_extract(j.value,'$.tbd'),0)=0
      AND json_extract(j.value,'$.startsAt') > ? AND json_extract(j.value,'$.startsAt') <= ?
      AND EXISTS(
        SELECT 1 FROM registrations g
        JOIN participants p ON p.id=g.participant_id
        WHERE g.event_id=e.id AND g.departure_id=json_extract(j.value,'$.id') AND g.community_id=k.value
          AND p.user_id IS NOT NULL AND p.user_id NOT LIKE 'system:%' AND g.status!='unavailable'
          AND NOT EXISTS(
            SELECT 1 FROM race_bell_reminders br
            WHERE br.event_id=e.id AND br.departure_id=json_extract(j.value,'$.id')
              AND br.community_id=k.value AND br.user_id=p.user_id
              AND br.starts_at=CAST(json_extract(j.value,'$.startsAt') AS INTEGER)
          )
          AND NOT EXISTS(
            SELECT 1 FROM race_reminders legacy
            WHERE legacy.event_id=e.id AND legacy.departure_id=json_extract(j.value,'$.id')
              AND legacy.community_id=k.value
              AND legacy.sent_at <= CAST(json_extract(j.value,'$.startsAt') AS INTEGER)
              AND legacy.sent_at >= CAST(json_extract(j.value,'$.startsAt') AS INTEGER) - ?
              AND COALESCE(g.created_at, 0) * 1000 <= legacy.sent_at
          )
      )
    LIMIT ${MAX_STARTS_PER_RUN}`
      )
        .bind(
          JSON.stringify(communities.map((item: Row) => item.id)),
          timestamp,
          timestamp,
          timestamp + BELL_REMINDER_WINDOW,
          BELL_REMINDER_WINDOW
        )
        .all()
    ).results || [];

  for (const start of starts) {
    const startsAt = Number(start.starts_at);
    const entries =
      (
        await env.DB.prepare(
          `SELECT p.user_id, c.id AS crew_id, c.name AS crew_name, d.voice_id, d.guild_id
      FROM registrations r
      JOIN participants p ON p.id=r.participant_id
      LEFT JOIN crew_members cm ON cm.registration_id=r.id
      LEFT JOIN crews c ON c.id=cm.crew_id
      LEFT JOIN crew_discord d ON d.crew_id=c.id AND d.closed_at IS NULL AND d.voice_id IS NOT NULL
      WHERE r.event_id=? AND r.departure_id=? AND r.community_id=?
        AND p.user_id IS NOT NULL AND p.user_id NOT LIKE 'system:%' AND r.status!='unavailable'
        AND NOT EXISTS(
          SELECT 1 FROM race_bell_reminders br
          WHERE br.event_id=? AND br.departure_id=? AND br.community_id=? AND br.user_id=p.user_id AND br.starts_at=?
        )
        AND NOT EXISTS(
          SELECT 1 FROM race_reminders legacy
          WHERE legacy.event_id=? AND legacy.departure_id=? AND legacy.community_id=?
            AND legacy.sent_at <= ? AND legacy.sent_at >= ? - ?
            AND COALESCE(r.created_at, 0) * 1000 <= legacy.sent_at
        )`
        )
          .bind(
            start.id,
            start.departure_id,
            start.community_id,
            start.id,
            start.departure_id,
            start.community_id,
            startsAt,
            start.id,
            start.departure_id,
            start.community_id,
            startsAt,
            startsAt,
            BELL_REMINDER_WINDOW
          )
          .all()
      ).results || [];

    // Deduplicate per pilot (prefer an entry assigned to a crew if registered in multiple categories).
    const pilots = new Map();
    for (const entry of entries) {
      const existing = pilots.get(entry.user_id);
      if (!existing || (!existing.crew_id && entry.crew_id)) pilots.set(entry.user_id, entry);
      if (pilots.size >= MAX_PILOTS_PER_START) break;
    }
    if (!pilots.size) continue;

    const event = {id: start.id, name: start.name, circuit: start.circuit, community_id: start.event_community};
    const departure = {startsAt, tbd: false};
    const official = start.event_community === 'official' ? 1 : 0;
    const createdAt = now();
    const list = [...pilots.values()];

    for (let offset = 0; offset < list.length; offset += PILOTS_PER_BATCH) {
      const chunk = list.slice(offset, offset + PILOTS_PER_BATCH);
      const statements = [];
      for (const entry of chunk) {
        const data = entry.crew_id
          ? {
              crewName: entry.crew_name,
              ...(entry.voice_id ? {channelUrl: `https://discord.com/channels/${entry.guild_id}/${entry.voice_id}`} : {})
            }
          : {};
        const payload = notificationPayload(event, {departure, ...data});
        // Primary key on race_bell_reminders aborts the batch on concurrent conflict: zero duplicate notifications,
        // and any DB failure rolls back both mark and notification so nothing is silently lost.
        statements.push(
          env.DB.prepare(
            'INSERT INTO race_bell_reminders(event_id,departure_id,community_id,user_id,starts_at,sent_at) VALUES(?,?,?,?,?,?)'
          ).bind(start.id, start.departure_id, start.community_id, entry.user_id, startsAt, timestamp),
          env.DB.prepare(
            'INSERT INTO notifications(id,user_id,community_id,official,kind,event_id,data,created_at) VALUES(?,?,?,?,?,?,?,?)'
          ).bind(id(), entry.user_id, start.community_id, official, 'race_reminder', start.id, payload, createdAt)
        );
      }
      try {
        await env.DB.batch(statements);
        told += chunk.length;
      } catch (error) {
        const message = error instanceof Error ? error.message : 'unknown';
        if (!/UNIQUE constraint failed/i.test(message)) {
          console.error('Bell reminder batch failed', message.slice(0, 80));
        }
      }
    }
  }
  return told;
}
