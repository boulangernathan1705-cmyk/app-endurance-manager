// The week of the « Accueil » page (front/app/week-view.mjs), Monday to Sunday in Paris time, without any page code
// (tested on its own).
import {eventMinutes,raceFinishAt} from '../shared/duration.mjs';
import {isStream,streamMinutes} from '../shared/stream.mjs';

const DAY=86400000;
const paris=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'});
// The Paris date of a moment, as a day number (days since 1970-01-01).
export const parisDay=timestamp=>Date.parse(paris.format(timestamp)+'T00:00:00Z')/DAY;
// The Monday of the week of a moment (offset: weeks after it), as a day number.
export function weekStart(timestamp=Date.now(),offset=0){
  const day=parisDay(timestamp),weekday=new Date(day*DAY).getUTCDay();
  return day-(weekday===0?6:weekday-1)+offset*7;
}
const mineOn=departure=>(departure.availability||[]).some(reg=>reg.mine&&reg.status!=='unavailable');
const pilotsOn=departure=>new Set((departure.availability||[]).filter(reg=>reg.status!=='unavailable').map(reg=>reg.participantId||reg.id)).size;
// Shared calendar grouping (week, list and month). One race per Paris day, including
// all its starts. A dated departure with no clock is kept, without inventing a visible time.
export function calendarDepartureDay(departure){
  if(departure?.tbd)return null;
  if(departure.startsAt!=null&&Number.isFinite(Number(departure.startsAt)))return parisDay(Number(departure.startsAt));
  const date=String(departure.date||'');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return null;
  const day=Date.parse(date+'T00:00:00Z')/DAY;
  return Number.isFinite(day)&&new Date(day*DAY).toISOString().slice(0,10)===date?day:null;
}
export function calendarDayItems(events,{includeArchived=false,from=-Infinity,to=Infinity}={}){
  const days=new Map();
  for(const event of events){
    if((event.archived&&!includeArchived)||event.schedulePending)continue;
    for(const original of event.departures||[]){
      const day=calendarDepartureDay(original);
      if(day===null||day<from||day>to)continue;
      const known=original.startsAt!=null&&Number.isFinite(Number(original.startsAt));
      const departure=known?original:{...original,hideClock:true};
      const startsAt=known?Number(departure.startsAt):day*DAY+12*3600000;
      const minutes=isStream(event)&&streamMinutes(event)||eventMinutes(event);
      const endsAt=!departure.hideClock&&minutes>0?(event.format==='solo'?startsAt+minutes*60000:raceFinishAt(startsAt,minutes)):null;
      if(!days.has(day))days.set(day,new Map());
      const groups=days.get(day),key=event.id??event;
      if(!groups.has(key))groups.set(key,{event,starts:[]});
      const item=groups.get(key);
      if(departure.id&&item.starts.some(start=>start.departure.id===departure.id))continue;
      item.starts.push({departure,startsAt,endsAt,mine:mineOn(departure),pilots:pilotsOn(departure)});
    }
  }
  for(const [day,groups] of days){
    const items=[...groups.values()].map(item=>{
      item.starts.sort((a,b)=>Number(Boolean(a.departure.hideClock))-Number(Boolean(b.departure.hideClock))||a.startsAt-b.startsAt);
      const first=item.starts[0],own=item.starts.find(start=>start.mine);
      const pilots=new Set(item.starts.flatMap(start=>(start.departure.availability||[]).filter(reg=>reg.status!=='unavailable').map(reg=>reg.participantId||reg.id)));
      const ends=item.starts.map(start=>start.endsAt).filter(Number.isFinite);
      return {...item,departure:(own||first).departure,startsAt:first.startsAt,endsAt:ends.length?Math.max(...ends):null,mine:Boolean(own),pilots:pilots.size};
    });
    items.sort((a,b)=>a.startsAt-b.startsAt||String(a.event.name).localeCompare(String(b.event.name),'fr'));
    days.set(day,items);
  }
  return days;
}
export function weekDays(events,monday,{includeArchived=false}={}){
  const grouped=calendarDayItems(events,{includeArchived,from:monday,to:monday+6});
  return Array.from({length:7},(_,index)=>({day:monday+index,items:grouped.get(monday+index)||[]}));
}
// From the 1st to the last day, one row per week (Monday to Sunday).
export function monthWeeks(value){
  const [year,number]=value.split('-').map(Number),days=new Date(Date.UTC(year,number,0)).getUTCDate(),weeks=[];
  for(let day=1;day<=days;day++){
    const date=`${value}-${String(day).padStart(2,'0')}`;
    if(!weeks.length||new Date(`${date}T00:00:00Z`).getUTCDay()===1)weeks.push([]);
    weeks.at(-1).push(date);
  }
  return weeks;
}
