import type {Actor, Community, Env, Row} from './types.ts';
import {hash} from './core.ts';
import {isDevelopment} from './dev-environment.ts';

// A database-wide revision is deliberately conservative: official races and pilots' alternate
// communities can change any list. The indexed clocks also change without a write (archive,
// end of the one-day upcoming margin, and the stream crew lookup's one-day lifetime).
export async function eventListTag(
  env: Env,
  actor: Omit<Actor, 'permissions'> & {permissions?: Iterable<string>},
  community: Pick<Community, 'id'>,
  {game, scope, origin, at}: {game: string | null; scope: string | null; origin: string; at: number}
): Promise<string | null> {
  let row: Row | null;
  // Only the time boundary used by the requested list can change its membership.
  // The unfiltered list has no date boundary; stream association expiry still applies to every scope.
  const archived = scope === 'archived' ? '(SELECT MAX(last_start) FROM events WHERE last_start<=?)' : 'NULL';
  const expired = scope === 'upcoming' ? '(SELECT MAX(last_start) FROM events WHERE last_start<=?)' : 'NULL';
  const bounds = scope === 'archived' ? [at] : scope === 'upcoming' ? [at - 86400000] : [];
  try {
    row = await env.DB.prepare(
      `SELECT generation, revision,
      ${archived} AS archived,
      ${expired} AS expired,
      (SELECT MAX(CAST(json_extract(departures,'$[0].startsAt') AS INTEGER)) FROM events
        WHERE sim='stream' AND CAST(json_extract(departures,'$[0].startsAt') AS INTEGER)<?) AS stream_expired
      FROM event_list_revision WHERE id=1`
    )
      .bind(...bounds, at - 86400000)
      .first();
  } catch (error) {
    // Deploying code before migration 0090 must only disable the optimization.
    if (String(error.message).includes('no such table: event_list_revision')) return null;
    throw error;
  }
  if (!row) return null;
  return `W/"${await hash(
    JSON.stringify([
      'events-v2',
      row,
      origin,
      community.id,
      actor.user?.id || '',
      actor.manager,
      [...actor.permissions!].sort(),
      game,
      scope,
      isDevelopment(env)
    ])
  )}"`;
}

export function matchesEventTag(header: string | null, tag: string | null) {
  // Never accept '*': the browser must already hold this particular, authorized representation.
  return Boolean(tag && header?.split(',').some(value => value.trim().replace(/^W\//, '') === tag.replace(/^W\//, '')));
}
