// « Annoncer un stream » of a race: when the streamer (who announced it) is in a crew of an endurance of that day on
// the same sim, the stream says so, with the crew's name and the team-mates (the site's calendar, the week's message
// and the morning announcement).
import {parisDay} from './discord-weekly-format.mjs';
import {STREAM_SIM, streamDetails} from '../shared/stream.mjs';

const parse = (value, fallback) => { try { return JSON.parse(value) ?? fallback; } catch { return fallback; } };
const minutes = time => { const [hours, mins] = String(time).split(':').map(Number); return hours * 60 + mins; };

// Resolve the same candidates for a set of streams in the current request only.
function streamTarget(row, now) {
  const details = streamDetails({details:parse(row.details, {})}), start = parse(row.departures, [])[0];
  if (row.sim !== STREAM_SIM || !details.raceSim || !row.created_by || !Number.isFinite(Number(start?.startsAt))) return null;
  if (Number(start.startsAt) < now - 86400000) return null;
  const target = Number(start.startsAt) + (details.raceTime && start.time ? (minutes(details.raceTime) - minutes(start.time)) * 60000 : 0);
  return {row,sim:details.raceSim,target};
}

function bestCrew(candidates, target) {
  const day = parisDay(target);
  return candidates.map(crew => ({crew,startsAt:Number(parse(crew.departures, []).find(item => item?.id === crew.departure_id)?.startsAt)}))
    .filter(item => Number.isFinite(item.startsAt) && parisDay(item.startsAt) === day)
    .sort((a,b) => Math.abs(a.startsAt-target)-Math.abs(b.startsAt-target))[0]?.crew;
}

// The crew of one stream, or null; same implementation as the bulk calendar lookup.
export async function streamCrew(env, communityId, row) {
  return (await streamCrews(env,communityId,[row])).get(row.id) || null;
}

// At most one candidate query per simulator and one teammate query, not two per stream.
// JSON arrays use one bound parameter regardless of the number of users or crews.
export async function streamCrews(env, communityId, rows) {
  const now=Date.now(), targets=rows.map(row=>streamTarget(row,now)).filter(Boolean);
  const matches=new Map(), result=new Map();
  for (const sim of ['lmu','iracing']) {
    const group=targets.filter(item=>item.sim===sim);
    if (!group.length) continue;
    const users=[...new Set(group.map(item=>item.row.created_by))];
    const candidates=(await env.DB.prepare(`SELECT r.user_id,e.id AS event_id,e.name AS event_name,e.departures,c.id AS crew_id,c.name AS crew_name,c.departure_id FROM registrations r
      JOIN crew_members cm ON cm.registration_id=r.id JOIN crews c ON c.id=cm.crew_id JOIN events e ON e.id=c.event_id
      WHERE r.user_id IN (SELECT value FROM json_each(?)) AND r.community_id=? AND COALESCE(e.format,'endurance')<>'solo' AND COALESCE(r.status,'')<>'unavailable'
        AND ${sim === 'iracing' ? "e.circuit LIKE 'iracing-%'" : "e.circuit NOT LIKE 'iracing-%'"}
      ORDER BY r.created_at,r.id,c.id`).bind(JSON.stringify(users),communityId).all()).results || [];
    const byUser=new Map();
    for(const crew of candidates) {
      if(!byUser.has(crew.user_id))byUser.set(crew.user_id,[]);
      byUser.get(crew.user_id).push(crew);
    }
    for(const {row,target} of group) {
      const best=bestCrew(byUser.get(row.created_by)||[],target);
      if(best)matches.set(row.id,{best,userId:row.created_by});
    }
  }
  if(!matches.size)return result;
  const crewIds=[...new Set([...matches.values()].map(({best})=>best.crew_id))];
  const mates=(await env.DB.prepare(`SELECT cm.crew_id,COALESCE(r.user_id,'') AS user_id,COALESCE(p.name,r.name) AS name FROM crew_members cm JOIN registrations r ON r.id=cm.registration_id
    LEFT JOIN participants p ON p.id=r.participant_id WHERE cm.crew_id IN (SELECT value FROM json_each(?)) ORDER BY r.created_at,r.id`).bind(JSON.stringify(crewIds)).all()).results || [];
  const byCrew=new Map();
  for(const mate of mates){
    if(!byCrew.has(mate.crew_id))byCrew.set(mate.crew_id,[]);
    byCrew.get(mate.crew_id).push(mate);
  }
  for(const row of rows){
    const match=matches.get(row.id);
    if(!match)continue;
    const {best,userId}=match;
    result.set(row.id,{eventId:best.event_id,departureId:best.departure_id,eventName:best.event_name,crew:best.crew_name,
      pilots:(byCrew.get(best.crew_id)||[]).filter(mate=>mate.user_id!==userId).map(mate=>String(mate.name)).filter(Boolean)});
  }
  return result;
}
