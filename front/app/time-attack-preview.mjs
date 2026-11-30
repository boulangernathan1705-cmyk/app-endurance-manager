// DEV-only visual preview. No challenge, result or announcement is written to the server.
import {app,state,esc,notifyRender,can} from './core.mjs';
import {EVENT_SIMS} from '../../shared/catalog.mjs';
import {parisMonth} from '../../shared/season.mjs';
import {parisDay} from '../week-days.mjs';
import {parseLap,lapLabel,rankLaps,formatLapInput} from '../../shared/time-attack.mjs';

const sample=[80817,80916,81072,81140,82120,82700,83115,83680,83860,84251,84502,84947].map((ms,i)=>({id:'demo-'+i,name:'Pilote '+String(i+1).padStart(2,'0'),ms}));
const base={month:parisMonth(),sim:'ams2',car:'Ultima GTR Race',circuit:'Cadwell Park',dlc:false,description:'À vos tondeuses ! Ce mois-ci, on se retrouve sur un petit circuit qui ne pardonne pas. Le but ? Se faire plaisir et grappiller quelques dixièmes.',photo:''};
const archives=[{...base,month:'2026-09',photo:'',entries:sample}];
let scope='',combo,entries,view='current',archiveMonth='2026-09',message='',openForm=false,openManage=false,photoUrl='';
function reset(){const key=String(state.community?.id||'')+':'+String(state.user?.id||'');if(key===scope)return;scope=key;if(photoUrl)URL.revokeObjectURL(photoUrl);photoUrl='';combo={...base};entries=sample.map(item=>({...item}));view='current';archiveMonth=archives[0].month;message='';openForm=false;openManage=false;}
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
  reset();
  return `<a class="ta-home-card ta-hero tdz-event-artwork sim-${esc(combo.sim)}" href="#time-attack" aria-label="Voir le Time Attack du mois"><div class="ta-art" aria-hidden="true">${artwork()}</div><div class="ta-hero-copy"><div class="ta-kicker"><span class="event-sim-badge sim-${esc(combo.sim)}">${esc(simLabel(combo.sim))}</span><span>${esc(monthLabel(combo.month))}</span></div><h2>${esc(combo.circuit)}</h2><p class="ta-car">${esc(combo.car)}</p><div class="ta-meta"><span>${entries.length} pilote${entries.length!==1?'s':''}</span><span>${esc(countdownLabel(combo.month))}</span></div><span class="ta-home-link">Voir le Time Attack →</span></div></a>`;
}
const canManageTimeAttack=()=>can('time_attack')||can('admin');
function renderManage(){return `<details class="ta-manage" ${openManage?'open':''}><summary>Préparer un combo <span>Organisateur · aperçu</span></summary><form data-ta-form="manage" class="ta-fields"><p class="ta-muted">Essai local uniquement : aucune donnée n’est publiée.</p><label>Mois<input type="month" name="month" required value="${esc(combo.month)}"></label><label>Simulateur<select name="sim">${sims.map(s=>`<option value="${esc(s.id)}" ${s.id===combo.sim?'selected':''}>${esc(s.name)}</option>`).join('')}</select></label><label>Voiture<input name="car" required maxlength="100" value="${esc(combo.car)}"></label><label>Circuit / tracé<input name="circuit" required maxlength="120" value="${esc(combo.circuit)}"></label><label class="ta-check"><input name="dlc" type="checkbox" ${combo.dlc?'checked':''}> DLC nécessaire</label><label>Petit mot (facultatif)<textarea name="description" maxlength="400" rows="2">${esc(combo.description)}</textarea></label><label>Photo facultative<input type="file" name="photo" accept="image/png,image/jpeg,image/webp"></label><div class="ta-actions"><button type="submit" class="primary-button">Aperçu du combo</button>${combo.photo?'<button type="button" data-ta-remove-photo class="secondary-button">Retirer la photo</button>':''}</div></form><details class="ta-discord"><summary>Annonce du 1er du mois · aperçu</summary><p><strong>🏁 Time Attack TDZ — ${esc(monthLabel(combo.month))}</strong></p><p>${esc(simLabel(combo.sim))} · ${esc(combo.car)} · ${esc(combo.circuit)}</p><p>À vos tondeuses ! Du 1er au ${monthDays(combo.month)}. Ajoute ton chrono sur Endurance Manager.</p><p class="ta-muted">Le salon textuel et l’envoi automatique ne sont pas encore reliés à Discord.</p></details></details>`;}
function renderTable(rows){return `<div class="ta-table" role="table" aria-label="Classement du mois"><div class="ta-line ta-table-head" role="row"><span role="columnheader">Pos.</span><span role="columnheader">Pilote</span><span role="columnheader">Chrono</span><span role="columnheader">Écart P1</span></div>${rows.map(r=>`<div class="ta-line ${r.rank<=3?'ta-top-'+r.rank:''} ${r.id==='self'?'ta-own':''}" role="row"><span role="cell" class="ta-pos">${r.rank}</span><span role="cell" class="ta-name">${esc(r.name)}${r.id==='self'?' <small>Moi</small>':''}</span><strong role="cell" class="ta-time">${lapLabel(r.ms)}</strong><span role="cell" class="ta-gap">${r.rank===1?'—':gap(r.gap)}</span></div>`).join('')}</div>`;}
export function renderTimeAttack(){
  if(!state.timeAttackPreview)return false;
  reset();state.page='time-attack';state.currentEventId=null;state.editingEvent=null;state.registrationOpen.clear();
  const historical=view==='archive', self=entries.find(e=>e.id==='self'), c=historical?(archives.find(a=>a.month===archiveMonth)||archives[0]):combo,rows=rankLaps(historical?c.entries:entries);
  app.innerHTML=`<section class="ta-page"><div class="page-head ta-heading"><h1 class="page-title">TIME ATTACK <span>TDZ</span></h1><div class="event-filter ta-tabs" role="group" aria-label="Période"><button class="event-filter-button" type="button" data-ta-view="current" aria-pressed="${!historical}">Défi du mois</button><button class="event-filter-button" type="button" data-ta-view="archive" aria-pressed="${historical}">Archives</button></div></div><p class="ta-preview-note">Aperçu dev · données d’exemple anonymisées · aucun chrono réel ni annonce Discord</p>${historical?`<label class="ta-archive-picker">Mois archivé <select data-ta-archive>${archives.map(a=>`<option value="${esc(a.month)}" ${a.month===archiveMonth?'selected':''}>${esc(monthLabel(a.month))} · ${esc(a.circuit)}</option>`).join('')}</select></label>`:''}<div class="ta-layout"><div class="ta-main"><article class="ta-hero tdz-event-artwork sim-${esc(c.sim)} ${c.photo?'ta-has-photo':''}"><div class="ta-art" ${c.photo?'':'aria-hidden="true"'}>${c.photo?'<img class="ta-photo" src="'+esc(c.photo)+'" alt="Photo du combo">':artwork()}</div><div class="ta-hero-copy">${c.photo?academy():''}<div class="ta-kicker"><span class="event-sim-badge sim-${esc(c.sim)}">${esc(simLabel(c.sim))}</span><span>${esc(monthLabel(c.month))}</span></div><h2>${esc(c.circuit)}</h2><p class="ta-car">${esc(c.car)}</p><div class="ta-meta"><span>1er – ${monthDays(c.month)} ${esc(monthLabel(c.month).split(' ')[0])}</span><span>${c.dlc?'DLC nécessaire':'Sans DLC'}</span><span>${rows.length} pilote${rows.length!==1?'s':''}</span></div>${historical?'<div class="ta-deadline">Défi terminé · lecture seule</div>':`<div class="ta-deadline"><strong>${esc(countdownLabel(c.month))}</strong><span>${esc(monthLabel(c.month))}</span></div>`}${c.description?`<p class="ta-intro">${esc(c.description)}</p>`:''}${historical?'':`<button type="button" class="primary-button ta-submit" data-ta-open aria-expanded="${openForm}">${openForm?'Fermer':self?'Améliorer mon chrono':'Ajouter mon chrono'}</button>`}</div></article>${openForm&&!historical?`<form class="ta-entry" data-ta-form="lap"><label for="ta-lap">Ton meilleur tour <small>Chiffres uniquement · 121500 → 1:21.500</small></label><div class="ta-entry-row"><input id="ta-lap" name="lap" placeholder="1:21.500" inputmode="numeric" autocomplete="off" required value="${entries.find(e=>e.id==='self')?lapLabel(entries.find(e=>e.id==='self').ms):''}"><button class="primary-button" type="submit">Enregistrer</button></div></form>`:''}${message?`<p class="ta-message" role="status">${esc(message)}</p>`:''}<details class="ta-how"><summary>Comment participer ?</summary><p>Prends la voiture et le circuit du mois, roule quand tu veux, puis ajoute ton meilleur chrono. Tu peux l’améliorer autant de fois que tu le souhaites. Le tout dans la bonne humeur !</p></details></div><section class="ta-board"><div class="ta-board-head"><h2>${historical?'Classement de '+esc(monthLabel(c.month)):'Classement du mois'}</h2><span class="ta-board-meta">${rows.length} pilotes</span></div>${rows.length?renderTable(rows):'<p class="ta-muted ta-empty">Pas encore de chrono. À toi de jouer !</p>'}</section></div>${canManageTimeAttack()&&!historical?renderManage():''}</section>`;
  notifyRender();return true;
}
app.addEventListener('click',event=>{if(state.page!=='time-attack'||!state.timeAttackPreview)return;const target=event.target.closest('[data-ta-view],[data-ta-open],[data-ta-remove-photo]');if(!target)return;if(target.hasAttribute('data-ta-view')){view=target.dataset.taView;openForm=false;message='';}else if(target.hasAttribute('data-ta-open')){openForm=!openForm;message='';}else if(target.hasAttribute('data-ta-remove-photo')){if(photoUrl)URL.revokeObjectURL(photoUrl);photoUrl='';combo.photo='';openManage=true;}renderTimeAttack();if(openForm){const field=app.querySelector('#ta-lap');field?.focus();field?.select();}});
// Preserve the digit-relative caret when inserting/removing separators.
app.addEventListener('input',event=>{
  const field=event.target;
  if(field.id!=='ta-lap'||state.page!=='time-attack')return;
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
  if(field.id!=='ta-lap'||state.page!=='time-attack'||field.selectionStart!==field.selectionEnd)return;
  const pos=field.selectionStart;
  if(event.key==='Backspace'&&pos>0&&/[:.]/.test(field.value[pos-1]))field.setSelectionRange(pos-1,pos-1);
  if(event.key==='Delete'&&/[:.]/.test(field.value[pos]||''))field.setSelectionRange(pos+1,pos+1);
});
app.addEventListener('change',event=>{if(state.page==='time-attack'&&event.target.matches?.('[data-ta-archive]')){archiveMonth=event.target.value;renderTimeAttack();}});
app.addEventListener('toggle',event=>{if(event.target.matches?.('.ta-manage'))openManage=event.target.open;},true);
app.addEventListener('submit',event=>{const form=event.target;if(!form.matches?.('[data-ta-form]')||state.page!=='time-attack'||!state.timeAttackPreview)return;event.preventDefault();const data=new FormData(form);if(form.dataset.taForm==='lap'){const ms=parseLap(data.get('lap'));if(ms===null){const field=form.elements.lap;field.setCustomValidity('Entre les minutes, les secondes (00 à 59) et les trois millièmes. Exemple : 121500.');field.reportValidity();return;}const old=entries.find(e=>e.id==='self');if(old&&old.ms<=ms){message='Ton meilleur chrono est conservé !';}else{entries=entries.filter(e=>e.id!=='self');entries.push({id:'self',name:state.user?.name||'Mon pilote',ms});message=old?'Chrono amélioré ! '+lapLabel(ms)+' (−'+((old.ms-ms)/1000).toFixed(3)+' s)':'Chrono ajouté à l’aperçu !';}openForm=false;}else if(form.dataset.taForm==='manage'&&canManageTimeAttack()){const month=String(data.get('month')),car=String(data.get('car')).trim(),circuit=String(data.get('circuit')).trim();if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)||!car||!circuit){message='Renseigne le mois, la voiture et le circuit.';renderTimeAttack();return;}const photo=data.get('photo');if(photo?.size){if(photo.size>8*1024*1024||!['image/jpeg','image/png','image/webp'].includes(photo.type)){message='Choisis une image PNG, JPG ou WebP de moins de 8 Mo.';renderTimeAttack();return;}if(photoUrl)URL.revokeObjectURL(photoUrl);photoUrl=URL.createObjectURL(photo);}combo={month,sim:String(data.get('sim')),car,circuit,dlc:data.has('dlc'),description:String(data.get('description')).trim(),photo:photoUrl};entries=[];message='Aperçu du nouveau combo (non publié).';openManage=true;}renderTimeAttack();});
