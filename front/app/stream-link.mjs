// « Ajouter un stream » (Nathan 2026-12-21): three doors, then the stream lives IN the race it shows, never beside it.
// - « Je crée un event de la communauté »: the event form, where the creator says whether he streams and drives.
// - « Je streame une course publique »: he picks the race of the day. An endurance opens his entry with « Je streame
//   ce départ » ticked; an event of the community goes « En stream »; a Daily or a championship round of LMU (no entry on
//   the site) becomes a stream case that the community's pilots enter to race with him.
// - « Un stream sans course »: the free stream form.
import {formSheet} from './event-form-shell.mjs';
import {parisToday} from './event-departure-fields.mjs';
import {app,state,esc,api,activeGame,notifyRender,otherGameEndurances,circuitLabel,isAdmin,canEditRace,foreignSite} from './core.mjs';
import {timeInput,setClock,addMinutes,endBefore} from './solo-form-fields.mjs';
import {refreshAfterSave} from './refresh.mjs';
import {eventHref} from '../event-links.mjs';
import {isStream,streamSpan} from '../../shared/stream.mjs';
import {gameForEvent} from '../../shared/catalog.mjs';
import {eventMinutes,raceFinishAt} from '../../shared/duration.mjs';

const PENDING='em-stream-entry';
const dayKey=at=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(at);
const clock=at=>new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(at);
const dayLabel=date=>new Intl.DateTimeFormat('fr-FR',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(`${date}T12:00:00Z`));
const hour=time=>String(time||'').replace(':','h').replace(/h00$/,'h');
const isSolo=event=>event?.format==='solo';

// The first window: three doors.
export function renderStreamStart(){
  state.page='form';state.editingEvent=null;
  const door=(value,icon,title,text)=>`<button type="button" class="stream-door" data-stream-door="${value}"><span class="stream-door-icon" aria-hidden="true">${icon}</span><span><strong>${title}</strong><small>${text}</small></span></button>`;
  formSheet(null,'Ajouter un stream','create-event').innerHTML=`<div class="form-panel event-creation stream-doors">
    <p class="registration-step-label">Que veux-tu faire ?</p>
    ${door('event','🏁','Je crée un event de la communauté','OPEN, SAFE, entraînement… Tu dis si tu le streames et si tu roules.')}
    ${door('public','📺','Je streame une course publique','Endurance, event, Daily ou championnat. Le stream va dans la course.')}
    ${door('free','🎙','Un stream sans course','Discussion, autre jeu, rallye libre…')}</div>`;
  notifyRender();
}

// The races of a Paris day the streamer may stream: his own first (entered, or events of his community), then the others.
let solo=null,soloLoading=null;
function lmuSolo(){
  if(solo||soloLoading)return solo;
  soloLoading=api('/api/lmu/weekly-solo').then(data=>{solo=data||{weeks:[]};}).catch(()=>{solo={weeks:[]};}).finally(()=>{soloLoading=null;const form=app.querySelector('form[data-kind="stream-pick"]');if(form)drawRaces(form);});
  return null;
}
const mine=event=>(event.departures||[]).some(departure=>(departure.availability||[]).some(reg=>reg.mine&&reg.status!=='unavailable'));
function racesOf(date){
  const endurances=[...state.events,...otherGameEndurances('stream-pick',()=>{const form=app.querySelector('form[data-kind="stream-pick"]');if(form)drawRaces(form);})];
  const seen=new Set(),list=[];
  for(const event of endurances){
    if(seen.has(event.id)||isStream(event)||foreignSite(event))continue;seen.add(event.id);
    const ev=isSolo(event);
    if(ev&&event.official)continue;
    for(const departure of event.departures||[]){
      const at=Number(departure.startsAt);
      if(!Number.isFinite(at)||at<=Date.now()||dayKey(at)!==date)continue;
      const game=ev?'':event.otherGame||gameForEvent(event);
      list.push({key:`${event.id}:${departure.id}`,kind:ev?'event':'endurance',event,departure,at,
        tag:ev?(event.details?.type||'EVENT'):`ENDU ${game==='iracing'?'IRACING':'LMU'}`,css:ev?'ev':game==='iracing'?'ir':'lmu',
        title:event.name,info:ev?'Ta communauté':[event.official?'Officielle':'',mine(event)?'Tu es inscrit':''].filter(Boolean).join(' · '),
        time:departure.tbd?'à définir':clock(at),own:ev?!event.official:mine(event)});
    }
  }
  // LMU Daily (no start times: the streamer says when he streams) and solo championship rounds of that week.
  const weeks=lmuSolo()?.weeks||[],week=weeks.find(item=>item.weekStart<=date&&date<addDays(item.weekStart,7));
  for(const level of ['bronze','silver','gold'])for(const race of week?.daily?.[level]?.races||[]){
    const label=`Daily ${{bronze:'Bronze',silver:'Argent',gold:'Or'}[level]} · ${race.name||circuitLabel(race.circuit,'lmu')}`;
    list.push({key:`daily:${level}:${race.circuit}:${race.name}`,kind:'daily',tag:'DAILY LMU',css:'solo',title:label,info:[circuitLabel(race.circuit,'lmu'),(race.categories||[]).join(' ')].filter(Boolean).join(' · '),time:'',own:false,
      join:{kind:'daily',label,circuit:circuitLabel(race.circuit,'lmu'),category:(race.categories||[]).join(', ')}});
  }
  for(const series of solo?.season?.soloChampionships||[])for(const round of series.rounds||[]){
    if(!(round.weekStart<=date&&date<addDays(round.weekStart,7)))continue;
    const label=`${series.name} · Manche ${round.weekNumber||''}`.trim();
    list.push({key:`championship:${series.name}:${round.weekNumber}`,kind:'championship',tag:'CHAMPIONNAT',css:'solo',title:label,info:round.track||circuitLabel(round.circuit,'lmu'),time:'',own:false,
      join:{kind:'championship',label,circuit:round.track||circuitLabel(round.circuit,'lmu'),category:(series.categories||[]).join(', ')}});
  }
  return list.sort((a,b)=>(a.at||Infinity)-(b.at||Infinity));
}
const addDays=(date,days)=>{const at=new Date(`${date}T12:00:00Z`);at.setUTCDate(at.getUTCDate()+days);return at.toISOString().slice(0,10);};

const row=race=>`<label class="stream-race-option"><input type="radio" name="streamRaceKey" value="${esc(race.key)}" required><span class="stream-race-tag is-${race.css}">${esc(race.tag)}</span><span class="stream-race-name"><strong>${esc(race.title)}</strong>${race.info?`<small>${esc(race.info)}</small>`:''}</span>${race.time?`<span class="stream-race-time">${esc(hour(race.time))}</span>`:''}</label>`;
function drawRaces(form){
  const date=form.elements.streamDate.value,box=form.querySelector('[data-stream-races]');
  if(!date){box.innerHTML='<p class="creation-help">Choisis d’abord le jour.</p>';return;}
  const checked=form.querySelector('[name="streamRaceKey"]:checked')?.value,races=racesOf(date),own=races.filter(race=>race.own),others=races.filter(race=>!race.own);
  const open=form.dataset.allRaces==='true'||!own.length;
  box.innerHTML=(own.length?`<p class="form-label">Tes courses du ${esc(dayLabel(date))}</p>${own.map(row).join('')}`:'')
    +(others.length?(open?`<p class="form-label">${own.length?'Autres courses':'Courses du '+esc(dayLabel(date))}</p>${others.map(row).join('')}`:`<button type="button" class="secondary-button" data-stream-all>Une autre course…</button><p class="creation-help">Officielles, Daily, championnats.</p>`)
    :own.length?'':`<p class="creation-help">Aucune course ce jour-là${soloLoading?' (chargement des Daily…)':''}. Choisis un autre jour, ou annonce un stream sans course.</p>`);
  if(checked)box.querySelector(`[name="streamRaceKey"][value="${CSS.escape(checked)}"]`)?.click();
}
function chosen(form){const key=form.querySelector('[name="streamRaceKey"]:checked')?.value;return key?racesOf(form.elements.streamDate.value).find(race=>race.key===key):null;}

export function renderStreamPick(){
  state.page='form';state.editingEvent=null;
  formSheet(null,'Je streame une course','create-event').innerHTML=`<form class="form-panel event-creation stream-pick-form" data-kind="stream-pick" novalidate>
    <p class="registration-step-label">Choisis la course : le stream ira dedans.</p><p class="stream-pick-error" data-stream-error role="alert" hidden></p>
    <label class="form-label">Jour<input name="streamDate" type="date" min="${parisToday()}" value="${parisToday()}" required></label>
    <div class="stream-races" data-stream-races></div>
    <div class="solo-form-row" data-stream-times hidden>${timeInput('streamStart','Début du stream','21:00')}${timeInput('streamEnd','Fin du stream','23:00')}</div>
    <p class="creation-help" data-stream-times-help hidden>Prérempli d’après la course, à changer si besoin.</p>
    <label class="sim-option stream-drive" data-stream-drive hidden><input type="checkbox" name="streamDrive"><span>🏁 Je roule aussi</span></label>
    <div class="creation-actions registration-step-nav"><button type="button" class="secondary-button registration-back" data-stream-back>Retour</button><button type="submit" class="primary-button registration-next" data-stream-pick-submit>Continuer</button></div></form>`;
  drawRaces(app.querySelector('form[data-kind="stream-pick"]'));notifyRender();
}
// A race chosen: its stream times, prefilled (30 min before the start, to its finish) and left to the streamer.
function pickRace(form){
  const race=chosen(form);if(!race)return;
  form.querySelector('[data-stream-times]').hidden=false;form.querySelector('[data-stream-times-help]').hidden=!race.at;
  if(race.at){const start=clock(race.at-30*60000),end=race.kind==='endurance'?clock(raceFinishAt(race.at,eventMinutes(race.event))):addMinutes(clock(race.at),120);setClock(form.elements.streamStart,start);setClock(form.elements.streamEnd,end);}
  // An event of the community: he may also drive (an endurance opens his entry anyway, a Daily enters him).
  form.querySelector('[data-stream-drive]').hidden=race.kind!=='event';
  form.querySelector('[data-stream-pick-submit]').textContent=race.kind==='endurance'?'Continuer vers mon inscription':race.kind==='event'?'Mettre en stream':'Annoncer le stream';
}
// The picker's selects, read directly (their sync handler lives in the solo form, not loaded here).
const pickerValue=(form,name)=>{const box=form.elements[name]?.closest('[data-clock]');return box?`${box.querySelector('[data-clock-hour]').value}:${box.querySelector('[data-clock-minute]').value}`:'';};
const fail=(form,message)=>{const box=form.querySelector('[data-stream-error]');box.textContent=message;box.hidden=!message;if(message)box.scrollIntoView({block:'nearest'});};

export async function submitStreamPick(form){
  const race=chosen(form);
  if(!race)return fail(form,'Choisis la course que tu streames.');
  const times={start:pickerValue(form,'streamStart'),end:pickerValue(form,'streamEnd')};
  if(!times.start)return fail(form,'Indique le début du stream.');
  if(endBefore(times.start,times.end))return fail(form,'La fin du stream doit être après son début.');
  fail(form,'');
  if(race.kind==='endurance')return openStreamEntry(race.event,race.departure,times);
  if(race.kind==='event')return streamEvent(race.event,times,form.elements.streamDrive.checked);
  // Daily or championship round: a stream case that pilots enter, the streamer entered first.
  const result=await api('/api/races','POST',{name:race.title,format:'solo',sim:'stream',access:'open',rounds:[{circuit:'',durationMinutes:60,categories:[]}],categories:[],
    details:{streamTime:times.start,streamEnd:times.end,isRace:false,activity:'Le Mans Ultimate',streamerName:state.user?.name?.slice(0,60)||'',streamUrl:state.communityStreamUrl||'',join:race.join},
    departures:[{date:form.elements.streamDate.value,time:times.start,tbd:false}]});
  await refreshAfterSave('Stream annoncé.',result.id);
  await enterCreated(result.id,{quiet:true});
}

// An endurance: his entry, « Je streame ce départ » ticked with these times. On the other game's address, after the load.
export function openStreamEntry(event,departure,times){
  const game=event.otherGame||gameForEvent(event);
  if(event.otherGame||game!==activeGame){
    try{sessionStorage.setItem(PENDING,JSON.stringify({eventId:event.id,departureId:departure.id,times}));}catch{}
    location.href=eventHref(game,event.id,{departureId:departure.id});return;
  }
  document.querySelector('.form-sheet-overlay')?.remove();
  document.dispatchEvent(new CustomEvent('endurance:stream-entry',{detail:{eventId:event.id,departureId:departure.id,times}}));
}
// An event of the community goes « En stream » with these times (the stream link is the community's).
async function streamEvent(event,times,drive){
  if(!canEditRace(event)&&!isAdmin())throw Error('Seul un admin peut mettre cet event en stream.');
  // The full details (a password is hidden from the list): the PATCH replaces them all.
  const {details:saved}=await api(`/api/events/${event.id}/edit-details`);
  const details={...(saved||event.details||{}),streamTime:times.start,streamEnd:times.end};
  await api(`/api/races/${event.id}`,'PATCH',{name:event.name,format:'solo',sim:event.sim,access:event.access,rounds:event.rounds,categories:event.categories||[],details,
    departures:(event.departures||[]).map(departure=>({id:departure.id,date:departure.date,time:departure.time,tbd:Boolean(departure.tbd)})),version:event.version});
  state.page='event';state.currentEventId=event.id;
  await refreshAfterSave(`${event.name} : en stream ${streamSpan(times.start,times.end)}.`);
  if(drive)await enterCreated(event.id);
}

// After creating (or streaming) an event: its creator enters it, in one click when there is nothing to choose.
export async function enterCreated(eventId,{quiet=false}={}){
  const event=state.events.find(item=>item.id===eventId),departure=event?.departures?.[0];
  if(!event||!departure)return;
  document.dispatchEvent(new CustomEvent('endurance:enter-created',{detail:{eventId,departureId:departure.id,quiet}}));
}

if(typeof document!=='undefined'){
  document.addEventListener('click',async event=>{
    const door=event.target.closest?.('[data-stream-door]');
    if(door){
      const kind=door.dataset.streamDoor;
      if(kind==='public')return renderStreamPick();
      if(kind==='free')return (await import('./stream-form.mjs')).renderStreamForm();
      state.listFormat='solo';return (await import('./event-form.mjs')).renderEventForm();
    }
    const form=event.target.closest?.('form[data-kind="stream-pick"]');if(!form)return;
    if(event.target.closest('[data-stream-all]')){form.dataset.allRaces='true';drawRaces(form);return;}
    if(event.target.closest('[data-stream-back]'))return renderStreamStart();
  });
  document.addEventListener('change',event=>{
    const form=event.target.closest?.('form[data-kind="stream-pick"]');if(!form)return;
    if(event.target.name==='streamDate'){form.dataset.allRaces='';drawRaces(form);form.querySelector('[data-stream-times]').hidden=true;return;}
    if(event.target.name==='streamRaceKey')pickRace(form);
  });
}
