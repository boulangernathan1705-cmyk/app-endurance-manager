// Calendar display only: the API already resolves a stream's endurance crew.
// Keep original events/registrations immutable and never link by a coincidental time alone.
import {isStream,streamDetails,streamRaceSim,streamDuringEndurance,joinableStream} from '../shared/stream.mjs';
import {simForEvent} from '../shared/catalog.mjs';
import {parisDay} from './week-days.mjs';

export const departureCalendarStreams=departure=>{
  const registered=(departure?.availability||[]).filter(reg=>reg.status!=='unavailable'&&reg.streamTime);
  const items=[];
  const sameTime=(a,b)=>a.streamTime===b.streamTime&&(a.streamEnd||'')===(b.streamEnd||'');
  // Merge an announcement with a unique matching registration, but never
  // collapse two identified broadcasters solely because their hours agree.
  for(const entry of [...registered,...(departure?.calendarStreams||[])]){
    const matches=items.map((other,index)=>({other,index})).filter(({other})=>sameTime(other,entry)&&
      !(other.name&&entry.name&&other.name!==entry.name)&&
      !(other.streamUrl&&entry.streamUrl&&other.streamUrl!==entry.streamUrl)&&
      !(other.participantId&&entry.participantId&&other.participantId!==entry.participantId)&&
      !(other.calendarStreamId&&entry.calendarStreamId&&other.calendarStreamId!==entry.calendarStreamId));
    if(matches.length===1){
      const {other,index}=matches[0];
      items[index]={...other,...entry,streamUrl:entry.streamUrl||other.streamUrl||'',name:entry.name||other.name};
    }else items.push({...entry});
  }
  return items;
};
const sameScope=(stream,race)=>race.official||!stream.site?.id||!race.site?.id||stream.site.id===race.site.id;
const validStart=d=>d?.startsAt!=null&&Number.isFinite(Number(d.startsAt))&&!d.tbd&&!d.hideClock;
export function calendarEventsWithStreams(events){
  const races=events.filter(event=>event.format!=='solo'&&!isStream(event));
  const links=new Map(),hidden=new Set();
  // A streamed Daily or championship round is a case pilots enter: never folded into another race.
  for(const stream of events.filter(event=>isStream(event)&&!joinableStream(event))){
    const info=streamDetails(stream),start=stream.departures?.[0],crew=stream.streamCrew;
    if(!validStart(start))continue;
    if(crew?.eventId){
      const candidates=races.filter(race=>race.id===crew.eventId&&sameScope(stream,race)&&(!info.raceSim||info.raceSim===(race.otherGame||simForEvent(race))));
      if(candidates.length!==1)continue;
      const race=candidates[0];
      const departures=(race.departures||[]).filter(d=>validStart(d)&&(crew.departureId?d.id===crew.departureId:parisDay(d.startsAt)===parisDay(start.startsAt)));
      if(departures.length!==1)continue;
      const departure=departures[0];
      // The server identifies the departure; do not attach stale or remote-day metadata.
      if(Math.abs(Number(departure.startsAt)-Number(start.startsAt))>86400000)continue;
      const key=JSON.stringify([race.id,departure.id]);
      if(!links.has(key))links.set(key,[]);
      links.get(key).push({...info,name:info.streamerName||stream.name,calendarAnnounced:true,calendarStreamId:stream.id,calendarCrew:crew,...(stream.site?{community:stream.site}:{})});
      hidden.add(stream.id);
      continue;
    }
    // Historical duplicate announcements: only a known streamed registration on
    // the same simulator, in the same scope, with a unique overlapping departure.
    const sim=info.raceSim||streamRaceSim(info.activity);
    if(!sim)continue;
    const matches=races.filter(r=>sameScope(stream,r)&&(r.otherGame||simForEvent(r))===sim)
      .flatMap(r=>(r.departures||[]).filter(d=>validStart(d)&&departureCalendarStreams(d).length&&streamDuringEndurance(start.startsAt,[d])));
    if(matches.length===1)hidden.add(stream.id);
  }
  return events.filter(event=>!hidden.has(event.id)).map(event=>{
    let changed=false;
    const departures=(event.departures||[]).map(d=>{
      const additions=links.get(JSON.stringify([event.id,d.id]));
      if(!additions)return d;
      changed=true;
      return {...d,calendarStreams:[...(d.calendarStreams||[]),...additions]};
    });
    return changed?{...event,departures}:event;
  });
}
