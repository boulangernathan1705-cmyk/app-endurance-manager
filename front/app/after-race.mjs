import {api} from './api-client.mjs';
import {app,state,esc,notifyRender} from './core.mjs';
import {commitStaticHtml} from './static-render.mjs';
import {eventHref} from '../event-links.mjs';

// One name everywhere: « Avis ». Every link opens the race's Avis page
// (#event=…&view=reviews); « Tout voir » opens the list page (#avis).
// Page-visit cache only, never persisted, never shared across access scopes.
// Navigation back to the calendar or the list reads again; no polling.
const PAGES=['home','week','reviews'];
let current=null, renderAgain=null;
const scope=()=>state.access==='member'&&state.eventReviews&&state.user
  ?JSON.stringify([state.user.id,state.community?.id,state.permissions,state.manager,state.soloRaces,state.iracingImport,state.grindfest]):null;
function model(){
  const key=scope();
  if(!key){current=null;return null;}
  if(current?.key!==key)current={key,pages:new Map(),mode:'recent'};
  return current;
}
function pageFor(m,mode){if(!m.pages.has(mode))m.pages.set(mode,{items:[],offset:0,more:true,loaded:false,pending:false,error:false});return m.pages.get(mode);}
const valid=m=>current===m&&scope()===m.key&&PAGES.includes(state.page);
async function read(m,mode,append=false){
  const p=pageFor(m,mode);
  if(p.pending||(!append&&p.loaded))return;
  p.pending=true;p.error=false;
  try{
    const data=await api('/api/event-reviews/feed?mode='+mode+'&offset='+(append?p.offset:0));
    if(!valid(m)||m.pages.get(mode)!==p)return;
    p.items=append?[...new Map([...p.items,...(data.items||[])].map(item=>[item.id,item])).values()]:data.items||[];
    if(!append&&mode==='recent')p.streams=data.streams||[];
    p.offset=data.nextOffset||0;p.more=!!data.more;p.loaded=true;
  }catch{if(valid(m))p.error=true;}
  finally{p.pending=false;if(valid(m))renderAgain?.();}
}
export function loadAfterRace(rerender){
  const m=model();if(!m)return;
  renderAgain=rerender;
  const p=pageFor(m,'recent');
  if(!p.loaded&&!p.pending&&!p.error)void read(m,'recent');
}
if(typeof document!=='undefined'){
  document.addEventListener('endurance:render',e=>{
    if(!PAGES.includes(e.detail?.page)){current=null;renderAgain=null;}
  });
  document.addEventListener('click',e=>{
    const button=e.target.closest?.('[data-after-race]');if(!button)return;
    const m=model();if(!m)return;
    const action=button.dataset.afterRace;
    if(action==='more')void read(m,m.mode,true);
    else if(['recent','mine','archived'].includes(action)){m.mode=action;renderAgain?.();void read(m,action);}
  });
}
export const reviewStats=item=>[item.average!=null?'★ '+Number(item.average).toFixed(1).replace('.',',')+'/5':'',item.count?item.count+' avis':''].filter(Boolean).join(' · ');
const href=item=>esc(eventHref(item.game,item.id,{view:'reviews'}));
const date=at=>new Intl.DateTimeFormat('fr-FR',{day:'numeric',month:'short',timeZone:'Europe/Paris'}).format(new Date(at));
const relevant=item=>item.pending||item.comments>0||item.count>0;
// Races (pilots' reviews) and streams (« Avis sur le stream ») of the recent view, things to give first, then the latest.
function recentRows(p){
  const rows=[...p.items.filter(relevant),...(p.streams||[])];
  return rows.sort((a,b)=>Number(b.pending)-Number(a.pending)||(b.activity||0)-(a.activity||0));
}
function row(item){
  const sim=item.stream?'stream':['lmu','iracing','acrally','ams2'].includes(item.sim)?item.sim:item.game==='iracing'?'iracing':'lmu';
  const status=item.pending?(item.stream?'Noter le stream':'Donner mon avis'):[reviewStats(item),item.comments?item.comments+' message'+(item.comments===1?'':'s'):''].filter(Boolean).join(' · ')||'Voir les avis';
  const preview=item.preview&&Date.now()<item.opensAt+90*86400000?'<span class="after-race-preview"><span class="review-preview-author">'+esc(item.preview.author)+' : </span>'+esc(item.preview.text)+'</span>':'';
  return '<a class="after-race-row review-sim-'+sim+'" href="'+href(item)+'"><strong class="review-race-name">'+(item.stream?'📺 ':'')+esc(item.name)+'</strong><small'+(item.pending?' class="after-race-pending"':'')+'>'+esc(status)+'</small>'+preview+
    '<small>'+esc(item.archived?'Archivé':(item.replyClosed?'Lecture seule · ':'')+date(item.activity))+'</small></a>';
}
const control=(action,label,pressed)=>'<button type="button" class="secondary-button" data-after-race="'+action+'"'+(pressed===undefined?'':' aria-pressed="'+pressed+'"')+'>'+label+'</button>';
// The calendar's box: the 3 latest races with something to read or to give.
export function afterRaceBox(){
  const m=model();if(!m)return '';
  const recent=pageFor(m,'recent'),items=recentRows(recent).slice(0,3);
  if(!recent.loaded||!items.length)return '';
  return '<aside id="after-race" class="after-race-box" aria-label="Avis"><div class="after-race-head"><h2>Avis</h2><a class="link-button" href="#avis">Tout voir</a></div>'+items.map(row).join('')+'</aside>';
}
// The list page (#avis): every race with reviews, three filters.
export function renderReviewsPage(){
  state.page='reviews';state.currentEventId=null;
  const m=model();
  if(!m){app.innerHTML='<div class="page-head"><h1 class="page-title">AVIS</h1></div><p class="empty">Les avis ne sont pas disponibles.</p>';notifyRender();return;}
  renderAgain=()=>{if(state.page==='reviews')renderReviewsPage();};
  const p=pageFor(m,m.mode);
  if(!p.loaded&&!p.pending&&!p.error)void read(m,m.mode);
  commitStaticHtml(app,'<div class="page-head reviews-page-head"><div><h1 class="page-title">AVIS</h1></div><div class="after-race-filters" role="group" aria-label="Filtrer les avis">'+
    [['recent','Récentes'],['mine','Mes courses'],['archived','Archivées']].map(([key,label])=>control(key,label,m.mode===key)).join('')+'</div></div>'+
    '<div class="after-race-full-rows">'+(m.mode==='recent'?[...(p.streams||[]),...p.items].sort((a,b)=>Number(b.pending)-Number(a.pending)||(b.activity||0)-(a.activity||0)):p.items).map(row).join('')+'</div>'+
    (p.loaded&&!p.items.length&&!(m.mode==='recent'&&p.streams?.length)?'<p class="empty">Aucun avis dans cette vue.</p>':'')+
    (p.more&&p.loaded?control('more','Voir plus'):'')+
    (p.pending&&!p.items.length?'<p role="status">Chargement…</p>':'')+
    (p.error?'<p role="status">Impossible de charger les avis.</p>':''),JSON.stringify([m.key,'reviews']));
  notifyRender();
}
// Under a finished calendar card: one short link to its Avis page.
export function afterRaceCard(event,markup){
  const m=model();if(!m)return markup;
  const pages=[...m.pages.values()];
  let race=pages.flatMap(p=>p.items).find(item=>item.id===event.id);
  if(race&&!race.canRead&&!race.pending&&race.average==null)race=null;
  const stream=pages.flatMap(p=>p.streams||[]).find(item=>item.id===event.id);
  // A race to rate first, then a stream to rate, then the pilots' marks, then the stream's.
  const label=race?.pending?'Donner mon avis':stream?.pending?'Noter le stream':race?reviewStats(race)||'Avis':stream?'📺 '+(reviewStats(stream)||'Avis'):'';
  if(!label)return markup;
  return '<div class="after-race-card">'+markup+'<a class="after-race-card-link" href="'+href(race||stream)+'">'+esc(label)+'</a></div>';
}
