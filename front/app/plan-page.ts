// The « Planning » tab of those who create the races (Nathan 2026-12-21): the exact month, cut in real weeks, with the
// calendar's cards. Official races are there by themselves; « ＋ » on a day adds an event of the community, « Pas publié »
// until the planning is published, at once or at a chosen time. Everyone who creates the races sees the same planning:
// each card says where it stands and, with several streamers, whose it is.
import type {Departure, RaceEvent, Registration, Row} from '../types.ts';
import {monthWeeks,parisDay} from '../week-days.ts';
import {app,state,button,contextHelpMarker as helpContext,esc,foreignSite,loadArchive,notifyRender,otherGameEndurances} from './core.ts';
import {commitStaticHtml} from './static-render.ts';
import {block,fitCalendarCards,otherEndurances,weekStarts} from './week-view.mjs';
import {drafts,loadPlanning} from './plan-data.ts';
import {timeAt} from '../dates.ts';
import {calendarEventsWithStreams} from '../calendar-streams.ts';
import {parisMonth} from '../../shared/season.ts';
import {streamJoin} from '../../shared/stream.ts';

const DAY=86400000;
const numberOf=(date: string)=>Date.parse(`${date}T00:00:00Z`)/DAY;
export const mondayOf=(date: string)=>numberOf(date)-(new Date(`${date}T00:00:00Z`).getUTCDay()+6)%7;
export const dateOf=(day: number)=>new Date(day*DAY).toISOString().slice(0,10);
const format=(date: string,options: Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat('fr-FR',{...options,timeZone:'UTC'}).format(new Date(`${date}T12:00:00Z`));
const capital=(text: string)=>text.replace(/^./,letter=>letter.toUpperCase());
export const dayMonth=(date: string)=>format(date,{day:'numeric',month:'long'}).replace(/^1 /,'1er ');
export const longDay=(date: string)=>capital(format(date,{weekday:'long',day:'numeric',month:'long'}).replace(/ 1 /,' 1er '));
export const plural=(count: number,word: string)=>`${count} ${word}${count>1?'s':''}`;
export const parisDate=(at: number)=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(at);
const moment=(at: number)=>`${format(parisDate(at),{weekday:'long',day:'numeric'})} · ${timeAt(at)}`;
export const firstStart=(event: RaceEvent)=>Math.min(...event.departures.map((departure: Departure)=>departure.startsAt));
const lastStart=(event: RaceEvent)=>Math.max(...event.departures.map((departure: Departure)=>departure.startsAt));
export const upcoming=()=>drafts().filter((event: RaceEvent)=>lastStart(event)>Date.now());

export const month=()=>state.planning?.month||parisMonth();
export const shiftMonth=(value: string,by: number)=>{const [year,number]=value.split('-').map(Number);return new Date(Date.UTC(year,number-1+by,1)).toISOString().slice(0,7);};

// Where an event stands, and the filter it answers to. An official race is there by itself.
const STATUS={todo:'À compléter',ready:'Prêts',planned:'Programmés',online:'En ligne',official:'Officiels'};
export const statusOf=(event: RaceEvent)=>event.draft?event.draft.missing?'todo':event.draft.publishAt?'planned':'ready':event.official?'official':'online';
const changeOf=(event: RaceEvent)=>state.planning.changes?.get(event.id)||'';
const others=()=>new Set(drafts().map((event: RaceEvent)=>event.draft.streamer.id)).size>1||(state.planning.streamers||[]).length>1;
// Prepared by him, streamed by him, or a start he streams.
const isMine=(event: RaceEvent)=>event.draft?event.draft.mine||event.draft.createdByMe:Boolean(event.createdByMe&&!event.official)||(event.departures||[]).some((start: Row)=>(start.availability||[]).some((reg: Registration)=>reg.mine&&reg.streamTime));
function tagOf(event: RaceEvent){
  const status=statusOf(event),change=changeOf(event);
  if(status==='official')return null;
  const text=status==='todo'?event.draft.missing:change||(status==='planned'?capital(moment(event.draft.publishAt)):status==='ready'?'Prêt':'En ligne');
  return {text,css:status==='todo'||change?'is-missing':`is-${status}`,who:event.draft&&others()?event.draft.streamer.name:''};
}
// The calendar's card and its state under it. Not published: dashed, and the whole of it opens the event to change it.
function planCard(item: Row,now: number){
  const {event}=item,tag=tagOf(event);
  if(!tag||(!event.draft&&(item.endsAt||item.startsAt)<now))return block(item,now);
  const foot=`<span class="plan-tag ${tag.css}">${tag.who?`<small>${esc(tag.who)}</small>`:''}<b>${esc(tag.text)}</b></span>`;
  return event.draft?`<div class="plan-draft"><div inert>${block(item,now)}</div>${foot}<button type="button" class="plan-draft-open" data-plan-edit="${esc(event.id)}" aria-label="Modifier ${esc([event.name,tag.who,tag.text].filter(Boolean).join(', '))}"></button></div>`:`<div class="plan-online">${block(item,now)}${foot}</div>`;
}
function weekMarkup(week: Row,events: RaceEvent[],now: number,said: {date?: string; message?: string}={}){
  const today=parisDay(now),known=new Map(weekStarts(events,mondayOf(week[0])).map(day=>[day.day,day.items]));
  const items=(date: string)=>known.get(numberOf(date))||[],busy=week.some((date: string)=>items(date).length);
  // The days of the other months are left out: the first and last weeks keep their place in the grid.
  const lead=numberOf(week[0])-mondayOf(week[0]),tail=7-week.length-lead,gap='<span class="plan-void" aria-hidden="true"></span>';
  const size=(count: number)=>`minmax(${count?0:128}px,${count&&busy?1:.3}fr)`;
  const widths=[...Array(lead).fill(size(0)),...week.map((date: string)=>size(items(date).length)),...Array(tail).fill(size(0))].join(' ');
  const days=week.map((date: string)=>{
    const day=numberOf(date),list=items(date);
    return `<section class="week-day${day===today?' is-today':''}${day<today?' is-past':''}${list.length?'':' is-empty'}" data-date="${date}" aria-labelledby="plan-day-${date}">
      <h3 class="week-day-head" id="plan-day-${date}"><span class="week-day-top"><span class="week-day-name">${esc(format(date,{weekday:'long'}))}</span>${day>=today?`<button type="button" class="plan-day-add" data-plan-new="${date}" aria-label="Ajouter un event ${esc(longDay(date).toLowerCase())}">＋</button>`:''}</span><span class="week-day-sub"><small>${esc(dayMonth(date))}</small></span></h3>
      ${said.date===date?done(said.message):''}<div class="week-day-list">${list.map(item=>planCard(item,now)).join('')}</div></section>`;
  }).join('');
  return `<section class="plan-week${numberOf(week.at(-1))<today?' is-past':''}"><h2 class="plan-week-title">${week.length>1?`Du ${esc(dayMonth(week[0]).split(' ')[0])} au ${esc(dayMonth(week.at(-1)))}`:esc(dayMonth(week[0]))}</h2><div class="week-grid" style="--week-columns:${widths}">${gap.repeat(lead)}${days}${gap.repeat(tail)}</div></section>`;
}
const done=(message?: string)=>message?`<p class="creation-success" role="status">${esc(message)}</p>`:'';
// One line above the month: what to look at (each state with its count, those of the month), whose, and one's channel.
function toolbar(events: RaceEvent[]){
  const {filter='',mineOnly=false}=state.planning,shown=mineOnly?events.filter(isMine):events,count=(key: string)=>shown.filter((event: RaceEvent)=>statusOf(event)===key).length;
  const chip=(key: string,label: string,number: number)=>`<button type="button" class="plan-chip${key?` is-${key}`:''}" data-plan-filter="${key}" aria-pressed="${filter===key}">${label} <b>${number}</b></button>`;
  const whose=(value: unknown,label: string)=>`<button type="button" class="plan-chip" data-plan-whose="${value}" aria-pressed="${mineOnly===(value==='mine')}">${label}</button>`;
  return `<div class="plan-tools"><div class="plan-chips" role="group" aria-label="Filtrer par état">${chip('','Tout',shown.length)}${Object.entries(STATUS).map(([key,label])=>[key,label,count(key)] as const).filter(([key,,number])=>number||filter===key).map(item=>chip(...item)).join('')}</div>
    <div class="plan-chips" role="group" aria-label="Filtrer par créateur">${whose('all','Toute la communauté')}${whose('mine','Mes événements')}<button type="button" class="link-button" data-plan-channel>Ma chaîne</button></div></div>`;
}
// One bar says where the planning stands.
function bar(){
  const list=upcoming(),open=list.filter((event: RaceEvent)=>statusOf(event)!=='planned'),timed=list.filter((event: RaceEvent)=>statusOf(event)==='planned');
  if(!list.length)return '';
  const times=[...new Set<number>(timed.map((event: RaceEvent)=>event.draft.publishAt))].sort((a,b)=>a-b);
  const planned=timed.length?`${plural(timed.length,'event')} en ligne ${times.length>1?'à partir de ':''}${moment(times[0]).replace(' · ',' à ')}`:'';
  if(!open.length)return `<div class="plan-bar"><span><b>${esc(planned)}</b></span><button type="button" class="secondary-button" data-plan-publish>Changer</button></div>`;
  return `<div class="plan-bar"><span><b>${plural(open.length,'event')} pas publié${open.length>1?'s':''}</b><small>${esc(planned||'Visible seulement des admins')}</small></span><button type="button" class="primary-button" data-plan-publish>Publier</button></div>`;
}
// The official programme may have changed since a race was announced: read once the page is there, then said on its card.
async function checkOfficial(events: RaceEvent[],rerender: () => void){
  const joined=events.filter((event: RaceEvent)=>streamJoin(event)&&lastStart(event)>Date.now()),key=joined.map((event: RaceEvent)=>`${event.id}:${event.version||event.draft?.version}`).join();
  if(!joined.length||state.planning.checked===key)return;
  state.planning.checked=key;
  const {officialProgramme,officialChange}=await import('./plan-official.ts'),data=await officialProgramme();
  const changes=new Map(joined.map((event: RaceEvent)=>[event.id,officialChange(event,data)] as const).filter(([,text])=>text));
  const before=state.planning.changes?.size||0;state.planning.changes=changes;
  if(changes.size||before)rerender();
}

// `date`: the message is said on that day, else above the month.
export function renderPlanning(message='',date=''){
  if(state.planEntry){state.registrationOpen.delete(state.planEntry.departureId);state.planEntry=null;}
  state.planning??={};state.page='planning';state.currentEventId=null;state.editingEvent=null;
  const now=Date.now(),value=month(),current=parisMonth(),rerender=()=>{if(state.page==='planning')renderPlanning(message,date);};
  // The finished races of the month stay in place.
  const past=value<=current;
  if(past&&!state.archiveLoaded&&!state.archiveLoading){state.archiveLoading=true;loadArchive().then(()=>{state.archiveLoading=false;rerender();}).catch(()=>{state.archiveLoading=false;});}
  const races=[...state.events,...otherEndurances(rerender),...(past?otherGameEndurances('planning-archive',rerender,'archived'):[])].filter(event=>!foreignSite(event));
  // Prepared events keep their own card; a start « à définir » stays on its day, without a time.
  const prepared=drafts().map((event: RaceEvent)=>({...event,schedulePending:false,departures:event.departures.map((departure: Departure)=>departure.tbd||event.schedulePending?{...departure,tbd:false,startsAt:null,hideClock:true}:departure)}));
  const everything=[...calendarEventsWithStreams([...new Map(races.map(event=>[event.id,event])).values()]),...prepared];
  const {filter='',mineOnly=false}=state.planning,events=everything.filter(event=>(!mineOnly||isMine(event))&&(!filter||statusOf(event)===filter));
  const inMonth=everything.filter(event=>(event.departures||[]).some((start: Row)=>(start.date||(start.startsAt&&parisDate(start.startsAt))||'').startsWith(value)));
  const step=(by: number,symbol: string,label: string)=>button('plan-month',symbol,`data-by="${by}" aria-label="${label}"${by<0&&value<=current?' disabled':''}`,'secondary-button week-step');
  commitStaticHtml(app,`<div class="page-head home-head plan-head"><h1 class="page-title">PLANNING</h1><div class="week-nav" role="group" aria-label="Changer de mois">${step(-1,'‹','Mois précédent')}<span class="week-label">${esc(capital(format(`${value}-01`,{month:'long',year:'numeric'})))}</span>${step(1,'›','Mois suivant')}</div>${helpContext('planning')}</div>
    ${date?'':done(message)}
    ${toolbar(inMonth)}
    ${value===current&&parisDay(now)!==numberOf(`${value}-01`)?`<button type="button" class="link-button plan-past" data-plan-past aria-expanded="${Boolean(state.planning.showPast)}">${state.planning.showPast?'Masquer':'Voir'} les jours passés</button>`:''}
    <div class="home-week plan-page${filter||mineOnly?' is-filtered':''}${state.planning.showPast?' has-past':''}">${monthWeeks(value).map(week=>weekMarkup(week,events,now,{date,message})).join('')}</div>${bar()}`,JSON.stringify([state.access,state.user?.id,state.community?.id]));
  notifyRender();fitCalendarCards();
  checkOfficial(everything,rerender).catch(()=>{});
}
// Back on a day of the planning: where he was, with what was just done.
export function showPlanningDay(date: string,message=''){
  state.planning??={};state.planning.month=date.slice(0,7);
  renderPlanning(message,date);
  app.querySelector(`[data-plan-new="${date}"]`)?.focus({preventScroll:true});
  app.querySelector(`.week-day[data-date="${date}"]`)?.scrollIntoView({block:'center'});
}
// Reads the prepared events again, then shows the month of `date` on that day.
export async function openPlanning({date='',message=''}={}){
  // Its buttons answer from plan-sheets.mjs: there before the page, whichever way it is opened (its tab, its address).
  await Promise.all([loadPlanning(),import('./plan-sheets.ts')]);
  if(date)state.planning.month=date.slice(0,7);
  if(state.planning.month<parisMonth())state.planning.month=parisMonth();
  renderPlanning(message);
  if(message)return window.scrollTo?.({top:0,behavior:'instant'});
  // The day just filled, else the current week: the past ones stay above.
  if(date)app.querySelector(`.week-day[data-date="${date}"]`)?.scrollIntoView({block:'center'});
  else if(!app.querySelector('.plan-week .is-today')?.closest('.plan-week').matches(':first-child'))app.querySelector('.plan-week:has(.is-today)')?.scrollIntoView({block:'start'});
}

export {loadPlanning as reloadPlanning};
