import {api} from './api-client.mjs';
import {state,esc} from './core.mjs';
import {eventHref} from '../event-links.mjs';

// Page-visit cache only, never persisted, never shared across access scopes.
// Explicit reload and navigation back to the calendar read again; no polling.
let current=null, renderAgain=null;
const scope=()=>state.access==='member'&&state.eventReviews&&state.user
  ?JSON.stringify([state.user.id,state.community?.id,state.permissions,state.manager,state.soloRaces,state.iracingImport,state.grindfest]):null;
function model(){
  const key=scope();
  if(!key){current=null;return null;}
  if(current?.key!==key)current={key,pages:new Map(),mode:'recent',expanded:false};
  return current;
}
function pageFor(m,mode){if(!m.pages.has(mode))m.pages.set(mode,{items:[],offset:0,more:true,loaded:false,pending:false,error:false});return m.pages.get(mode);}
function valid(m){return current===m&&scope()===m.key&&['week','home'].includes(state.page);}
async function read(m,mode,append=false){
  const p=pageFor(m,mode);
  if(p.pending||(!append&&p.loaded))return;
  p.pending=true;p.error=false;
  try{
    const data=await api('/api/event-reviews/feed?mode='+mode+'&offset='+(append?p.offset:0));
    if(!valid(m)||m.pages.get(mode)!==p)return;
    p.items=append?[...new Map([...p.items,...(data.items||[])].map(item=>[item.id,item])).values()]:data.items||[];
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
    if(!['home','week'].includes(e.detail?.page)){current=null;renderAgain=null;}
  });
  document.addEventListener('click',e=>{
    const button=e.target.closest?.('[data-after-race]');if(!button)return;
    const m=model();if(!m)return;
    const action=button.dataset.afterRace;
    if(action==='jump'){document.getElementById('after-race')?.scrollIntoView({block:'start'});}
    else if(action==='expand'){m.expanded=!m.expanded;renderAgain?.();if(m.expanded)requestAnimationFrame(()=>document.querySelector('.after-race-full')?.scrollIntoView({block:'start'}));}
    else if(action==='reload'){m.pages.clear();m.mode='recent';void read(m,'recent');}
    else if(action==='more'){void read(m,m.mode,true);}
    else if(['recent','mine','archived'].includes(action)){m.mode=action;renderAgain?.();void read(m,action);}
  });
}
const plural=(n,label)=>n+' '+label+(n===1?'':'s');
function stats(item){
  return [item.average!=null?'★ '+Number(item.average).toFixed(1).replace('.',',')+'/5':'',
    item.count!=null?item.count+' avis':'',
    item.comments!=null?plural(item.comments,'message'):''].filter(Boolean).join(' · ');
}
const href=item=>esc(eventHref(item.game,item.id,{view:'reviews'}));
const date=at=>new Intl.DateTimeFormat('fr-FR',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Paris'}).format(new Date(at));
function relevant(item){return item.pending||item.comments>0||item.count>0;}
function row(item){
  const sim=['lmu','iracing','acrally','ams2'].includes(item.sim)?item.sim:item.game==='iracing'?'iracing':'lmu';
  return '<a class="after-race-row review-sim-'+sim+'" href="'+href(item)+'"><strong class="review-race-name">'+esc(item.name)+'</strong><small>'+esc(item.pending?'Donner mon avis':stats(item)||'Avis et discussions')+'</small>'+
    (item.preview&&Date.now()<item.opensAt+90*86400000?'<span class="after-race-preview"><span class="review-preview-author">'+esc(item.preview.author)+': </span>'+esc(item.preview.text)+'</span>':'')+
    '<small>'+esc(item.archived?'Archivé · statistiques conservées':item.replyClosed?'Lecture seule · '+date(item.activity):'Activité · '+date(item.activity))+'</small></a>';
}
const control=(action,label,pressed)=>'<button type="button" class="secondary-button" data-after-race="'+action+'"'+(pressed===undefined?'':' aria-pressed="'+pressed+'"')+'>'+label+'</button>';
export function afterRaceShortcut(){
  const m=model();return m&&pageFor(m,'recent').loaded?'<button type="button" class="link-button after-race-jump" data-after-race="jump">Après-course ↓</button>':'';
}
export function afterRaceBox(){
  const m=model();if(!m)return '';
  const recent=pageFor(m,'recent'),items=recent.items.filter(relevant).slice(0,3);
  if((!recent.loaded||!items.length)&&!recent.error)return recent.loaded?'<aside id="after-race" class="after-race-box after-race-compact" aria-label="Discussions des courses">'+control('expand',m.expanded?'Réduire':'Discussions des courses',m.expanded)+'</aside>':'';
  return '<aside id="after-race" class="after-race-box" aria-label="Après-course"><div class="after-race-head"><h2>Après-course</h2>'+control('expand',m.expanded?'Réduire':'Tout voir',m.expanded)+'</div>'+items.map(row).join('')+(recent.error?'<small role="status">Impossible de charger les discussions.</small>':'')+control('reload','Actualiser')+'</aside>';
}
export function afterRaceFull(){
  const m=model();if(!m?.expanded)return '';
  const p=pageFor(m,m.mode);
  return '<section class="after-race-box after-race-full" aria-label="Discussions des courses"><div class="after-race-head"><h2>Discussions des courses</h2>'+control('expand','Fermer',true)+'</div>'+
    ('<div class="after-race-filters">'+[['recent','Récentes'],['mine','Mes courses'],['archived','Archivées']].map(([key,label])=>control(key,label,m.mode===key)).join('')+'</div>')+
    '<div class="after-race-full-rows">'+p.items.map(row).join('')+'</div>'+
    (m.expanded&&p.loaded&&!p.items.length?'<p>Aucune discussion dans cette vue.</p>':'')+
    (m.expanded&&p.more&&p.loaded?control('more','Voir plus'):'')+
    (p.pending?'<small role="status">Chargement…</small>':'')+
    (p.error?'<small role="status">Impossible de charger les discussions.</small>':'')+
    control('reload','Actualiser')+'</section>';
}
export function afterRaceCard(event,markup){
  const m=model();if(!m)return markup;
  const item=[...m.pages.values()].flatMap(p=>p.items).find(item=>item.id===event.id);
  if(!item||(!item.canRead&&!item.pending&&item.average==null))return markup;
  const label=item.pending?'Donner mon avis':[stats(item),item.archived?'Notes archivées':'Voir les avis'].filter(Boolean).join(' · ');
  const compact=item.pending?'Donner mon avis':[
    item.average!=null?'★ '+Number(item.average).toFixed(1).replace('.',','):'',
    item.count!=null?item.count+' avis':'',
    item.comments!=null?item.comments+' msg':''
  ].filter(Boolean).join(' · ')||'Voir les avis';
  return '<div class="after-race-card">'+markup+'<a class="after-race-card-link" href="'+href(item)+'" aria-label="'+esc(label)+'" title="'+esc(label)+'"><span class="after-race-link-wide" aria-hidden="true">'+esc(label)+'</span><span class="after-race-link-compact" aria-hidden="true">'+esc(compact)+'</span></a></div>';
}
