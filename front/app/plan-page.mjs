// The « Planning » tab of those who create the races (Nathan 2026-12-21): the exact month, cut in real weeks, with the
// calendar's cards. Official races are there by themselves; « ＋ » on a day adds an event of the community, « Pas publié »
// until the planning is published, at once or at a chosen time.
import {monthWeeks,parisDay} from '../week-days.mjs';
import {app,state,button,contextHelpMarker as helpContext,esc,foreignSite,loadArchive,notifyRender,otherGameEndurances} from './core.mjs';
import {commitStaticHtml} from './static-render.mjs';
import {block,fitCalendarCards,otherEndurances,weekStarts} from './week-view.mjs';
import {drafts,loadPlanning} from './plan-data.mjs';
import {timeAt} from '../dates.mjs';
import {calendarEventsWithStreams} from '../calendar-streams.mjs';
import {parisMonth} from '../../shared/season.mjs';

const DAY=86400000;
const numberOf=date=>Date.parse(`${date}T00:00:00Z`)/DAY;
export const mondayOf=date=>numberOf(date)-(new Date(`${date}T00:00:00Z`).getUTCDay()+6)%7;
export const dateOf=day=>new Date(day*DAY).toISOString().slice(0,10);
const format=(date,options)=>new Intl.DateTimeFormat('fr-FR',{...options,timeZone:'UTC'}).format(new Date(`${date}T12:00:00Z`));
const capital=text=>text.replace(/^./,letter=>letter.toUpperCase());
export const dayMonth=date=>format(date,{day:'numeric',month:'long'}).replace(/^1 /,'1er ');
export const longDay=date=>capital(format(date,{weekday:'long',day:'numeric',month:'long'}).replace(/ 1 /,' 1er '));
export const plural=(count,word)=>`${count} ${word}${count>1?'s':''}`;
export const parisDate=at=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(at);
const moment=at=>`${format(parisDate(at),{weekday:'long',day:'numeric'})} · ${timeAt(at)}`;
export const firstStart=event=>Math.min(...event.departures.map(departure=>departure.startsAt));
const lastStart=event=>Math.max(...event.departures.map(departure=>departure.startsAt));
export const upcoming=()=>drafts().filter(event=>lastStart(event)>Date.now());

export const month=()=>state.planning?.month||parisMonth();
export const shiftMonth=(value,by)=>{const [year,number]=value.split('-').map(Number);return new Date(Date.UTC(year,number-1+by,1)).toISOString().slice(0,7);};

const tagOf=event=>event.draft.missing?{text:event.draft.missing,css:' is-missing'}:{text:event.draft.publishAt?capital(moment(event.draft.publishAt)):'Pas publié',css:''};
// The calendar's card, dashed; the whole of it opens the event to change it.
function draftCard(item,now){
  const {event}=item,tag=tagOf(event);
  return `<div class="plan-draft"><div inert>${block(item,now)}</div><span class="plan-draft-tag${tag.css}">${esc(tag.text)}</span><button type="button" class="plan-draft-open" data-plan-edit="${esc(event.id)}" aria-label="Modifier ${esc(event.name)}, ${esc(tag.text)}"></button></div>`;
}
function weekMarkup(week,events,now){
  const today=parisDay(now),known=new Map(weekStarts(events,mondayOf(week[0])).map(day=>[day.day,day.items]));
  const items=date=>known.get(numberOf(date))||[],busy=week.some(date=>items(date).length);
  // The days of the other months are left out: the first and last weeks keep their place in the grid.
  const lead=numberOf(week[0])-mondayOf(week[0]),tail=7-week.length-lead,gap='<span class="plan-void" aria-hidden="true"></span>';
  const size=count=>`minmax(${count?0:128}px,${count&&busy?1:.3}fr)`;
  const widths=[...Array(lead).fill(size(0)),...week.map(date=>size(items(date).length)),...Array(tail).fill(size(0))].join(' ');
  const days=week.map(date=>{
    const day=numberOf(date),list=items(date);
    return `<section class="week-day${day===today?' is-today':''}${day<today?' is-past':''}${list.length?'':' is-empty'}" data-date="${date}" aria-labelledby="plan-day-${date}">
      <h3 class="week-day-head" id="plan-day-${date}"><span class="week-day-top"><span class="week-day-name">${esc(format(date,{weekday:'long'}))}</span>${day>=today?`<button type="button" class="plan-day-add" data-plan-new="${date}" aria-label="Ajouter un event ${esc(longDay(date).toLowerCase())}">＋</button>`:''}</span><span class="week-day-sub"><small>${esc(dayMonth(date))}</small></span></h3>
      <div class="week-day-list">${list.map(item=>item.event.draft?draftCard(item,now):block(item,now)).join('')}</div></section>`;
  }).join('');
  return `<section class="plan-week"><h2 class="plan-week-title">${week.length>1?`Du ${esc(dayMonth(week[0]).split(' ')[0])} au ${esc(dayMonth(week.at(-1)))}`:esc(dayMonth(week[0]))}</h2><div class="week-grid" style="--week-columns:${widths}">${gap.repeat(lead)}${days}${gap.repeat(tail)}</div></section>`;
}
// One bar says where the planning stands.
function bar(){
  const list=upcoming(),timed=list.filter(event=>event.draft.publishAt&&!event.draft.missing),open=list.filter(event=>!timed.includes(event));
  if(!list.length)return '';
  const times=[...new Set(timed.map(event=>event.draft.publishAt))].sort((a,b)=>a-b);
  const planned=timed.length?`${plural(timed.length,'event')} en ligne ${times.length>1?'à partir de ':''}${moment(times[0]).replace(' · ',' à ')}`:'';
  if(!open.length)return `<div class="plan-bar"><span><b>${esc(planned)}</b></span><button type="button" class="secondary-button" data-plan-publish>Changer</button></div>`;
  return `<div class="plan-bar"><span><b>${plural(open.length,'event')} pas publié${open.length>1?'s':''}</b><small>${esc(planned||'Visible seulement des admins')}</small></span><button type="button" class="primary-button" data-plan-publish>Publier</button></div>`;
}

export function renderPlanning(message=''){
  state.page='planning';state.currentEventId=null;state.editingEvent=null;
  const now=Date.now(),value=month(),current=parisMonth(),rerender=()=>{if(state.page==='planning')renderPlanning();};
  // The finished races of the month stay in place.
  const past=value<=current;
  if(past&&!state.archiveLoaded&&!state.archiveLoading){state.archiveLoading=true;loadArchive().then(()=>{state.archiveLoading=false;rerender();}).catch(()=>{state.archiveLoading=false;});}
  const races=[...state.events,...otherEndurances(rerender),...(past?otherGameEndurances('planning-archive',rerender,'archived'):[])].filter(event=>!foreignSite(event));
  // Prepared events keep their own card; a start « à définir » stays on its day, without a time.
  const prepared=drafts().map(event=>({...event,schedulePending:false,departures:event.departures.map(departure=>departure.tbd||event.schedulePending?{...departure,tbd:false,startsAt:null,hideClock:true}:departure)}));
  const events=[...calendarEventsWithStreams([...new Map(races.map(event=>[event.id,event])).values()]),...prepared];
  const step=(by,symbol,label)=>button('plan-month',symbol,`data-by="${by}" aria-label="${label}"${by<0&&value<=current?' disabled':''}`,'secondary-button week-step');
  commitStaticHtml(app,`<div class="page-head home-head plan-head"><h1 class="page-title">PLANNING</h1><div class="week-nav" role="group" aria-label="Changer de mois">${step(-1,'‹','Mois précédent')}<span class="week-label">${esc(capital(format(`${value}-01`,{month:'long',year:'numeric'})))}</span>${step(1,'›','Mois suivant')}</div>${helpContext('planning')}</div>
    ${message?`<p class="creation-success" role="status">${esc(message)}</p>`:''}
    <div class="home-week plan-page">${monthWeeks(value).map(week=>weekMarkup(week,events,now)).join('')}</div>${bar()}`,JSON.stringify([state.access,state.user?.id,state.community?.id]));
  notifyRender();fitCalendarCards();
}
// Reads the prepared events again, then shows the month of `date` on that day.
export async function openPlanning({date='',message=''}={}){
  await loadPlanning();
  if(date)state.planning.month=date.slice(0,7);
  if(state.planning.month<parisMonth())state.planning.month=parisMonth();
  renderPlanning(message);
  // The day just filled, else the current week: the past ones stay above.
  if(date)app.querySelector(`.week-day[data-date="${date}"]`)?.scrollIntoView({block:'center'});
  else if(!message&&!app.querySelector('.plan-week .is-today')?.closest('.plan-week').matches(':first-child'))app.querySelector('.plan-week:has(.is-today)')?.scrollIntoView({block:'start'});
}

export {loadPlanning as reloadPlanning};
