// Keeps the address bar in sync with the page, so a race can be shared as a link
// (/lmu/#event=<id>) and the browser Back button returns to the previous page.
// The events calendar (every sim) has its own address, /events/, so a copied link never names a sim.
import {fusedTdzHome,setHomeView,setHomeFilters,resetHomeDate,homeView,homeFilters} from './tdz-home-state.mjs';
import {app,state,activeGame,loadArchive,showError,can,ensureTimeAttackFresh,foreignSite,siteEventHref} from './core.mjs';

import {renderTopicDiscussion} from './event-review.mjs';
import {eventTarget,eventHash} from '../event-links.mjs';
const ENTRIES_HASH='#inscriptions';
const SOLO_HASH='#solo';
// « Accueil » (#accueil); its first address, #semaine, still leads there.
const WEEK_HASH='#accueil';
const OLD_WEEK_HASH='#semaine';
// The organisers' « Équipages » page, opened on a start with #equipages=<start id>.
const CREWS_HASH=/^#equipages(?:=([a-f0-9-]{36}))?$/i;
const EVENTS_PATH='/events/';
const onEvents=()=>/^\/events\/?$/i.test(location.pathname);
let views=null;
let homeScroll=0;
const homeScope=()=>JSON.stringify([state.community?.id||'',state.user?.id||'']);
const homeSnapshot=()=>({scope:homeScope(),view:homeView(),filters:[...homeFilters()],weekOffset:state.weekOffset||0,calendarShift:state.calendarShift||0,calendarMonth:state.calendarMonth||null,calendarDay:state.calendarDay||null,scroll:scrollY});
function saveHomeHistory(){if(location.hash.toLowerCase()===WEEK_HASH&&state.page==='week')history.replaceState({...history.state,emHome:homeSnapshot()},'',location.href);}
function restoreHome(snapshot){setHomeView(snapshot.view);setHomeFilters(snapshot.filters);state.weekOffset=snapshot.weekOffset;state.calendarShift=snapshot.calendarShift;state.calendarMonth=snapshot.calendarMonth;state.calendarDay=snapshot.calendarDay;state.calendarStep=0;homeScroll=snapshot.scroll||0;}

export function routeFromLocation(){
  const match=eventTarget(location.hash);
  if(match)return match;
  // Shared links are often typed by hand (#SOLO, #Inscriptions): the case does not matter.
  const hash=location.hash.toLowerCase();
  // Older links to the calendar (/lmu/#solo) show its own address.
  if(hash===SOLO_HASH){history.replaceState(null,'',EVENTS_PATH+location.search);return {page:'home',list:'solo'};}
  if(hash!==location.hash&&hash===ENTRIES_HASH)history.replaceState(null,'',location.pathname+location.search+hash);
  if(hash===ENTRIES_HASH)return {page:'my-entries'};
  if(hash===OLD_WEEK_HASH){history.replaceState(null,'',location.pathname+location.search+WEEK_HASH);return {page:'week',forceWeek:true};}
  if(hash===WEEK_HASH){const back=globalThis.performance?.getEntriesByType('navigation')?.[0]?.type==='back_forward';return {page:'week',restore:back?history.state?.emHome:null};}
  if(hash==='#nouvelle-endurance')return {page:'new-endurance'};
  if(hash==='#time-attack')return {page:'time-attack'};
  if(hash==='#courses-solo'||hash.startsWith('#courses-solo=')){const query=new URLSearchParams(location.hash.slice(1));return {page:'lmu-solo',tab:query.get('courses-solo')?.toLowerCase()||'',target:query.get('detail')||''};}
  if(hash.startsWith('#discussion=')){let target='';try{target=decodeURIComponent(location.hash.slice(12));}catch{}return {page:'topic-discussion',target};}
  if(hash==='#avis')return {page:'reviews'};
  const crews=location.hash.match(CREWS_HASH);
  if(crews)return {page:'crews',departureId:crews[1]||''};
  if(onEvents())return {page:'home',list:'solo'};
  return {page:'home',list:'endurance'};
}

function addressFor(detail){
  const here=location.pathname+location.search;
  if(detail.page==='event'&&detail.eventId)return here+eventHash(detail.eventId,state.eventLinkFocus||{});
  if(detail.page==='my-entries')return `${here}${ENTRIES_HASH}`;
  if(detail.page==='week')return `${here}${WEEK_HASH}`;
  if(detail.page==='time-attack')return `${here}#time-attack`;
  if(detail.page==='lmu-solo')return `${here}#courses-solo${state.lmuSoloTab==='championships'?'=championnats':state.lmuSoloTarget?'=daily':''}${state.lmuSoloTarget?'&detail='+encodeURIComponent(state.lmuSoloTarget):''}`;
  if(detail.page==='topic-discussion')return here+'#discussion='+encodeURIComponent(state.topicDiscussion||'');
  if(detail.page==='reviews')return `${here}#avis`;
  if(detail.page==='crews')return `${here}#equipages${state.crewsFocus?`=${state.crewsFocus}`:''}`;
  if(detail.page==='home')return detail.list==='solo'?EVENTS_PATH+location.search:onEvents()?`/${activeGame}/${location.search}`:here;
  return null; // Event form: keep the current address.
}

function bringPageIntoView(){
  if(app.getBoundingClientRect().top<0)app.scrollIntoView({block:'start'});
}

export async function applyRoute(route,message=''){
  if(['home','week','time-attack'].includes(route.page))await ensureTimeAttackFresh();
  if(route.page==='event'){
    // A shared link can point to a past race: fetch the archive before giving up.
    if(!state.events.some(event=>event.id===route.eventId)&&!state.archiveLoaded)await loadArchive();
    if(state.events.some(event=>event.id===route.eventId)){
      const event=state.events.find(item=>item.id===route.eventId);
      // Vision pilote: a race of another of his communities is opened on its own address.
      if(foreignSite(event)){location.replace(siteEventHref(event,activeGame,{departureId:route.departureId,crewId:route.crewId,registrationId:route.registrationId,view:route.view}));return;}
      const departure=(event.departures||[]).find(d=>route.crewId&&(d.crews||[]).some(c=>c.id===route.crewId))||(event.departures||[]).find(d=>d.id===route.departureId);
      state.currentEventId=route.eventId;state.selectedDepartureId=departure?.id||null;state.eventSection='race';state.planningDay=null;state.planningWindow=null;
      state.eventLinkFocus={departureId:departure?.id,crewId:route.crewId,registrationId:route.registrationId,view:route.view};
       state.reviewFocusRequested=route.view==='reviews';
      if(departure&&route.crewId&&(departure.crews||[]).some(crew=>crew.id===route.crewId)){state.crewManuallyClosed?.delete(route.crewId);state.crewManagementOpen.add(route.crewId);}
      if(departure&&can('crews'))state.categoryEntryPeek=event.id;
      state.drafts={};state.pendingCrewJoin=null;state.registrationOpen.clear();
      views.renderEvent(message);
      if(departure||route.view)await views.focusEventTarget?.(event,departure,route);
      // « Je streame une course publique » chosen on another address: his entry opens here, the stream ticked.
      let pending=null;try{pending=JSON.parse(sessionStorage.getItem('em-stream-entry')||'null');}catch{}
      if(pending?.eventId===event.id){try{sessionStorage.removeItem('em-stream-entry');}catch{}document.dispatchEvent(new CustomEvent('endurance:stream-entry',{detail:pending}));}
      return;
    }
    history.replaceState(null,'',location.pathname+location.search);
    await ensureTimeAttackFresh();views.renderHome(message||'Cette course n’est plus disponible.');
    return;
  }
  if(route.page==='new-endurance'&&state.access==='member'&&can('create_race')){history.replaceState(null,'',`/${activeGame}/${location.search}${WEEK_HASH}`);state.listFormat='endurance';await views.renderEventForm();return;}
  if(route.page==='time-attack'){if(state.timeAttackPreview){views.renderTimeAttack();return;}views.renderHome(message);return;}
  if(route.page==='lmu-solo'&&state.access==='member'&&activeGame==='lmu'&&(state.lmuWeeklySolo===true||state.manager===true)){await views.renderLmuWeeklySolo({tab:route.tab==='championnats'?'championships':'weekly',target:route.target});return;}
  if(route.page==='my-entries'){views.renderMyEntries();return;}
  if(route.page==='topic-discussion'&&state.access==='member'&&state.eventReviews&&route.target){await renderTopicDiscussion(route.target);return;}
  if(route.page==='reviews'&&state.access==='member'&&state.eventReviews){views.renderReviewsPage();return;}
  // A visitor (no access yet) sees the list of races.
  if(route.page==='week'&&state.access==='member'){if(route.restore?.scope===homeScope())restoreHome(route.restore);else {if(route.forceWeek)setHomeView('week');resetHomeDate();}views.renderWeek(message);return;}
  if(route.page==='crews'&&views.renderCrewsPage(route.departureId))return;
  if(route.page==='crews')await ensureTimeAttackFresh();
  if(route.page==='week'){views.renderHome(message);return;}
  if(route.list==='solo'&&fusedTdzHome()){
    let saved='';try{saved=localStorage.getItem('calendar-view:solo')||'';}catch{}
    setHomeView(saved==='list'?'list':'month');
    resetHomeDate();
    setHomeFilters(state.soloVisible?['event']:[]);
    history.replaceState(null,'',`/${activeGame}/${location.search}${WEEK_HASH}`);
    views.renderWeek();return;
  }
  if(route.list==='endurance'&&fusedTdzHome()){setHomeView('list');resetHomeDate();setHomeFilters([activeGame]);history.replaceState(null,'',`/${activeGame}/${location.search}${WEEK_HASH}`);views.renderWeek(message);return;}
  if(route.list)state.listFormat=route.list==='solo'&&!state.soloVisible?'endurance':route.list;
  views.renderHome(message);
}

export function installRouter(renderers){
  views=renderers;
  let currentPage=state.page;
  document.addEventListener('click',saveHomeHistory,true);
  addEventListener('pagehide',saveHomeHistory);
  document.addEventListener('endurance:render',event=>{
    const detail=event.detail||{};
    if(['home','week'].includes(currentPage)&&!['home','week'].includes(detail.page))homeScroll=scrollY;
    const changedPage=detail.page!==currentPage;
    currentPage=detail.page;
    const wanted=addressFor(detail);
    if(wanted===null)return;
    if(location.pathname+location.search+location.hash!==wanted)history.pushState(null,'',wanted);
    else {if(detail.page==='week')saveHomeHistory();return;}
    if(detail.page==='week')saveHomeHistory();
    if(changedPage||detail.page==='event')bringPageIntoView();
  });
  addEventListener('popstate',()=>{
    const route=routeFromLocation();
    if(route.page==='week'&&history.state?.emHome)route.restore=history.state.emHome;
    applyRoute(route).then(()=>{
      if(['home','week'].includes(route.page))requestAnimationFrame(()=>scrollTo(0,homeScroll));
      else bringPageIntoView();
    }).catch(showError);
  });
}

