import {api} from './api-client.mjs';
import {app,state,esc,notifyRender} from './core.mjs';
import {commitStaticHtml} from './static-render.mjs';
import {eventHref} from '../event-links.mjs';
import {initials,roleTextStyle,reviewAvatarUrl} from '../discord-display-identity.mjs';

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
  document.addEventListener('error',e=>{if(e.target.matches?.('.after-race-preview-avatar img'))e.target.remove();},true);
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
const commentTime=item=>item.preview?(item.commentActivity??item.activity??0):0;
// One line per event (Nathan, 2026-12-09): the pilots' and the stream's reviews together, one mark and one count.
// The Avis page keeps them apart (Course / 📺 Stream).
function together(race,stream){
  if(!race||!stream)return race||stream;
  const parts=[race,stream].filter(item=>item.average!=null&&item.count);
  const count=parts.reduce((sum,item)=>sum+item.count,0);
  return {...race,pending:race.pending||stream.pending,streamPending:!race.pending&&stream.pending,
    average:count?parts.reduce((sum,item)=>sum+item.average*item.count,0)/count:race.average,
    count:(race.count||0)+(stream.count||0)||race.count,
    comments:race.comments==null&&!stream.comments?race.comments:(race.comments||0)+(stream.comments||0),
    activity:Math.max(race.activity||0,stream.activity||0),
    commentActivity:Math.max(commentTime(race),commentTime(stream)),
    preview:commentTime(stream)>commentTime(race)?stream.preview:race.preview};
}
function merged(items,streams=[]){
  const byId=new Map(streams.map(item=>[item.id,item])), used=new Set();
  const rows=items.map(item=>{const stream=byId.get(item.id);if(stream)used.add(item.id);return together(item,stream);});
  return [...rows,...streams.filter(item=>!used.has(item.id))];
}
const recentOrder=(a,b)=>Number(b.pending)-Number(a.pending)||(b.activity||0)-(a.activity||0);
const recentRows=p=>merged(p.items,p.streams).filter(item=>item.preview&&Date.now()<item.opensAt+90*86400000).sort((a,b)=>commentTime(b)-commentTime(a));
function row(item,commentsOnly=false){
  const sim=item.stream?'stream':['lmu','iracing','acrally','ams2'].includes(item.sim)?item.sim:item.game==='iracing'?'iracing':'lmu';
  const status=!commentsOnly&&item.pending?(item.stream||item.streamPending?'Noter le stream':'Donner mon avis'):[reviewStats(item),item.comments?item.comments+' message'+(item.comments===1?'':'s'):''].filter(Boolean).join(' · ')||'Voir les avis';
  const message=item.preview;
  const src=message?reviewAvatarUrl(message,state.user):'';
  const preview=message&&Date.now()<item.opensAt+90*86400000
    ?'<span class="after-race-preview"><span class="review-avatar after-race-preview-avatar" aria-hidden="true"><span>'+esc(initials(message.author))+'</span>'+(src?'<img loading="lazy" decoding="async" src="'+esc(src)+'" alt="" referrerpolicy="no-referrer">':'')+'</span><span class="after-race-preview-text"><span class="review-preview-author"'+roleTextStyle(message)+'>'+esc(message.author)+' : </span>'+esc(message.text)+'</span></span>':'';
  return '<a class="after-race-row review-sim-'+sim+'" href="'+href(item)+'"><strong class="review-race-name">'+(item.stream?'📺 ':'')+esc(item.name)+'</strong><small'+(!commentsOnly&&item.pending?' class="after-race-pending"':'')+'>'+esc(status)+'</small>'+preview+
    '<small>'+esc(item.archived?'Archivé':(item.replyClosed?'Lecture seule · ':'')+date(commentsOnly?commentTime(item):item.activity))+'</small></a>';
}
const control=(action,label,pressed)=>'<button type="button" class="secondary-button" data-after-race="'+action+'"'+(pressed===undefined?'':' aria-pressed="'+pressed+'"')+'>'+label+'</button>';
// The calendar's box: the 3 events with the latest visible comments.
export function afterRaceBox(){
  const m=model();if(!m)return '';
  const recent=pageFor(m,'recent'),items=recentRows(recent).slice(0,3);
  if(!recent.loaded||!items.length)return '';
  return '<aside id="after-race" class="after-race-box" aria-label="Avis"><div class="after-race-head"><h2>Avis</h2><a class="link-button" href="#avis">Tout voir</a></div>'+items.map(item=>row(item,true)).join('')+'</aside>';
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
    '<div class="after-race-full-rows">'+(m.mode==='recent'?merged(p.items,p.streams).sort(recentOrder):p.items).map(item=>row(item)).join('')+'</div>'+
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
  const item=together(race,stream);
  // A race to rate first, then a stream to rate, then one mark for both.
  const label=!item?'':race?.pending?'Donner mon avis':stream?.pending?'Noter le stream':reviewStats(item)||'Avis';
  if(!label)return markup;
  return '<div class="after-race-card">'+markup+'<a class="after-race-card-link" href="'+href(item)+'">'+esc(label)+'</a></div>';
}
