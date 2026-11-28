import {isGrindfest} from '../shared/grindfest.mjs';
import {STREAM_SIM} from '../shared/stream.mjs';

export async function readStreamPreference(env,communityId,userId){
  const row=await env.DB.prepare('SELECT stream_url,streamer_name FROM event_stream_preferences WHERE community_id=? AND user_id=?').bind(communityId,userId).first();
  return row?{streamUrl:row.stream_url,streamerName:row.streamer_name}:null;
}
// Only validated, explicitly remembered streamed events write a preference; same transaction as the event.
export function streamPreferenceStatement(env,communityId,userId,input,data){
  if(input.rememberStream!==true||!userId||data.format!=='solo'||data.sim===STREAM_SIM||isGrindfest(data)||!data.details?.streamTime||(!Object.hasOwn(data.details,'streamUrl')&&!Object.hasOwn(data.details,'streamerName')))return null;
  return env.DB.prepare('INSERT INTO event_stream_preferences(community_id,user_id,stream_url,streamer_name) VALUES(?,?,?,?) ON CONFLICT(community_id,user_id) DO UPDATE SET stream_url=excluded.stream_url,streamer_name=excluded.streamer_name').bind(communityId,userId,data.details.streamUrl||'',data.details.streamerName||'');
}
