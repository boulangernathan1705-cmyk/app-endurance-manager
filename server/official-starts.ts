// A race whose starts are replaced by the official ones while pilots are entered: each entry, crew, request and reminder
// goes to the nearest official start, no pilot is lost. Used when the manager confirms a change (server/lmu-sync.ts,
// server/iracing-supervision.ts).
import type {Env, Row} from './types.ts';
import {fail} from './core.ts';

const all = async (env: Env, sql: string, ...args: any[]): Promise<Row[]> =>
  (
    await env.DB.prepare(sql)
      .bind(...args)
      .all()
  ).results || [];

export async function entriesOf(env: Env, eventId: string) {
  const [regs, crews, members, requests, reminders, bellReminders] = await Promise.all([
    all(
      env,
      'SELECT id, departure_id, participant_id, user_id, name_key, community_id, category FROM registrations WHERE event_id=?',
      eventId
    ),
    all(env, 'SELECT id, departure_id, category FROM crews WHERE event_id=?', eventId),
    all(env, 'SELECT m.* FROM crew_members m JOIN crews c ON c.id=m.crew_id WHERE c.event_id=?', eventId),
    all(env, "SELECT id, departure_id, registration_ids FROM crew_requests WHERE event_id=? AND status='pending'", eventId),
    all(env, 'SELECT departure_id, community_id, sent_at FROM race_reminders WHERE event_id=?', eventId),
    all(env, 'SELECT departure_id, community_id, user_id, starts_at, sent_at FROM race_bell_reminders WHERE event_id=?', eventId)
  ]);
  return {regs, crews, members, requests, reminders, bellReminders};
}
export type Entries = Awaited<ReturnType<typeof entriesOf>>;

// The categories a pilot or a crew already uses: never dropped.
export const usedCategories = ({regs, crews}: Entries): string[] => [
  ...new Set([...regs, ...crews].map(item => item.category).filter(category => category && category !== '*'))
];

function closestDepartureId(oldDep: Row, targetDeps: Row[]) {
  const timed = targetDeps.filter((d: Row) => !d.tbd && Number.isFinite(d.startsAt));
  const fallback = targetDeps.find((d: Row) => d.tbd) || targetDeps[0];
  const at = Number(oldDep?.startsAt) || 0;
  if (at && timed.length) {
    return timed.reduce((best: Row, item: Row) => (Math.abs(item.startsAt - at) < Math.abs(best.startsAt - at) ? item : best)).id;
  }
  return fallback?.id || null;
}

// The statements that move them, to run before the race takes its new departures; none when every start stays.
export function moveToOfficialStarts(env: Env, eventId: string, oldDeps: Row[], data: Row, entries: Entries, {single = false} = {}) {
  const db = env.DB,
    {regs, crews, members, requests, reminders, bellReminders} = entries;
  const newDepIds = new Set(data.departures.map((d: Row) => d.id));
  const depMap = new Map();
  for (const oldDep of oldDeps) {
    depMap.set(oldDep.id, newDepIds.has(oldDep.id) ? oldDep.id : closestDepartureId(oldDep, data.departures));
  }
  if (![...depMap.entries()].some(([from, to]) => to && from !== to)) return [];

  const statements = [];
  // Step 1: temporarily include both old and new departures on the event so SQLite crew triggers allow moving rows.
  const unionDeps = [...data.departures, ...oldDeps.filter((d: Row) => !newDepIds.has(d.id))];
  statements.push(
    db
      .prepare('UPDATE events SET categories=?, departures=? WHERE id=?')
      .bind(JSON.stringify(data.categories), JSON.stringify(unionDeps), eventId)
  );

  // A crew leaves its start without its pilots, who join it again once everyone has moved.
  const movedCrewIds = new Set(
    crews
      .filter((crew: Row) => depMap.get(crew.departure_id) && depMap.get(crew.departure_id) !== crew.departure_id)
      .map((crew: Row) => crew.id)
  );
  const movedMembers = members.filter((member: Row) => movedCrewIds.has(member.crew_id));
  for (const member of movedMembers)
    statements.push(
      db.prepare('DELETE FROM crew_members WHERE registration_id=? AND crew_id=?').bind(member.registration_id, member.crew_id)
    );
  // Two starts become one with a pilot entered on both: nothing is written, unless the manager was told that he keeps a
  // single entry (single: the one of his crew or of his request first). In two crews at once, only he can choose.
  const tied = new Set([...members.map(m => m.registration_id), ...requests.flatMap(req => JSON.parse(req.registration_ids || '[]'))]);
  const stays = (reg: Row) => (depMap.get(reg.departure_id) || reg.departure_id) === reg.departure_id;
  const order = (reg: Row) => (tied.has(reg.id) ? 0 : 2) + (stays(reg) ? 0 : 1);
  const seen = new Map<string, Row[]>(),
    moves = [];
  for (const reg of [...regs].sort((a, b) => order(a) - order(b))) {
    const target = depMap.get(reg.departure_id) || reg.departure_id;
    const identity = reg.participant_id || reg.user_id || reg.name_key || reg.id;
    const key = JSON.stringify([target, reg.community_id, identity]);
    const previous = seen.get(key) || [];
    const twice = previous.some(
      other => other.departure_id !== reg.departure_id && (other.category === reg.category || tied.has(other.id) || tied.has(reg.id))
    );
    if (twice && !single)
      fail(
        409,
        'Deux inscriptions seraient regroupées sur le même départ. Vérifie les pilotes concernés avant de fusionner ; aucune inscription n’a été supprimée.'
      );
    if (twice && tied.has(reg.id))
      fail(409, 'Un pilote serait dans deux équipages au même départ. Ouvre la course pour choisir : rien n’a changé.');
    if (twice) {
      statements.push(db.prepare('DELETE FROM registrations WHERE id=?').bind(reg.id));
      continue;
    }
    seen.set(key, [...previous, reg]);
    if (target !== reg.departure_id) moves.push(db.prepare('UPDATE registrations SET departure_id=? WHERE id=?').bind(target, reg.id));
  }
  statements.push(...moves);

  // Step 3: move crews, pending crew requests, and sent reminders to their mapped official departure.
  for (const crew of crews) {
    const target = depMap.get(crew.departure_id) || crew.departure_id;
    if (target !== crew.departure_id) {
      statements.push(db.prepare('UPDATE crews SET departure_id=? WHERE id=?').bind(target, crew.id));
    }
  }
  // Restore all original membership columns after both registrations and crews have moved.
  for (const member of movedMembers) {
    const keys = Object.keys(member);
    statements.push(
      db.prepare(`INSERT INTO crew_members(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')})`).bind(...keys.map(k => member[k]))
    );
  }
  for (const req of requests) {
    const target = depMap.get(req.departure_id) || req.departure_id;
    if (target !== req.departure_id) {
      statements.push(db.prepare('UPDATE crew_requests SET departure_id=? WHERE id=?').bind(target, req.id));
    }
  }
  for (const rem of reminders) {
    const target = depMap.get(rem.departure_id) || rem.departure_id;
    if (target !== rem.departure_id) {
      statements.push(
        db
          .prepare('DELETE FROM race_reminders WHERE event_id=? AND departure_id=? AND community_id=?')
          .bind(eventId, rem.departure_id, rem.community_id),
        db
          .prepare('INSERT OR IGNORE INTO race_reminders(event_id, departure_id, community_id, sent_at) VALUES(?,?,?,?)')
          .bind(eventId, target, rem.community_id, rem.sent_at)
      );
    }
  }
  for (const rem of bellReminders) {
    const target = depMap.get(rem.departure_id) || rem.departure_id;
    if (target !== rem.departure_id) {
      statements.push(
        db
          .prepare('DELETE FROM race_bell_reminders WHERE event_id=? AND departure_id=? AND community_id=? AND user_id=? AND starts_at=?')
          .bind(eventId, rem.departure_id, rem.community_id, rem.user_id, rem.starts_at),
        db
          .prepare(
            'INSERT OR IGNORE INTO race_bell_reminders(event_id, departure_id, community_id, user_id, starts_at, sent_at) VALUES(?,?,?,?,?,?)'
          )
          .bind(eventId, target, rem.community_id, rem.user_id, rem.starts_at, rem.sent_at)
      );
    }
  }
  return statements;
}
