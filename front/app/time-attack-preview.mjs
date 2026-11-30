// Monthly TDZ challenge. The old local preview is retained for isolated design fixtures only.
import {app,state,esc,notifyRender,can,api} from './core.mjs';
import {EVENT_SIMS} from '../../shared/catalog.mjs';
import {parisMonth} from '../../shared/season.mjs';
import {parisDay} from '../week-days.mjs';
import {parseLap,lapLabel,rankLaps,formatLapInput} from '../../shared/time-attack.mjs';

const sample=[80817,80916,81072,81140,82120,82700,83115,83680,83860,84251,84502,84947].map((ms,i)=>({id:'demo-'+i,name:'Pilote '+String(i+1).padStart(2,'0'),ms}));
const base={month:parisMonth(),sim:'ams2',car:'Ultima GTR Race',circuit:'Cadwell Park',dlc:false,description:'À vos tondeuses ! Ce mois-ci, on se retrouve sur un petit circuit qui ne pardonne pas. Le but ? Se faire plaisir et grappiller quelques dixièmes.',photo:''};
let archives=[{...base,month:'2026-09',photo:'',entries:sample}];
let liveSource, manageMonth='', archiveCache=new Map(), archivePending=new Set(), saving=false;
let scope='',combo,entries,view='current',archiveMonth='2026-09',message='',openForm=false,openManage=false,photoUrl='';
function reset(){const key=String(state.community?.id||'')+':'+String(state.user?.id||'')+':'+Boolean(state.timeAttackLive);
if(state.timeAttackLive){
  if(key!==scope){scope=key;liveSource=null;archiveCache=new Map();archivePending=new Set();view='current';openForm=false;openManage=false;message='';manageMonth='';archiveMonth='';}
  if(liveSource!==state.timeAttackData){liveSource=state.timeAttackData;combo=liveSource?.current||null;entries=liveSource?.entries||[];archives=liveSource?.archives||[];if(!archives.some(a=>a.month===archiveMonth))archiveMonth=archives[0]?.month||'';}
  return;
}
if(key===scope)return;archives=[{...base,month:'2026-09',photo:'',entries:sample}];scope=key;if(photoUrl)URL.revokeObjectURL(photoUrl);photoUrl='';combo={...base};entries=sample.map(item=>({...item}));view='current';archiveMonth=archives[0].month;message='';openForm=false;openManage=false;}
const sims=EVENT_SIMS.concat([{id:'ac',name:'Assetto Corsa',short:'AC'},{id:'acc',name:'Assetto Corsa Competizione',short:'ACC'},{id:'other',name:'Autre simulateur',short:'Autre'}]);
const simLabel=id=>sims.find(sim=>sim.id===id)?.name||id;
const monthLabel=month=>new Intl.DateTimeFormat('fr-FR',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(month+'-01T12:00:00Z'));
const monthDays=month=>{const [y,m]=month.split('-').map(Number);return new Date(Date.UTC(y,m,0)).getUTCDate();};
const deadlineDays=month=>{const [y,m]=month.split('-').map(Number);return Math.max(0,Date.UTC(y,m,1)/86400000-parisDay(Date.now()));};
function countdownLabel(month){const remaining=deadlineDays(month);return month>parisMonth()?'À venir':remaining===0?'Terminé':remaining===1?'Dernier jour':remaining+' jours restants';}
const gap=ms=>ms==null?'—':'+'+(ms/1000).toFixed(3);
function logo(){
  // Only the TDZ identity, never the logo of the preview's current test community.
  const official='https://cdn.discordapp.com/icons/974662616112840746/fd1f0b09e2cde15452708f12f04e9661.png?size=256';
  const url=(state.community?.slug==='tdz'?state.community.appearance?.logoUrl:state.communities?.find(item=>item.slug==='tdz')?.logoUrl)||official;
  return url?'<img class="ta-community-logo" src="'+esc(url)+'" alt="" width="36" height="36">':'';
}
const mark='<svg viewBox="0 0 100 100" fill="none" aria-hidden="true"><g stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><circle cx="50" cy="56" r="29"/><path d="M50 27V13M41 13h18M70 33l8-8M50 56l15-16M50 34v4M72 56h-4M50 78v-4M28 56h4"/></g><circle cx="50" cy="56" r="4" fill="currentColor"/><path d="M6 71h16M2 80h26M9 89h25" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>';
function academy(){return `<div class="ta-academy">${logo()}<span><b>TONDEUZ AGAZON</b> <small>Driver Academy</small></span></div>`;}
function artwork(){return `<div class="ta-mark">${mark}<strong>TIME ATTACK</strong>${academy()}</div>`;}
export function timeAttackHomeCard(){
  if(!state.timeAttackPreview||state.access!=='member')return '';
  if(state.timeAttackLive)return liveHomeCard();
  reset();
  if(!combo)return `<a class="ta-home-card ta-hero tdz-event-artwork" href="#time-attack" aria-label="Voir le Time Attack du mois"><div class="ta-art" aria-hidden="true">${artwork()}</div><div class="ta-hero-copy"><h2>Time Attack</h2><p class="ta-car">${state.timeAttackData?.error?'Données momentanément indisponibles':'En attente du combo du mois'}</p><span class="ta-home-link">Voir le Time Attack →</span></div></a>`;
  return `<a class="ta-home-card ta-hero tdz-event-artwork sim-${esc(combo.sim)}" href="#time-attack" aria-label="Voir le Time Attack du mois"><div class="ta-art" aria-hidden="true">${artwork()}</div><div class="ta-hero-copy"><div class="ta-kicker"><span class="event-sim-badge sim-${esc(combo.sim)}">${esc(simLabel(combo.sim))}</span><span>${esc(monthLabel(combo.month))}</span></div><h2>${esc(combo.circuit)}</h2><p class="ta-car">${esc(combo.car)}</p><div class="ta-meta"><span>${entries.length} pilote${entries.length!==1?'s':''}</span><span>${esc(countdownLabel(combo.month))}</span></div><span class="ta-home-link">Voir le Time Attack →</span></div></a>`;
}
const canManageTimeAttack=()=>can('time_attack')||can('admin');
const globalCombo=()=>combo;
function renderManage(){
const live=state.timeAttackLive;
const choices=[...(liveSource?.current?[liveSource.current]:[]),...(liveSource?.upcoming||[])];
const selected=choices.find(c=>c.month===manageMonth)||(!manageMonth?choices[0]:null);
const combo=live?(selected||{month:manageMonth&&manageMonth!=='new'?manageMonth:parisMonth(),sim:'lmu',car:'',circuit:'',description:'',dlc:false,photo:''}):globalCombo();
return `<details class="ta-manage" ${openManage?'open':''}><summary>Préparer un combo <span>Organisateur${live?'':' · aperçu'}</span></summary><form data-ta-form="manage" class="ta-fields">${live?`<p class="ta-muted">Le combo devient actif au premier jour du mois. La voiture et le circuit sont verrouillés dès le premier chrono.</p>${choices.length?`<label>Combo enregistré<select data-ta-manage-month><option value="new" ${manageMonth==='new'?'selected':''}>Nouveau combo</option>${choices.map(c=>`<option value="${esc(c.month)}" ${selected?.month===c.month?'selected':''}>${esc(monthLabel(c.month))}</option>`).join('')}</select></label>`:''}`:'<p class="ta-muted">Essai local uniquement : aucune donnée n’est publiée.</p>'}<label>Mois<input type="month" name="month" required value="${esc(combo.month)}"></label><label>Simulateur<select name="sim">${sims.map(s=>`<option value="${esc(s.id)}" ${s.id===combo.sim?'selected':''}>${esc(s.name)}</option>`).join('')}</select></label><label>Voiture<input name="car" required maxlength="100" value="${esc(combo.car)}"></label><label>Circuit / tracé<input name="circuit" required maxlength="120" value="${esc(combo.circuit)}"></label><label class="ta-check"><input name="dlc" type="checkbox" ${combo.dlc?'checked':''}> DLC nécessaire</label><label>Petit mot (facultatif)<textarea name="description" maxlength="400" rows="2">${esc(combo.description)}</textarea></label><label>Photo facultative<input type="file" name="photo" accept="image/png,image/jpeg,image/webp"></label><div class="ta-actions"><button type="submit" class="primary-button">${live?'Enregistrer le combo':'Aperçu du combo'}</button>${combo.photo?(live?'<label class="ta-check"><input type="checkbox" name="removePhoto"> Retirer la photo à l’enregistrement</label>':'<button type="button" data-ta-remove-photo class="secondary-button">Retirer la photo</button>'):''}</div></form><details class="ta-discord"><summary>Annonce du 1er du mois · aperçu</summary><p><strong>🏁 Time Attack TDZ — ${esc(monthLabel(combo.month))}</strong></p><p>${esc(simLabel(combo.sim))} · ${esc(combo.car)} · ${esc(combo.circuit)}</p><p>À vos tondeuses ! Du 1er au ${monthDays(combo.month)}. Ajoute ton chrono sur Endurance Manager.</p><p class="ta-muted">Le salon textuel et l’envoi automatique ne sont pas encore reliés à Discord.</p></details></details>`;}
function renderTable(rows){return `<div class="ta-table" role="table" aria-label="Classement du mois"><div class="ta-line ta-table-head" role="row"><span role="columnheader">Pos.</span><span role="columnheader">Pilote</span><span role="columnheader">Chrono</span><span role="columnheader">Écart P1</span></div>${rows.map(r=>`<div class="ta-line ${r.rank<=3?'ta-top-'+r.rank:''} ${r.id==='self'?'ta-own':''}" role="row"><span role="cell" class="ta-pos">${r.rank}</span><span role="cell" class="ta-name">${esc(r.name)}${r.id==='self'?' <small>Moi</small>':''}</span><strong role="cell" class="ta-time">${lapLabel(r.ms)}</strong><span role="cell" class="ta-gap">${r.rank===1?'—':gap(r.gap)}</span></div>`).join('')}</div>`;}
export function renderTimeAttack(){
  if(!state.timeAttackPreview)return false;
  if(state.timeAttackLive)return renderLiveTimeAttack();
  reset();state.page='time-attack';state.currentEventId=null;state.editingEvent=null;state.registrationOpen.clear();
  const historical=view==='archive', self=entries.find(e=>e.id==='self'), c=historical?(state.timeAttackLive?archiveCache.get(archiveMonth):(archives.find(a=>a.month===archiveMonth)||archives[0])):combo;
  if(state.timeAttackLive&&!c){
    if(historical&&archiveMonth&&!archiveCache.has(archiveMonth)&&!message)void openArchive();
    app.innerHTML=`<section class="ta-page"><div class="page-head ta-heading"><h1 class="page-title">TIME ATTACK <span>TDZ</span></h1><div class="event-filter ta-tabs"><button class="event-filter-button" data-ta-view="current" aria-pressed="${!historical}">Défi du mois</button><button class="event-filter-button" data-ta-view="archive" aria-pressed="${historical}">Archives</button></div></div>
      ${historical&&archives.length?archivePicker():''}<article class="ta-hero tdz-event-artwork"><div class="ta-art" aria-hidden="true">${artwork()}</div><div class="ta-hero-copy"><h2>${historical?(archives.length?'Chargement de l’archive…':'Aucune archive pour le moment'):'Aucun combo publié ce mois-ci'}</h2><p>${esc(state.timeAttackData?.error||message||'Les prochains défis seront annoncés ici.')}</p></div></article>${!historical&&canManageTimeAttack()?renderManage():''}</section>`;
    notifyRender();return true;
  }
  const rows=rankLaps(historical?c.entries:entries);
  app.innerHTML=`<section class="ta-page"><div class="page-head ta-heading"><h1 class="page-title">TIME ATTACK <span>TDZ</span></h1><div class="event-filter ta-tabs" role="group" aria-label="Période"><button class="event-filter-button" type="button" data-ta-view="current" aria-pressed="${!historical}">Défi du mois</button><button class="event-filter-button" type="button" data-ta-view="archive" aria-pressed="${historical}">Archives</button></div></div>${state.timeAttackLive?'':'<p class="ta-preview-note">Aperçu dev · données d’exemple anonymisées · aucun chrono réel ni annonce Discord</p>'}${historical?`<label class="ta-archive-picker">Mois archivé <select data-ta-archive>${archives.map(a=>`<option value="${esc(a.month)}" ${a.month===archiveMonth?'selected':''}>${esc(monthLabel(a.month))}${a.circuit?' · '+esc(a.circuit):''}</option>`).join('')}</select></label>`:''}<div class="ta-layout"><div class="ta-main"><article class="ta-hero tdz-event-artwork sim-${esc(c.sim)} ${c.photo?'ta-has-photo':''}"><div class="ta-art" ${c.photo?'':'aria-hidden="true"'}>${c.photo?'<img class="ta-photo" src="'+esc(c.photo)+'" alt="Photo du combo">':artwork()}</div><div class="ta-hero-copy">${c.photo?academy():''}<div class="ta-kicker"><span class="event-sim-badge sim-${esc(c.sim)}">${esc(simLabel(c.sim))}</span><span>${esc(monthLabel(c.month))}</span></div><h2>${esc(c.circuit)}</h2><p class="ta-car">${esc(c.car)}</p><div class="ta-meta"><span>1er – ${monthDays(c.month)} ${esc(monthLabel(c.month).split(' ')[0])}</span><span>${c.dlc?'DLC nécessaire':'Sans DLC'}</span><span>${rows.length} pilote${rows.length!==1?'s':''}</span></div>${historical?'<div class="ta-deadline">Défi terminé · lecture seule</div>':`<div class="ta-deadline"><strong>${esc(countdownLabel(c.month))}</strong><span>${esc(monthLabel(c.month))}</span></div>`}${c.description?`<p class="ta-intro">${esc(c.description)}</p>`:''}${historical?'':`<button type="button" class="primary-button ta-submit" data-ta-open aria-expanded="${openForm}">${openForm?'Fermer':self?'Améliorer mon chrono':'Ajouter mon chrono'}</button>`}</div></article>${openForm&&!historical?`<form class="ta-entry" data-ta-form="lap"><label for="ta-lap">Ton meilleur tour <small>Chiffres uniquement · 121500 → 1:21.500</small></label><div class="ta-entry-row"><input id="ta-lap" name="lap" placeholder="1:21.500" inputmode="numeric" autocomplete="off" required value="${entries.find(e=>e.id==='self')?lapLabel(entries.find(e=>e.id==='self').ms):''}"><button class="primary-button" type="submit">Enregistrer</button></div></form>`:''}${message?`<p class="ta-message" role="status">${esc(message)}</p>`:''}<details class="ta-how"><summary>Comment participer ?</summary><p>Prends la voiture et le circuit du mois, roule quand tu veux, puis ajoute ton meilleur chrono. Tu peux l’améliorer autant de fois que tu le souhaites. Le tout dans la bonne humeur !</p></details></div><section class="ta-board"><div class="ta-board-head"><h2>${historical?'Classement de '+esc(monthLabel(c.month)):'Classement du mois'}</h2><span class="ta-board-meta">${rows.length} pilotes</span></div>${rows.length?renderTable(rows):'<p class="ta-muted ta-empty">Pas encore de chrono. À toi de jouer !</p>'}</section></div>${canManageTimeAttack()&&!historical?renderManage():''}</section>`;
  notifyRender();return true;
}
function archivePicker(){return `<label class="ta-archive-picker">Mois archivé <select data-ta-archive>${archives.map(a=>`<option value="${esc(a.month)}" ${a.month===archiveMonth?'selected':''}>${esc(monthLabel(a.month))}</option>`).join('')}</select></label>`;}
async function openArchive(){if(!state.timeAttackLive||!archiveMonth||archiveCache.has(archiveMonth)||archivePending.has(archiveMonth))return;const month=archiveMonth,ownScope=scope,pending=archivePending;pending.add(month);try{const result=await api('/api/time-attack?month='+encodeURIComponent(month));if(scope!==ownScope)return;archiveCache.set(month,result);}catch(error){if(scope===ownScope)message=error.message;}finally{pending.delete(month);}if(scope===ownScope&&state.page==='time-attack'&&view==='archive'&&archiveMonth===month)renderTimeAttack();}
app.addEventListener('click',event=>{if(state.timeAttackLive||state.page!=='time-attack'||!state.timeAttackPreview)return;const target=event.target.closest('[data-ta-view],[data-ta-open],[data-ta-remove-photo]');if(!target)return;if(target.hasAttribute('data-ta-view')){view=target.dataset.taView;openForm=false;message='';if(view==='archive')void openArchive();}else if(target.hasAttribute('data-ta-open')){openForm=!openForm;message='';}else if(target.hasAttribute('data-ta-remove-photo')){if(photoUrl)URL.revokeObjectURL(photoUrl);photoUrl='';combo.photo='';openManage=true;}renderTimeAttack();if(openForm){const field=app.querySelector('#ta-lap');field?.focus();field?.select();}});
// Preserve the digit-relative caret when inserting/removing separators.
app.addEventListener('input',event=>{
  const field=event.target;
  if(!field.matches?.('#ta-lap,[data-ta-lap]')||state.page!=='time-attack')return;
  const before=field.value, caret=field.selectionStart??before.length;
  const left=before.slice(0,caret).replace(/[^0-9]/g,'').length;
  const formatted=formatLapInput(before);
  field.setCustomValidity('');
  if(formatted===before)return;
  field.value=formatted;
  let position=0,seen=0;
  while(position<formatted.length&&seen<left){
    if(/[0-9]/.test(formatted[position]))seen++;
    position++;
  }
  if(caret===before.length)position=formatted.length;
  field.setSelectionRange(position,position);
});
app.addEventListener('keydown',event=>{
  const field=event.target;
  if(!field.matches?.('#ta-lap,[data-ta-lap]')||state.page!=='time-attack'||field.selectionStart!==field.selectionEnd)return;
  const pos=field.selectionStart;
  if(event.key==='Backspace'&&pos>0&&/[:.]/.test(field.value[pos-1]))field.setSelectionRange(pos-1,pos-1);
  if(event.key==='Delete'&&/[:.]/.test(field.value[pos]||''))field.setSelectionRange(pos+1,pos+1);
});
app.addEventListener('change',event=>{if(state.timeAttackLive||state.page!=='time-attack')return;if(event.target.matches?.('[data-ta-archive]')){archiveMonth=event.target.value;message='';renderTimeAttack();void openArchive();}else if(state.timeAttackLive&&event.target.matches?.('[data-ta-manage-month]')){manageMonth=event.target.value;openManage=true;renderTimeAttack();}});
app.addEventListener('toggle',event=>{if(!state.timeAttackLive&&event.target.matches?.('.ta-manage'))openManage=event.target.open;},true);
app.addEventListener('submit',event=>{const form=event.target;if(state.timeAttackLive||!form.matches?.('[data-ta-form]')||state.page!=='time-attack'||!state.timeAttackPreview)return;event.preventDefault();const data=new FormData(form);if(form.dataset.taForm==='lap'){const ms=parseLap(data.get('lap'));if(ms===null){const field=form.elements.lap;field.setCustomValidity('Entre les minutes, les secondes (00 à 59) et les trois millièmes. Exemple : 121500.');field.reportValidity();return;}const old=entries.find(e=>e.id==='self');if(old&&old.ms<=ms){message='Ton meilleur chrono est conservé !';}else{entries=entries.filter(e=>e.id!=='self');entries.push({id:'self',name:state.user?.name||'Mon pilote',ms});message=old?'Chrono amélioré ! '+lapLabel(ms)+' (−'+((old.ms-ms)/1000).toFixed(3)+' s)':'Chrono ajouté à l’aperçu !';}openForm=false;}else if(form.dataset.taForm==='manage'&&canManageTimeAttack()){const month=String(data.get('month')),car=String(data.get('car')).trim(),circuit=String(data.get('circuit')).trim();if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)||!car||!circuit){message='Renseigne le mois, la voiture et le circuit.';renderTimeAttack();return;}const photo=data.get('photo');if(photo?.size){if(photo.size>8*1024*1024||!['image/jpeg','image/png','image/webp'].includes(photo.type)){message='Choisis une image PNG, JPG ou WebP de moins de 8 Mo.';renderTimeAttack();return;}if(photoUrl)URL.revokeObjectURL(photoUrl);photoUrl=URL.createObjectURL(photo);}combo={month,sim:String(data.get('sim')),car,circuit,dlc:data.has('dlc'),description:String(data.get('description')).trim(),photo:photoUrl};entries=[];message='Aperçu du nouveau combo (non publié).';openManage=true;}renderTimeAttack();});

/* Live challenges: each form and archive is scoped to the simulator. */
let liveScope='',liveView='current',liveManage='new',liveManageOpen=false,liveArchive='',liveFilter='',liveMessage='',liveLapOpen='';
let liveArchives=new Map(),livePending=new Set(),liveSaving=false;
const keyOf=c=>c.month+'|'+c.sim;
const currentChallenges=()=>state.timeAttackData?.challenges??(state.timeAttackData?.current?[{...state.timeAttackData.current,entries:state.timeAttackData.entries||[]}]:[]);
const pictures=c=>c?.photos??(c?.photo?[c.photo]:[]);
function liveReset(){
 const key=String(state.community?.id||'')+':'+String(state.user?.id||'');
 if(key===liveScope)return;
 liveScope=key;liveView='current';liveManage='new';liveManageOpen=false;liveArchive='';liveFilter='';liveMessage='';liveLapOpen='';liveArchives=new Map();livePending=new Set();
}
function liveHomeCard(){
 const active=currentChallenges();
 if(active.length===1){const c=active[0];return '<a class="ta-home-card ta-hero tdz-event-artwork sim-'+esc(c.sim)+'" href="#time-attack" aria-label="Voir le Time Attack du mois"><div class="ta-art" aria-hidden="true">'+artwork()+'</div><div class="ta-hero-copy"><div class="ta-kicker"><span class="event-sim-badge sim-'+esc(c.sim)+'">'+esc(simLabel(c.sim))+'</span><span>'+esc(monthLabel(c.month))+'</span></div><h2>'+esc(c.circuit)+'</h2><p class="ta-car">'+esc(c.car)+'</p><div class="ta-meta"><span>'+c.entries.length+' pilote(s)</span><span>'+esc(countdownLabel(c.month))+'</span></div><span class="ta-home-link">Voir le Time Attack →</span></div></a>';}
 return '<a class="ta-home-card ta-hero tdz-event-artwork" href="#time-attack" aria-label="Voir les Time Attack du mois"><div class="ta-art" aria-hidden="true">'+artwork()+'</div><div class="ta-hero-copy"><h2>Time Attack</h2>'+(active.length?active.map(c=>'<div class="ta-home-combo"><span class="event-sim-badge sim-'+esc(c.sim)+'">'+esc(simLabel(c.sim))+'</span><p>'+esc(c.circuit)+' · '+esc(c.car)+'</p></div>').join(''):'<p class="ta-car">'+(state.timeAttackData?.error?'Données momentanément indisponibles':'En attente des combos du mois')+'</p>')+'<span class="ta-home-link">Voir le Time Attack →</span></div></a>';
}
function liveGallery(c){
 const photos=pictures(c);
 if(!photos.length)return '';
 return '<details class="ta-gallery"><summary>Voir les images ('+photos.length+')</summary><div class="ta-gallery-grid">'+photos.map((src,i)=>'<button type="button" class="ta-gallery-thumb" data-ta-image="'+esc(src)+'" aria-label="Agrandir l’image '+(i+1)+'"><img loading="lazy" decoding="async" src="'+esc(src)+'" alt="Capture '+(i+1)+'"></button>').join('')+'</div></details>';
}
function liveCard(c,historical=false,single=false){
 const rows=rankLaps(c.entries||[]),self=c.entries?.find(e=>e.id==='self'),key=keyOf(c),open=liveLapOpen===key,photos=pictures(c),id=single?'ta-lap':'ta-lap-'+c.sim;
 return '<section class="ta-challenge '+(single?'ta-layout':'ta-challenge-column')+'"><div class="ta-main"><article class="ta-hero tdz-event-artwork sim-'+esc(c.sim)+(photos.length?' ta-has-photo':'')+'"><div class="ta-art">'+(photos.length?'<button type="button" class="ta-cover" data-ta-image="'+esc(photos[0])+'" aria-label="Agrandir la photo du combo"><img class="ta-photo" loading="lazy" src="'+esc(photos[0])+'" alt="Photo du combo"></button>':artwork())+'</div><div class="ta-hero-copy">'+(photos.length?academy():'')+'<div class="ta-kicker">'+(c.logo?'<img class="ta-sim-logo" loading="lazy" src="'+esc(c.logo)+'" alt="">':'')+'<span class="event-sim-badge sim-'+esc(c.sim)+'">'+esc(simLabel(c.sim))+'</span><span>'+esc(monthLabel(c.month))+'</span></div><h2>'+esc(c.circuit)+'</h2><p class="ta-car">'+esc(c.car)+'</p><div class="ta-meta"><span>1er – '+monthDays(c.month)+' '+esc(monthLabel(c.month).split(' ')[0])+'</span><span>'+(c.dlc?'DLC nécessaire':'Sans DLC')+'</span><span>'+rows.length+' pilote(s)</span></div><div class="ta-deadline">'+(historical?'Défi terminé · lecture seule':'<strong>'+esc(countdownLabel(c.month))+'</strong>')+'</div>'+(c.description?'<p class="ta-intro">'+esc(c.description)+'</p>':'')+liveGallery(c)+(historical?'':'<button type="button" class="primary-button ta-submit" data-ta-live-open="'+esc(key)+'" aria-expanded="'+open+'">'+(open?'Fermer':self?'Améliorer mon chrono':'Ajouter mon chrono')+'</button>')+'</div></article>'+(open&&!historical?'<form class="ta-entry" data-ta-live-form="lap" data-key="'+esc(key)+'"><label for="'+esc(id)+'">Ton meilleur tour <small>Chiffres uniquement · 121500 → 1:21.500</small></label><div class="ta-entry-row"><input id="'+esc(id)+'" data-ta-lap name="lap" placeholder="1:21.500" inputmode="numeric" autocomplete="off" required value="'+(self?lapLabel(self.ms):'')+'"><button class="primary-button" type="submit">Enregistrer</button></div></form>':'')+'</div><section class="ta-board"><div class="ta-board-head"><h2>Classement '+esc(simLabel(c.sim))+'</h2><span class="ta-board-meta">'+rows.length+' pilotes</span></div>'+(rows.length?renderTable(rows):'<p class="ta-muted ta-empty">Pas encore de chrono. À toi de jouer !</p>')+'</section></section>';
}
function liveManagement(){
 const choices=[...currentChallenges(),...(state.timeAttackData?.upcoming||[])],selected=choices.find(c=>keyOf(c)===liveManage),c=selected||{month:parisMonth(),sim:'lmu',car:'',circuit:'',description:'',dlc:false};
 return '<details class="ta-manage" data-ta-live-manage '+(liveManageOpen?'open':'')+'><summary>Préparer un combo <span>Organisateur</span></summary><form data-ta-live-form="manage" class="ta-fields"><p class="ta-muted">Un défi par simulateur et par mois. La voiture, le tracé et le DLC sont verrouillés dès le premier chrono.</p><label>Combo enregistré<select data-ta-live-manage-select><option value="new">Nouveau combo</option>'+choices.map(item=>'<option value="'+esc(keyOf(item))+'" '+(selected===item?'selected':'')+'>'+esc(monthLabel(item.month)+' · '+simLabel(item.sim)+' · '+item.circuit)+'</option>').join('')+'</select></label><label>Mois<input type="month" name="month" required value="'+esc(c.month)+'" '+(selected?'readonly':'')+'></label><label>Simulateur<select name="sim" '+(selected?'disabled':'')+'>'+sims.map(s=>'<option value="'+esc(s.id)+'" '+(s.id===c.sim?'selected':'')+'>'+esc(s.name)+'</option>').join('')+'</select></label><label>Voiture<input name="car" required maxlength="100" value="'+esc(c.car)+'"></label><label>Circuit / tracé<input name="circuit" required maxlength="120" value="'+esc(c.circuit)+'"></label><label class="ta-check"><input name="dlc" type="checkbox" '+(c.dlc?'checked':'')+'> DLC nécessaire</label><label>Petit mot (facultatif)<textarea name="description" maxlength="400" rows="2">'+esc(c.description)+'</textarea></label><div class="ta-media-fields"><label>Images facultatives (4 maximum)<input type="file" name="photos" multiple accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"></label><p class="ta-muted">La première image conservée devient la couverture. PNG, JPG ou WebP · 8 Mo maximum par fichier.</p><div class="ta-edit-gallery">'+pictures(c).map((src,i)=>'<label><img loading="lazy" src="'+esc(src)+'" alt="Image '+(i+1)+'"><span class="ta-check"><input type="checkbox" name="removePhoto" value="'+i+'"> Retirer</span></label>').join('')+'</div><div data-ta-preview="photos" class="ta-edit-gallery"></div><label>Logo du simulateur (facultatif)<input type="file" name="logo" accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"></label><p class="ta-muted">Le dernier logo enregistré pour ce simulateur est repris pour les prochains défis.</p>'+(c.logo?'<label class="ta-logo-edit"><img src="'+esc(c.logo)+'" alt="Logo actuel"><span class="ta-check"><input type="checkbox" name="removeLogo"> Retirer le logo</span></label>':'')+'<div data-ta-preview="logo" class="ta-edit-gallery"></div></div><div class="ta-actions"><button type="submit" class="primary-button">Enregistrer le combo</button></div><p data-ta-live-note class="ta-message" role="status" hidden></p></form><details class="ta-discord"><summary>Annonce du 1er du mois · aperçu</summary>'+((selected?[selected]:choices.filter(item=>item.month===c.month)).map(item=>'<p><strong>🏁 Time Attack TDZ — '+esc(simLabel(item.sim))+' · '+esc(monthLabel(item.month))+'</strong></p><p>'+esc(item.car)+' · '+esc(item.circuit)+'</p>').join('')||'<p>Enregistre un combo pour préparer son annonce.</p>')+'<p class="ta-muted">Aperçu uniquement : envoi Discord non relié.</p></details></details>';
}
function renderLiveTimeAttack(){
 liveReset();state.page='time-attack';state.currentEventId=null;state.editingEvent=null;state.registrationOpen.clear();
 const historical=liveView==='archive',archives=state.timeAttackData?.archives||[],active=currentChallenges(),filtered=archives.filter(c=>!liveFilter||c.sim===liveFilter);
 if(historical&&!filtered.some(c=>keyOf(c)===liveArchive))liveArchive=filtered.length?keyOf(filtered[0]):'';
 const archived=liveArchives.get(liveArchive);
 const picker=historical&&archives.length?'<div class="ta-archive-controls"><label class="ta-archive-picker">Simulateur <select data-ta-live-filter><option value="">Tous</option>'+[...new Set(archives.map(c=>c.sim))].map(s=>'<option value="'+esc(s)+'" '+(s===liveFilter?'selected':'')+'>'+esc(simLabel(s))+'</option>').join('')+'</select></label><label class="ta-archive-picker">Défi archivé <select data-ta-live-archive>'+filtered.map(c=>'<option value="'+esc(keyOf(c))+'" '+(keyOf(c)===liveArchive?'selected':'')+'>'+esc(monthLabel(c.month)+' · '+simLabel(c.sim)+' · '+(c.circuit||''))+'</option>').join('')+'</select></label></div>':'';
 let content;
 if(historical)content=archived?liveCard(archived,true,true):'<article class="ta-hero tdz-event-artwork"><div class="ta-art">'+artwork()+'</div><div class="ta-hero-copy"><h2>'+(filtered.length?'Chargement de l’archive…':'Aucune archive pour le moment')+'</h2></div></article>';
 else content=active.length?'<div class="ta-challenges '+(active.length>1?'ta-multi':'')+'">'+active.map(c=>liveCard(c,false,active.length===1)).join('')+'</div>':'<article class="ta-hero tdz-event-artwork"><div class="ta-art">'+artwork()+'</div><div class="ta-hero-copy"><h2>Aucun combo publié ce mois-ci</h2><p>'+esc(state.timeAttackData?.error||'Les prochains défis seront annoncés ici.')+'</p></div></article>';
 app.innerHTML='<section class="ta-page"><div class="page-head ta-heading"><h1 class="page-title">TIME ATTACK <span>TDZ</span></h1><div class="event-filter ta-tabs"><button type="button" class="event-filter-button" data-ta-live-view="current" aria-pressed="'+!historical+'">Défis du mois</button><button type="button" class="event-filter-button" data-ta-live-view="archive" aria-pressed="'+historical+'">Archives</button></div></div>'+picker+content+(liveMessage?'<p class="ta-message" role="status">'+esc(liveMessage)+'</p>':'')+(!historical?'<details class="ta-how"><summary>Comment participer ?</summary><p>Prends la voiture et le circuit du défi, roule quand tu veux, puis ajoute ton meilleur chrono. Tu peux l’améliorer autant de fois que tu le souhaites.</p></details>':'')+(!historical&&canManageTimeAttack()?liveManagement():'')+'<dialog class="ta-image-dialog"><button type="button" class="secondary-button" data-ta-close-image aria-label="Fermer">Fermer ×</button><img alt="Capture du combo agrandie"></dialog></section>';
 notifyRender();
 if(historical&&liveArchive&&!archived&&!liveMessage)void loadLiveArchive();
 return true;
}
async function loadLiveArchive(){
 const key=liveArchive,own=liveScope,pending=livePending;
 if(!key||liveArchives.has(key)||pending.has(key))return;
 pending.add(key);const [month,sim]=key.split('|');
 try{const c=await api('/api/time-attack?month='+encodeURIComponent(month)+'&sim='+encodeURIComponent(sim));if(own===liveScope)liveArchives.set(key,c);}
 catch(e){if(own===liveScope&&liveArchive===key)liveMessage=e.message;}
 finally{pending.delete(key);if(own===liveScope&&state.page==='time-attack'&&liveView==='archive'&&liveArchive===key)renderLiveTimeAttack();}
}
function fileData(file){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('Impossible de lire ce fichier.'));reader.readAsDataURL(file);});}
async function compressTimeAttackImage(file,isLogo=false){
 if(!file?.size)throw Error('Le fichier est vide.');
 if(file.size>8*1024*1024||(!['image/jpeg','image/png','image/webp'].includes(file.type)&&!(!file.type&&/\.(?:png|jpe?g|webp)$/i.test(file.name))))throw Error('Choisis une image PNG, JPG ou WebP de moins de 8 Mo.');
 let image;
 // Decode directly from the file when possible; avoid blob: URLs blocked by browser policy.
 if(typeof createImageBitmap==='function'){try{image=await createImageBitmap(file);}catch{/* fallback below */}}
 if(!image){
  try{const source=await fileData(file);image=await new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=reject;img.src=source;});}
  catch{throw Error('Impossible de lire cette image. Ouvre-la puis réenregistre-la en PNG ou JPG.');}
 }
 try{
  const w=image.width||image.naturalWidth,h=image.height||image.naturalHeight;
  if(!w||!h)throw Error('Les dimensions de cette image sont invalides.');
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
  if(!ctx)throw Error('Le navigateur ne permet pas de compresser cette image.');
  for(const size of isLogo?[500,350,240]:[1400,1100,800,600]){
   const scale=Math.min(1,size/Math.max(w,h));canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));ctx.drawImage(image,0,0,canvas.width,canvas.height);
   for(const type of ['image/webp','image/jpeg'])for(const q of [.85,.7,.5,.35]){const value=canvas.toDataURL(type,q);if(value.startsWith('data:'+type+';base64,')&&value.length<=(isLogo?100000:400000))return value;}
  }
  throw Error('Image trop volumineuse après compression.');
 }finally{image.close?.();}
}
const previews=new WeakMap();
function note(form,msg){const el=form.querySelector('[data-ta-live-note]')||form.querySelector('.ta-live-error')||document.createElement('p');el.className='ta-message ta-live-error';el.setAttribute('role','status');el.textContent=msg;el.hidden=!msg;if(!el.parentNode)form.append(el);}
async function prepareFiles(input){
 const files=Array.from(input.files||[]),isLogo=input.name==='logo',form=input.form,container=form.querySelector('[data-ta-preview="'+input.name+'"]');
 const task=(async()=>{if(files.length>(isLogo?1:4))throw Error('Quatre images maximum.');const result=[];for(const f of files){try{result.push(await compressTimeAttackImage(f,isLogo));}catch(e){throw Error(f.name+' : '+e.message);}}return result;})();
 previews.set(input,task);container.replaceChildren();note(form,'');
 try{const values=await task;if(previews.get(input)!==task)return;for(const value of values){const img=document.createElement('img');img.src=value;img.alt='Aperçu de la nouvelle image';container.append(img);}}
 catch(e){if(previews.get(input)===task)note(form,e.message);}
 return task;
}
app.addEventListener('click',e=>{
 if(!state.timeAttackLive||state.page!=='time-attack')return;
 const t=e.target.closest('[data-ta-live-view],[data-ta-live-open],[data-ta-image],[data-ta-close-image]');
 if(!t)return;
 if(t.hasAttribute('data-ta-image')){const dialog=app.querySelector('.ta-image-dialog');dialog.querySelector('img').src=t.dataset.taImage;dialog.showModal();return;}
 if(t.hasAttribute('data-ta-close-image')){t.closest('dialog').close();return;}
 if(t.hasAttribute('data-ta-live-view')){liveView=t.dataset.taLiveView;liveLapOpen='';liveMessage='';}
 else{const key=t.dataset.taLiveOpen;liveLapOpen=liveLapOpen===key?'':key;liveMessage='';}
 renderLiveTimeAttack();if(liveLapOpen)app.querySelector('[data-ta-lap]')?.focus();
});
app.addEventListener('toggle',e=>{if(state.timeAttackLive&&e.target.matches?.('[data-ta-live-manage]'))liveManageOpen=e.target.open;},true);
app.addEventListener('change',e=>{
 if(!state.timeAttackLive||state.page!=='time-attack')return;
 const t=e.target;
 if(t.matches('[data-ta-live-manage-select]')){liveManage=t.value;liveManageOpen=true;renderLiveTimeAttack();}
 else if(t.matches('[data-ta-live-archive]')){liveArchive=t.value;liveMessage='';renderLiveTimeAttack();}
 else if(t.matches('[data-ta-live-filter]')){liveFilter=t.value;liveMessage='';renderLiveTimeAttack();}
 else if(t.matches('[data-ta-live-form="manage"] input[type="file"]'))void prepareFiles(t).catch(()=>{});
});
app.addEventListener('submit',async e=>{
 const form=e.target;if(!state.timeAttackLive||state.page!=='time-attack'||!form.matches?.('[data-ta-live-form]'))return;
 e.preventDefault();if(liveSaving)return;liveSaving=true;const own=liveScope,button=form.querySelector('button[type="submit"]');button.disabled=true;const data=new FormData(form);note(form,'');
 try{
  let result;
  if(form.dataset.taLiveForm==='lap'){
   const c=currentChallenges().find(c=>keyOf(c)===form.dataset.key),ms=parseLap(data.get('lap'));
   if(ms===null){form.elements.lap.setCustomValidity('Entre les minutes, les secondes (00 à 59) et les trois millièmes.');form.elements.lap.reportValidity();return;}
   if(!c)throw Error('Aucun combo actif.');
   result=await api('/api/time-attack/lap','POST',{month:c.month,sim:c.sim,version:c.version,ms});
   if(own!==liveScope)return;liveLapOpen='';liveMessage='Ton meilleur chrono est enregistré.';
  }else if(canManageTimeAttack()){
   const selected=[...currentChallenges(),...(state.timeAttackData?.upcoming||[])].find(c=>keyOf(c)===liveManage),month=selected?.month||String(data.get('month')),sim=selected?.sim||String(data.get('sim'));
   const keep=pictures(selected).map((_,i)=>i).filter(i=>!data.getAll('removePhoto').includes(String(i)));
   const fileInput=form.elements.photos,logoInput=form.elements.logo;
   const newFiles=Array.from(fileInput.files||[]);
   if(keep.length+newFiles.length>4)throw Error('Quatre images maximum. Retire une image avant d’en ajouter une autre.');
   const added=newFiles.length?await (previews.get(fileInput)||prepareFiles(fileInput)):[];
   const payload={month,sim,car:String(data.get('car')),circuit:String(data.get('circuit')),dlc:data.has('dlc'),description:String(data.get('description')),photos:[...keep,...added],...(selected?{version:selected.version}:{create:true})};
   if(logoInput.files?.length)payload.logo=(await (previews.get(logoInput)||prepareFiles(logoInput)))[0];
   else if(data.has('removeLogo'))payload.logo='';
   if(own!==liveScope)return;
   result=await api('/api/time-attack/combo','PUT',payload);
   if(own!==liveScope)return;liveManage=month+'|'+sim;liveManageOpen=true;liveMessage='Combo enregistré.';
  }
  if(result){state.timeAttackData=result;if(state.page==='time-attack')renderLiveTimeAttack();}
 }catch(error){if(own===liveScope&&state.page==='time-attack')note(form,error.message);}
 finally{liveSaving=false;button.disabled=false;}
});
