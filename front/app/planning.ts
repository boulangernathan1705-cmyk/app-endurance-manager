// Race over several days (special events: Friday to Sunday, sometimes a whole week): the starts as a planning,
// one column per race day; on a phone, one day at a time with a tab per day. The days on screen always fit the
// window (three by default, five or seven by choice, fewer when the window is narrow); the arrows move them by
// one day. A start opens where it is and its day widens so its crews sit side by side.
import type {Crew, Departure, RaceEvent, Registration, Row} from '../types.ts';
import {timeLabel,timeAt,weekdayLabel,weekdayLong,dayMonthLong,dayMonthShort,dateRangeBlock} from '../dates.ts';
import {eventMinutes,raceFinishAt} from '../../shared/duration.ts';
import {raceDays,parisDayKey as dayKey} from '../../shared/start-times.ts';
import {state,esc,categories,logo,sortedCrews,crewColorClass,pilotCount,communityTag,communityPrefix,pickableSlots} from './core.ts';
import {isSolo,soloFill} from './solo.ts';
import {scrollBehavior} from '../motion.ts';

const LOCKED_ICON='<span class="planning-crew-lock is-locked" data-tip="Complet : l’équipage est verrouillé" aria-label="Complet"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M5 13a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2zM8 11V7a4 4 0 1 1 8 0v4"/></svg></span>';
const OPEN_ICON='<span class="planning-crew-lock is-open" data-tip="Places libres : tu peux le rejoindre" aria-label="Places libres"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M5 13a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2zM8 11V7a4 4 0 0 1 8 0"/></svg></span>';
// « Sans équipage » (Nathan 2026-11-03): a pilot with a cross, the words in its bubble.
const NO_CREW_ICON='<span class="planning-no-crew" data-tip="Sans équipage" aria-label="Sans équipage"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="8" r="3.6" fill="none" stroke="currentColor" stroke-width="2"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M4 20c.8-3.6 3.6-5.4 7-5.4 1.4 0 2.7.3 3.8.9M17 15l4 4m0-4-4 4"/></svg></span>';
export const CHEVRON='<svg class="planning-chevron" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="m6 9 6 6 6-6"/></svg>';

// The race days with their starts: every race and event uses the planning, over one day or several. A start
// still to define (« Horaires à confirmer ») sits on its day like the others, without its end time.
// Un jour de course et ses départs (index : leur place dans la course).
export interface PlanningDay {key: string; items: {departure: Departure; index: number}[]}
export function planningDays(event: RaceEvent): PlanningDay[]{
  const departures=event.departures||[];
  if(!departures.some((departure: Departure)=>departure.tbd))return raceDays(departures,{minDays:1});
  if(!departures.every((departure: Departure)=>Number.isFinite(Number(departure.startsAt))))return [];
  const days=new Map<string, {departure: Departure; index: number}[]>();
  departures.forEach((departure: Departure,index: number)=>{const key=dayKey(departure.startsAt);if(!days.has(key))days.set(key,[]);days.get(key)!.push({departure,index});});
  return [...days.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([key,items])=>({key,items}));
}

// Date block of a race: the span of its days when it runs over several days.
export function raceRangeBlock(event: RaceEvent){
  const days=planningDays(event);
  if(days.length<2)return '';
  return dateRangeBlock(days[0].items[0].departure.startsAt,days.at(-1)!.items[0].departure.startsAt);
}

function startCard(event: RaceEvent,departure: Departure,body: any,{minutes,now,open,quick='',tableRow=0}: Row){
  const start=Number(departure.startsAt),end=raceFinishAt(start,minutes),done=end<=now,live=!departure.tbd&&start<=now&&!done;
  const crews=sortedCrews(event,departure),assigned=new Set(crews.flatMap(crew=>crew.registrationIds||[]));
  const present=(departure.availability||[]).filter((reg: Registration)=>reg.status!=='unavailable');
  const pilots=pilotCount(departure.availability||[]),mine=present.some((reg: Registration)=>reg.mine);
  const compact=!open&&(done||!pilots);
  const endDay=dayKey(end)!==dayKey(start)?` le ${weekdayLabel(end)}`:'';
  // « Inscription par catégorie »: before the TM places him, the pilot is only « dispo » on his possible starts.
  const pending=mine&&state.categoryEntry&&(event.departures||[]).filter((item: Row)=>!item.tbd).length>1&&!present.some((reg: Registration)=>reg.mine&&assigned.has(reg.id));
  // Waiting start once the real times are known: its pilots and crews still have to pick one.
  const waiting=departure.tbd&&pickableSlots(event,departure).length>0;
  const tags=compact?'':`${mine?`<span class="planning-tag is-mine">${waiting?'Horaire à choisir':pending?'Dispo':'Ton départ'}</span>`:''}${live?'<span class="planning-tag is-live">En cours</span>':''}`;
  const head=`<span class="planning-start-head"><strong>${waiting?'Sans horaire':`<span class="planning-start-word">Départ </span>${esc(timeLabel(departure.time))}`}</strong>${compact?(done?'<span class="planning-start-state">Terminé</span>':''):(isSolo(event)||departure.tbd?'':`<span class="planning-start-end">fin ${esc(timeAt(end))}${esc(endDay)}</span>`)}${tags}</span>`;
  // Pilots without a crew, by category (« 2 GT3 » « 1 Hypercar »): where a pilot can find a crew. The crews
  // follow, by name.
  const free=event.categories.map((category: string)=>{const regs=present.filter((reg: Registration)=>!assigned.has(reg.id)&&reg.category===category);return [category,regs.length,regs.map(reg=>communityPrefix(reg)+reg.name)] as const;}).filter(([,count])=>count);
  // Who takes part, without opening the start (Nathan 2026-11-03): one line per crew (name in its colour, padlock,
  // then its pilots), then the pilots without a crew, by category.
  const row=(content: string,extra='',palette='')=>`<span class="planning-row${palette?` ${palette}`:''}"${extra}>${content}</span>`;
  const names=(list: unknown[])=>`<span class="planning-pilot-names">${list.map(esc).join(' · ')}</span>`;
  const byId=new Map(present.map((reg: Registration)=>[reg.id,communityPrefix(reg)+reg.name]));
  // A crew that still takes pilots shows a green open padlock, a full one a red closed padlock.
  const mineIds=new Set(present.filter((reg: Registration)=>reg.mine).map((reg: Registration)=>reg.id));
  // The pilot's own crew says so (« Ton équipage »), in the table of a race over several days.
  const own=(crew: Crew)=>tableRow&&(crew.registrationIds||[]).some((id: string)=>mineIds.has(id))?'<span class="planning-crew-mine">Ton équipage</span>':'';
  const crewLine=crews.map((crew,index)=>row(`<span class="planning-crew ${crewColorClass(crew.id,index)}">${communityTag(crew)}${logo(crew.category)}<span>${esc(crew.name)}</span>${crew.locked?LOCKED_ICON:OPEN_ICON}${own(crew)}</span>${names([...new Set((crew.registrationIds||[]).map((id: string)=>byId.get(id)).filter(Boolean))])}`,' data-crew-line',crewColorClass(crew.id,index))).join('');
  const freeLine=free.length?row(NO_CREW_ICON+free.map(([category,,list])=>`<span class="planning-free-group">${logo(category)}${names(list)}</span>`).join(''),' data-free-pilots'):'';
  // Solo event: no crews, the number of participants (and places) instead.
  // In the table of a race over several days (computer), they sit under the day's starts instead (dayFree).
  const details=compact?'':isSolo(event)?row(soloFill(event,departure)):`${crewLine}${freeLine}`;
  // Table of a race over several days: who is there in a few words, on the right of the names.
  const count=isSolo(event)?'':`<span class="planning-count">${pilots?`${crews.length?`${crews.length} équipage${crews.length>1?'s':''} · `:''}${pilots} pilote${pilots>1?'s':''}`:'Personne'}</span>`;
  return `<details class="planning-start${compact?' is-compact':''}${done?' is-done':''}${mine?' is-mine':''}${!pilots?' is-empty':''}${quick?' has-quick':''}" id="departure-${departure.id}"${tableRow?` style="--row:${tableRow}"`:''} ${open?'open':''}><summary>${head}${details}${count}${quick}${CHEVRON}</summary><div class="departure-fold planning-body">${body}</div></details>`;
}

// Table of a race over several days (Nathan 2026-11-10): the pilots without a crew sit under the day's starts,
// one line per start, so a start's row only holds its crews. A line opens its start on that list.
function dayFree(event: RaceEvent,day: Row){
  const lines=day.items.map(({departure}: Row)=>{
    const assigned=new Set((departure.crews||[]).flatMap((crew: Crew)=>crew.registrationIds||[]));
    const regs=(departure.availability||[]).filter((reg: Registration)=>reg.status!=='unavailable'&&!assigned.has(reg.id));
    const groups=event.categories.map((category: string)=>[category,regs.filter((reg: Registration)=>reg.category===category)]).filter(([,list])=>list.length);
    if(!groups.length)return '';
    return `<button type="button" class="planning-day-free-line" data-free-pilots data-departure="${departure.id}"><strong>${departure.tbd?'Sans horaire':esc(timeLabel(departure.time))}</strong><span>${groups.map(([category,list])=>`<span class="planning-free-group">${logo(category)}<span class="planning-pilot-names">${list.map((reg: Registration)=>esc(communityPrefix(reg)+reg.name)).join(' · ')}</span></span>`).join('')}</span></button>`;
  }).join('');
  return lines?`<div class="planning-day-free"><span class="planning-day-free-title">${NO_CREW_ICON}Sans équipage</span>${lines}</div>`:'';
}

// `body(departure, index)`: what an opened start shows (buttons, registration, crews and pilots), as in the list.
// `actions`: the race's own buttons (link, edit, delete), on the heading line of the planning.
// `cards(departure)`: when it returns something, the start is shown as those cards (an event in rounds: one
// card per round) instead of one start card.
export function renderPlanning(event: RaceEvent,days: PlanningDay[],body: (departure: Departure, index: number) => string,{actions='',quick=(_departure: Departure): string=>'',cards=(_departure: Departure): string=>'',absence=''}={}){
  const minutes=eventMinutes(event),now=Date.now();
  // A race over several days is a table on a computer: one row per start time, aligned from one day to the next.
  const custom=new Map(days.flatMap(day=>day.items.map(({departure}: Row)=>[departure.id,cards(departure)])));
  const table=days.length>1&&!isSolo(event)&&![...custom.values()].some(Boolean);
  const times=[...new Set(days.flatMap(day=>day.items.map(({departure}: Row)=>departure.tbd?'':String(departure.time||''))))].sort();
  const rowOf=(departure: Departure)=>table?times.indexOf(departure.tbd?'':String(departure.time||''))+2:0;
  const finished=(day: PlanningDay)=>day.items.every(({departure})=>raceFinishAt(departure.startsAt,minutes)<=now);
  const openId=state.selectedDepartureId||[...state.registrationOpen].find(id=>days.some(day=>day.items.some((item: Row)=>item.departure.id===id)));
  const active=days.find(day=>day.items.some((item: Row)=>item.departure.id===openId))||days.find(day=>day.key===state.planningDay)||days.find(day=>!finished(day))||days[0];
  // One day only: no day tabs on phones, the day heading below already gives the date.
  const tabs=days.map(day=>{const first=day.items[0].departure.startsAt,mine=day.items.some(({departure}: Row)=>(departure.availability||[]).some((reg: Registration)=>reg.mine&&reg.status!=='unavailable'));
    return `<button type="button" class="planning-tab${day===active?' is-active':''}" data-action="planning-day" data-day="${day.key}" aria-pressed="${day===active}"><small>${esc(weekdayLabel(first))}</small><strong>${esc(dayMonthShort(first))}</strong><small>${finished(day)?'terminé':`${day.items.length} départ${day.items.length>1?'s':''}`}</small>${mine?'<i class="planning-tab-mine" aria-label="ton départ"></i>':''}</button>`;}).join('');
  const columns=days.map(day=>{const first=day.items[0].departure.startsAt,pilots=pilotCount(day.items.flatMap(({departure}: Row)=>departure.availability||[])),today=dayKey(now)===day.key;
    return `<section class="planning-day${finished(day)?' is-past':''}${day===active?' is-active':''}" data-day="${day.key}" aria-label="${esc(weekdayLong(first))} ${esc(dayMonthLong(first))}"><div class="planning-day-head"><span class="planning-day-name"><strong>${esc(weekdayLong(first))}</strong><span>${esc(dayMonthLong(first))}</span></span>${today?'<span class="planning-today">Aujourd’hui</span>':`<small>${finished(day)?'Terminé':`${day.items.length} départ${day.items.length>1?'s':''} · ${pilots} pilote${pilots>1?'s':''}`}</small>`}</div>${day.items.map(({departure,index}: Row)=>custom.get(departure.id)||startCard(event,departure,body(departure,index),{minutes,now,open:departure.id===openId,quick:quick(departure),tableRow:rowOf(departure)})).join('')}${table?dayFree(event,day):''}</section>`;}).join('');
  const span=planningSpan(days.length);
  // More than three days: three on screen by default, or five or seven at once (remembered on this browser).
  const spans=days.length>3?[...new Set([...SPANS.filter(count=>count<days.length),days.length])]:[];
  const spanChoice=spans.length?`<span class="planning-span" role="group" aria-label="Jours affichés">${spans.map(count=>`<button type="button" data-action="planning-span" data-span="${count}" aria-pressed="${count===span}">${count} jours</button>`).join('')}</span>`:'';
  const offset=state.planningWindow?.event===event.id?state.planningWindow.offset:days.indexOf(active);
  return `<section class="departure-planning${table?' is-table':''}" style="--days:${days.length};--rows:${times.length}" data-span="${span}" data-offset="${offset}" data-event="${event.id}" aria-label="Départs de la course"><div class="planning-heading"${days.length<=3&&!actions?' hidden':''}>${spanChoice}${actions?`<span class="planning-race-actions">${actions}</span>`:''}<span class="planning-arrows"><button type="button" data-action="planning-scroll" data-step="-1" aria-label="Jour précédent">‹</button><button type="button" data-action="planning-scroll" data-step="1" aria-label="Jour suivant">›</button></span></div>${days.length>1?`<div class="planning-tabs" role="group" aria-label="Jour de course">${tabs}</div>`:''}${table&&absence?`<div class="planning-absence">${absence}</div>`:''}<div class="planning-scroll"><div class="planning-days">${columns}</div></div></section>`;
}

const SPANS=[3,5,7],GAP=16;
function planningSpan(count: number){
  if(count<=3)return count;
  let chosen=state.planningSpan;
  if(!chosen)try{chosen=Number(globalThis.localStorage?.getItem('em_planning_span'))||3;}catch{chosen=3;}
  return Math.min(chosen,count);
}

// The days on screen: as many as chosen, fewer when the window is too narrow for them (a day stays readable,
// an opened one keeps room for its buttons and crews), always including the opened start.
const DAY_MIN=210,OPEN_MIN=440;
function planningWindow(planning: any){
  const days=[...planning.querySelectorAll('.planning-day')],width=planning.querySelector('.planning-scroll').clientWidth;
  const open=days.findIndex(day=>day.querySelector('.planning-start[open]'));
  let span=Math.min(Number(planning.dataset.span)||days.length,days.length);
  while(span>1&&(open>=0?OPEN_MIN+(span-1)*DAY_MIN:span*DAY_MIN)+(span-1)*GAP>width)span--;
  let offset=Math.max(0,Math.min(Number(planning.dataset.offset)||0,days.length-span));
  if(open>=0&&(open<offset||open>=offset+span))offset=Math.min(open,days.length-span);
  return {days,span,offset,open};
}
// Shows the days of the window, their widths (the opened day wider, a finished one narrower) and the arrows.
export function syncPlanning(root=globalThis.document){
  for(const planning of root?.querySelectorAll?.('.departure-planning')||[]){
    const {days,span,offset}=planningWindow(planning);
    planning.dataset.offset=offset;
    state.planningWindow={event:planning.dataset.event,offset};
    const shown=days.filter((day,index)=>{const inside=index>=offset&&index<offset+span;day.classList.toggle('is-out',!inside);return inside;});
    // A finished day is narrower than the others; when every shown day is finished they share the full width
    // (a lone .75fr track would stop the page at three quarters).
    const narrowPast=shown.some(day=>!day.classList.contains('is-past')||day.querySelector('.planning-start[open]'));
    planning.querySelector('.planning-days').style.setProperty('--cols',shown.map(day=>day.querySelector('.planning-start[open]')?`minmax(${OPEN_MIN}px,1.8fr)`:day.classList.contains('is-past')?`minmax(170px,${narrowPast?'.75fr':'1fr'})`:`minmax(${DAY_MIN}px,1fr)`).join(' '));
    planning.classList.toggle('has-more',span<days.length);
    // Narrow columns (five or seven days at once): the count and the button go under the names.
    planning.classList.toggle('is-tight',planning.querySelector('.planning-scroll').clientWidth/span<560);
    const [previous,next]=planning.querySelectorAll('[data-action="planning-scroll"]');
    if(previous)previous.disabled=offset<=0;
    if(next)next.disabled=offset+span>=days.length;
  }
}
export function setPlanningSpan(button: HTMLElement){
  const planning=button.closest('.departure-planning');
  state.planningSpan=Number(button.dataset.span);
  try{globalThis.localStorage?.setItem('em_planning_span',button.dataset.span);}catch{}
  planning.dataset.span=button.dataset.span;
  for(const item of planning.querySelectorAll('[data-action="planning-span"]'))item.setAttribute('aria-pressed',String(item===button));
  syncPlanning();
}

// Phone: shows one day (the tab pressed).
export function showPlanningDay(button: HTMLElement){
  const planning=button.closest('.departure-planning');
  state.planningDay=button.dataset.day;
  for(const item of planning.querySelectorAll('[data-day]'))item.classList.toggle('is-active',item.dataset.day===button.dataset.day);
  for(const tab of planning.querySelectorAll('.planning-tab'))tab.setAttribute('aria-pressed',String(tab.dataset.day===button.dataset.day));
}
// Arrows: the window moves by one day.
export function scrollPlanning(button: HTMLElement){
  const planning=button.closest('.departure-planning');
  planning.dataset.offset=Math.max(0,(Number(planning.dataset.offset)||0)+Number(button.dataset.step));
  syncPlanning();
}
// "Ton départ" of the race header: opens that start (its day on a phone) and brings it on screen.
export function goToDeparture(departureId: string){
  const start=document.getElementById(`departure-${departureId}`);
  if(!start)return;
  const tab=start.closest('.departure-planning')?.querySelector(`.planning-tab[data-day="${start.closest('.planning-day')?.dataset.day}"]`);
  if(tab)showPlanningDay(tab);
  start.open=true;
  syncPlanning();
  start.scrollIntoView({behavior:scrollBehavior(),block:'center'});
}

// « Inscription » menu of a start: opens under its square; a click elsewhere or Escape closes it.
export function toggleQuickMenu(button: HTMLElement){
  const menu=button.parentElement!.querySelector('.planning-quick-menu'),opening=menu.hidden;
  closeQuickMenus();
  menu.hidden=!opening;
  button.setAttribute('aria-expanded',String(opening));
  if(opening)menu.querySelector('button')?.focus({preventScroll:true});
}
function closeQuickMenus(){
  for(const menu of globalThis.document?.querySelectorAll?.('.planning-quick-menu:not([hidden])')||[]){menu.hidden=true;menu.parentElement.querySelector('[aria-expanded]')?.setAttribute('aria-expanded','false');}
}
// A quick action in a start's title line never opens or closes the start itself.
globalThis.document?.addEventListener('click',event=>{
  if(event.target?.closest?.('.planning-quick'))event.preventDefault();
  if(!event.target?.closest?.('.planning-quick-menu-wrap'))closeQuickMenus();
},true);
globalThis.document?.addEventListener('keydown',event=>{if(event.key==='Escape')closeQuickMenus();});

// One start open at a time in a planning (the rounds of an event apart); the widths follow.
globalThis.document?.addEventListener('toggle',event=>{
  const start=event.target;
  if(!start?.isConnected||!(start as HTMLElement).classList?.contains('planning-start'))return;
  // The rounds of an event stay open together.
  if(start.dataset.roundKey){syncPlanning();return;}
  if(start.open)for(const other of start.closest('.departure-planning')?.querySelectorAll('.planning-start[open]:not([data-round-key])')||[])if(other!==start)other.open=false;
  if(start.open)state.selectedDepartureId=start.id.replace('departure-','');
  else if(state.selectedDepartureId===start.id.replace('departure-',''))state.selectedDepartureId=null;
  syncPlanning();
},true);
globalThis.addEventListener?.('resize',()=>syncPlanning());
// The line of the pilots without a crew opens the start with that list unfolded, under the crews.
globalThis.document?.addEventListener('click',event=>{
  const line=event.target?.closest?.('[data-free-pilots]');
  const start=line?.closest('.planning-start')||(line?.dataset.departure?document.getElementById(`departure-${line.dataset.departure}`):null);
  if(!start)return;
  event.preventDefault();
  start.open=true;
  const pilots=start.querySelector('.ux-course-pilots-accordion');
  if(pilots){pilots.open=true;requestAnimationFrame(()=>pilots.scrollIntoView({behavior:scrollBehavior(),block:'nearest'}));}
},true);

