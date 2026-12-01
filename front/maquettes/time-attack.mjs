// Read-only visual prototype. Never call a mutation endpoint.
import {mainNavigation} from '../main-navigation.mjs';
import {rankLaps,lapLabel,formatLapInput,parseLap} from '../../shared/time-attack.mjs';
import {EVENT_SIMS} from '../../shared/catalog.mjs';

const app=document.getElementById('app'),nav=document.getElementById('navigation');
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const simName=id=>EVENT_SIMS.find(s=>s.id===id)?.name||({ac:'Assetto Corsa',acc:'Assetto Corsa Competizione',other:'Autre simulateur'}[id]||id);
const monthLabel=month=>new Intl.DateTimeFormat('fr-FR',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(month+'-01T12:00:00Z'));
const gap=ms=>ms===0?'—':'+'+(ms/1000).toFixed(3);
const count=n=>n+' pilote'+(n===1?'':'s');
const official='https://cdn.discordapp.com/icons/974662616112840746/fd1f0b09e2cde15452708f04e9661.png?size=256';
const q=new URLSearchParams(location.search);
let layout=q.get('layout')==='rows'?'rows':'columns',mobile=q.get('view')==='mobile',demo=false,session,data;
const read=async path=>{const r=await fetch(path,{credentials:'same-origin',cache:'no-store'});if(!r.ok)throw Error('Connexion au site de développement nécessaire.');return r.json();};
const demoEntries=[{id:'p1',name:'Pilote A',ms:80214},{id:'p2',name:'Pilote B',ms:80532},{id:'self',name:'Mon pilote',ms:80817},{id:'p4',name:'Pilote C',ms:81380},{id:'p5',name:'Pilote D',ms:82100}];
const previewRows=c=>rankLaps(demo?demoEntries.map(r=>({...r,ms:r.ms+(c.sim==='acrally'?180000:0)})):c.entries||[]);
const image=(src,label)=>'<button type="button" class="ta-gallery-thumb" data-image="'+esc(src)+'" aria-label="'+esc(label)+'"><img loading="lazy" src="'+esc(src)+'" alt="'+esc(label)+'"></button>';
function card(c){
 const rows=previewRows(c),me=rows.find(r=>r.id==='self'),photos=c.photos||[],key=esc(c.sim);
 const gallery=photos.length>1?'<div class="ta-gallery-grid">'+photos.slice(1).map((src,i)=>image(src,'Capture '+(i+2))).join('')+'</div>':'';
 const ranking=rows.length?'<div class="ta-table" role="table" aria-label="Classement '+esc(simName(c.sim))+'"><div class="ta-line ta-table-head" role="row"><span>Pos.</span><span>Pilote</span><span>Chrono</span><span>Écart P1</span></div>'+rows.map(r=>'<div class="ta-line '+(r.rank<=3?'ta-top-'+r.rank:'')+(r.id==='self'?' ta-own':'')+'" role="row"><span class="ta-pos">'+r.rank+'</span><span class="ta-name">'+esc(r.name)+(r.id==='self'?' <small>Moi</small>':'')+'</span><strong class="ta-time">'+lapLabel(r.ms)+'</strong><span class="ta-gap">'+gap(r.gap)+'</span></div>').join('')+'</div>':'<p class="mock-empty">Pas encore de chrono. À toi de jouer !</p>';
 const personal=me?'<div class="mock-personal"><span>Mon chrono <strong>'+lapLabel(me.ms)+'</strong></span><span>Position <strong>P'+me.rank+'</strong></span><span>Écart P1 <strong>'+gap(me.gap)+'</strong></span></div>':'';
 const rules=(c.conditions?'<p class="ta-intro"><strong>Conditions de roulage</strong><br>'+esc(c.conditions)+'</p>':'')+(c.description?'<p class="ta-intro">'+esc(c.description)+'</p>':'');
 return '<section class="mock-challenge"><div class="ta-main"><article class="ta-hero tdz-event-artwork sim-'+key+(photos.length?' ta-has-photo':'')+'"><div class="ta-art">'+(photos.length?'<button class="ta-cover" type="button" data-image="'+esc(photos[0])+'" aria-label="Agrandir la couverture"><img class="ta-photo" src="'+esc(photos[0])+'" alt="Photo du combo"></button>':'<div class="ta-mark"><strong>TIME ATTACK</strong></div>')+'</div><div class="ta-hero-copy"><div class="ta-kicker"><span class="mock-sim">'+(c.logo?'<img class="ta-sim-logo" src="'+esc(c.logo)+'" alt="">':'')+'<span class="event-sim-badge sim-'+key+'">'+esc(simName(c.sim))+'</span></span><span>'+esc(count(rows.length))+'</span></div><h2>'+esc(c.circuit)+'</h2><p class="ta-car">'+esc(c.car)+'</p><div class="ta-meta"><span>1er – '+new Date(Date.UTC(Number(c.month.slice(0,4)),Number(c.month.slice(5,7)),0)).getUTCDate()+' '+esc(monthLabel(c.month))+'</span><span>'+(c.dlc?'DLC nécessaire':'Sans DLC')+'</span></div>'+rules+gallery+personal+'<button type="button" class="primary-button ta-submit" data-entry="'+key+'">'+(me?'Améliorer mon chrono':'Ajouter mon chrono')+'</button></div></article><form class="ta-entry" data-demo-form="'+key+'" hidden><label>Ton meilleur tour <small>Chiffres uniquement · 121500 → 1:21.500</small></label><div class="ta-entry-row"><input name="lap" inputmode="numeric" required placeholder="1:21.500"><button class="primary-button" type="submit">Simuler</button></div><p class="ta-muted" data-demo-note></p></form></div><section class="ta-board"><div class="ta-board-head"><h2>Classement '+esc(simName(c.sim))+'</h2><span class="ta-board-meta">'+esc(count(rows.length))+'</span></div>'+ranking+'</section></section>';
}
function render(){
 const challenges=data.challenges||[],month=challenges[0]?.month;
 app.innerHTML='<section class="ta-page ta-maquette '+(mobile?'mock-view-mobile':'')+'"><div class="mock-controls"><span>Maquette isolée · aucune écriture · '+(demo?'chronos fictifs':'données de dev')+'</span><div class="mock-switch"><button type="button" class="secondary-button" data-layout="columns" aria-pressed="'+(layout==='columns')+'">A · Colonnes</button><button type="button" class="secondary-button" data-layout="rows" aria-pressed="'+(layout==='rows')+'">B · Lignes</button><button type="button" class="secondary-button" data-mobile aria-pressed="'+mobile+'">Vue mobile</button><button type="button" class="secondary-button" data-demo aria-pressed="'+demo+'">Simuler des chronos</button></div></div><div class="mock-heading"><div><h1 class="page-title">TIME ATTACK <span>TDZ</span></h1><span class="mock-month">'+esc(month?monthLabel(month):'Défis du mois')+'</span></div><div class="ta-academy"><img class="ta-community-logo" src="'+official+'" alt=""><span><b>TONDEUZ AGAZON</b><small>Driver Academy</small></span></div></div><div class="event-filter ta-tabs"><button type="button" class="event-filter-button" aria-pressed="true">Défis du mois</button><a class="event-filter-button" href="/lmu/#time-attack">Archives / gestion (site actuel)</a></div><div class="mock-grid" data-layout="'+layout+'">'+(challenges.length?challenges.map(card).join(''):'<p class="ta-muted">Aucun défi enregistré ce mois-ci.</p>')+'</div><details class="ta-how"><summary>Comment participer ?</summary><p>Prends la voiture et le circuit du défi, roule quand tu veux, puis ajoute ton meilleur chrono.</p></details><dialog class="ta-image-dialog"><button class="secondary-button" type="button" data-close>Fermer ×</button><img alt="Capture agrandie"></dialog></section>';
}
app.addEventListener('click',e=>{
 const button=e.target.closest('button');if(!button)return;
 if(button.dataset.layout){layout=button.dataset.layout;render();}
 else if(button.hasAttribute('data-mobile')){mobile=!mobile;render();}
 else if(button.hasAttribute('data-demo')){demo=!demo;render();}
 else if(button.dataset.image){const d=app.querySelector('dialog');d.querySelector('img').src=button.dataset.image;d.showModal();}
 else if(button.hasAttribute('data-close'))app.querySelector('dialog')?.close();
 else if(button.dataset.entry){const form=Array.from(app.querySelectorAll('[data-demo-form]')).find(f=>f.dataset.demoForm===button.dataset.entry);if(form){form.hidden=!form.hidden;if(!form.hidden)form.elements.lap.focus();}}
});
app.addEventListener('input',e=>{if(e.target.name==='lap')e.target.value=formatLapInput(e.target.value);});
app.addEventListener('submit',e=>{if(!e.target.matches('[data-demo-form]'))return;e.preventDefault();const ms=parseLap(e.target.elements.lap.value);e.target.querySelector('[data-demo-note]').textContent=ms===null?'Chrono invalide.':'Aperçu de la saisie : '+lapLabel(ms)+' — aucune donnée enregistrée.';});
async function start(){
 if(location.hostname!=='dev.endurance-manager.app'&&location.hostname!=='dev2.endurance-manager.app'&&!['localhost','127.0.0.1'].includes(location.hostname)){app.textContent='Maquette disponible uniquement en développement.';return;}
 try{
 session=await read('/api/session');
 if(session.access!=='member'||!session.timeAttackLive)throw Error('Connecte-toi au site de développement pour afficher les vrais combos.');
 nav.innerHTML='<div class="nav-sections">'+mainNavigation(session).map(n=>'<a class="nav-section-button '+esc(n.css)+'" href="'+esc(n.href)+'" '+(n.action==='time-attack'?'aria-current="page"':'')+'>'+esc(n.label)+'</a>').join('')+'</div>';
 document.getElementById('account-menu-root').textContent=session.user?.name||'Pilote';
 data=await read('/api/time-attack');render();
 }catch(error){app.innerHTML='<h1 class="page-title">Maquette Time Attack</h1><p>'+esc(error.message)+'</p><a class="primary-button" href="/lmu/#time-attack">Ouvrir le site de développement</a>';}
}
void start();
