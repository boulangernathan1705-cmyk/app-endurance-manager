// « Rendre officielle » (platform managers, Nathan 2026-12-16): the check against the official race (already on the
// site, or the iRacing calendar) before confirming, with a correction proposed for what differs (server/official-match.mjs).
import {api,esc} from './core.mjs';
import {durationLabel} from '../../shared/duration.mjs';

const LABELS={name:'Nom',durationMinutes:'Durée'};
const shown=(field,value)=>field==='durationMinutes'?durationLabel(Number(value)):String(value??'');
const day=new Intl.DateTimeFormat('fr-FR',{timeZone:'UTC',day:'numeric',month:'long'});
const start=new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',weekday:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
const dates=match=>match.dateStart?(match.dateEnd&&match.dateEnd!==match.dateStart?`${day.format(new Date(match.dateStart))} – ${day.format(new Date(match.dateEnd))}`:day.format(new Date(match.dateStart))):'';

// Resolves true once the race is official, false when cancelled.
export async function confirmMakeOfficial(event){
  const check=await api(`/api/races/${event.id}/official`);
  const {match,diffs=[],blocked=''}=check||{};
  const source=match?.source==='iracing'?'le calendrier iRacing':'l’officielle déjà sur le site';
  const rows=match?[
    ...diffs.map(diff=>`<label class="official-check-row is-diff"><input type="checkbox" name="apply" value="${esc(diff.field)}" checked><span>${esc(LABELS[diff.field]||diff.field)}</span><span><s>${esc(shown(diff.field,diff.current))}</s> → <strong>${esc(shown(diff.field,diff.expected))}</strong></span></label>`),
    ...(dates(match)?[`<div class="official-check-row"><span>Dates</span><span>${esc(dates(match))}</span></div>`]:[]),
    ...(match.starts?.length?[`<div class="official-check-row"><span>Départs</span><span>${esc(match.starts.map(at=>start.format(new Date(at))).join(' · '))}</span></div>`]:[])
  ].join(''):'';
  const found=match?`<p class="official-check-source">Ressemble à <strong>${esc(match.name)}</strong> (${esc(source)}).${diffs.length?' Coche ce qu’il faut corriger :':' Tout correspond.'}</p><div class="official-check-table">${rows}</div>${match.source==='site'&&!blocked?'<p class="official-check-note">La copie officielle, sans inscrit, est remplacée par cette course.</p>':''}`
    :'<p class="official-check-source">Aucune course officielle semblable trouvée (même circuit, mêmes jours).</p>';
  const overlay=document.createElement('div');
  overlay.className='community-intro-overlay';
  overlay.innerHTML=`<section class="community-intro official-check" role="dialog" aria-modal="true" aria-labelledby="official-check-title">
    <h2 id="official-check-title">Rendre officielle ?</h2>
    ${found}
    <ul class="official-check-facts"><li>Visible dans toutes les communautés, chaque pilote s’inscrit avec la sienne.</li><li>Les inscrits et les équipages restent dans leur communauté.</li><li>Seuls les gestionnaires pourront la modifier. Impossible de revenir en arrière.</li></ul>
    ${blocked?`<p class="official-check-blocked" role="alert">${esc(blocked)}</p>`:''}
    <div class="official-check-actions"><button type="button" class="secondary-button" data-official-cancel>Annuler</button>${blocked?'':`<button type="button" class="primary-button" data-official-confirm>${diffs.length?'Corriger et rendre officielle':'Rendre officielle'}</button>`}</div>
  </section>`;
  document.body.append(overlay);
  overlay.querySelector('[data-official-confirm],[data-official-cancel]')?.focus();
  return new Promise((resolve,reject)=>{
    const close=value=>{overlay.remove();resolve(value);};
    overlay.addEventListener('keydown',key=>{if(key.key==='Escape'){key.stopPropagation();close(false);}});
    overlay.addEventListener('click',async click=>{
      if(click.target===overlay||click.target.closest('[data-official-cancel]'))return close(false);
      const confirm=click.target.closest('[data-official-confirm]');
      if(!confirm)return;
      confirm.disabled=true;
      const apply=[...overlay.querySelectorAll('[name="apply"]:checked')].map(input=>input.value);
      try{await api(`/api/races/${event.id}/official`,'POST',{version:event.version,apply});overlay.remove();resolve(true);}
      catch(error){overlay.remove();reject(error);}
    });
  });
}
