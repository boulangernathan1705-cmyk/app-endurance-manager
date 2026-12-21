// A stream is a free-form community event. The native card also serves as its live preview.
import {formSheet} from './event-form-shell.mjs';
import {parisToday} from './event-departure-fields.mjs';
import {state,esc,notifyRender} from './core.mjs';
import {fold} from './solo-form-fields.mjs';
import {lastLike,saveEvent} from './plan-data.mjs';
import {longDay} from './plan-page.mjs';
import {planActions,planError} from './plan-sheets.mjs';
import {streamEventCard} from './home-view.mjs';
import {streamDetails,isStream,isStreamLogo,STREAM_LOGO_MAX_LENGTH,STREAM_LOGO_MAX_FILE_SIZE} from '../../shared/stream.mjs';

const STEPS=['Le stream','Le rendez-vous','Aperçu'],LAST=STEPS.length;

// Prepared in the planning: one page, what rarely changes folded. A published stream changes step by step.
export function renderStreamForm(event=null,{date=''}={}){
  const page=!event||Boolean(event.draft);
  const last=event?null:lastLike('','stream'),details=event?streamDetails(event):{...streamDetails({details:last?.details}),streamTime:last?.details.streamTime||'20:00',streamEnd:last?last.details.streamEnd||'':'23:30',isRace:false,raceTime:'',activity:''};
  const departure=event?.departures?.[0]||{date},streamer=details.streamerName||(event?'':state.user?.name||''),url=details.streamUrl||(event?'':state.communityStreamUrl||'');
  const title=`<label class="form-label">Titre<input name="eventName" maxlength="100" value="${esc(event?.name||'')}" placeholder="Le programme de ta soirée" required></label>`;
  const identity=`<label class="form-label">Nom du streamer <small>(facultatif)</small><input name="streamerName" maxlength="60" value="${esc(streamer)}" placeholder="Ton pseudo"></label>
    <label class="form-label">Lien du stream <small>(facultatif)</small><input name="streamUrl" maxlength="200" value="${esc(url)}" placeholder="Twitch, YouTube ou Kick"></label>
    <div class="stream-logo-upload"><div class="stream-logo-preview" data-stream-logo-preview></div><div><strong>Ton logo, ton identité</strong><p class="creation-help">Importe le visuel de ton choix. Il conserve ses proportions.</p><label class="secondary-button stream-logo-pick">Importer un logo<input type="file" name="streamLogoFile" accept="image/png,image/jpeg,image/webp" data-stream-logo-file></label><button type="button" class="link-button" data-stream-logo-remove>Retirer</button><small>PNG, JPG ou WebP · 5 Mo max</small></div></div>
    <input type="hidden" name="logoUrl" value="${esc(details.logoUrl)}"><p class="stream-logo-status" data-stream-logo-status role="status"></p>`;
  const when=`<div class="solo-form-row"><label class="form-label">Jour<input name="streamDate" type="date" value="${esc(departure.date||'')}" ${event?'':`min="${parisToday()}"`} required data-date-picker></label><label class="form-label">Début du stream<input name="streamTime" type="time" value="${esc(details.streamTime)}"></label><label class="form-label">Fin <small>(facultatif)</small><input name="streamEnd" type="time" value="${esc(details.streamEnd)}"></label></div>
    <p class="creation-help" data-stream-duplicate hidden></p>
    <label class="sim-option stream-race-toggle" ${details.isRace?'':'hidden'}><input type="checkbox" name="streamRace" ${details.isRace?'checked':''}><span>🏁 Je diffuse une course</span></label>
    <div class="stream-race" ${details.isRace?'':'hidden'}><label class="form-label">Départ de la course<input name="raceTime" type="time" value="${esc(details.raceTime)}"></label></div>`;
  const about=`<label class="form-label">Jeu ou activité <small>(facultatif)</small><input name="activity" maxlength="100" value="${esc(details.activity)}" placeholder="Ex. Automobilista 2, rallye, discussion…"></label>
    <label class="form-label">Description <small>(facultatif)</small><textarea name="description" maxlength="1200" rows="4" placeholder="Présente ton programme, l’ambiance ou les infos à partager…">${esc(details.description)}</textarea></label>`;
  const body=formSheet(page?null:event,page?`Stream · ${longDay(departure.date)}`:'Modifier le stream',page?'planning':'create-event');
  state.editingEvent=event?structuredClone(event):null;
  if(page)body.innerHTML=`<form class="form-panel event-creation stream-event-form plan-sheet plan-event" data-kind="stream-event" data-step="${LAST}" novalidate><p class="plan-error" role="alert" data-plan-error hidden></p>
    <div class="stream-form-preview" data-stream-card-preview inert></div>${title}${when}
    <div class="plan-folds">${fold('about',about)}${fold('identity',identity)}</div>${planActions(event)}</form>`;
  else{
    const step=(n,content)=>`<section class="creation-card stream-form-step" data-stream-step-pane="${n}" ${n===LAST?'':'hidden'}>${content}</section>`;
    body.innerHTML=`<form class="form-panel event-creation stream-event-form" data-kind="stream-event" data-step="${LAST}">
    <div class="registration-progress" aria-hidden="true" data-stream-progress>${STEPS.map(()=>'<span class="done"></span>').join('')}</div>
    <p class="registration-step-label" data-stream-step-label>Étape ${LAST} sur ${LAST} · ${STEPS[LAST-1]}</p>
    ${step(1,title+identity)}${step(2,`${when}<p class="creation-help">Heures de Paris : indique l’heure du stream ou, pour une course, celle du départ.</p>${about}`)}
    ${step(3,`<p class="creation-help">Voici ta carte sur le site. Reviens en arrière pour changer quelque chose.</p><div class="stream-form-preview" data-stream-card-preview></div>`)}
    <div class="creation-actions registration-step-nav"><button type="button" class="secondary-button registration-back" data-stream-step="back">Retour</button><button type="button" class="primary-button registration-next" data-stream-step="next" hidden>Continuer</button><button type="submit" class="primary-button registration-next stream-button" data-stream-submit>ENREGISTRER</button></div></form>`;
  }
  const form=body.querySelector('form');
  if(page){
    const say=(name,text,small)=>{const box=form.querySelector(`[data-plan-fold="${name}"] summary`);box.querySelector('strong').textContent=text;box.querySelector('small').textContent=small;};
    say('about','Jeu, description','Facultatif');say('identity',streamer||'Nom du streamer','Nom, lien, logo');
  }
  updatePreview(form);
  notifyRender();
}
export function streamFormData(form){
  const value=name=>form.elements[name].value.trim(),isRace=form.elements.streamRace.checked;
  const details={streamerName:value('streamerName'),logoUrl:value('logoUrl'),activity:value('activity'),description:value('description'),isRace,
    streamTime:value('streamTime'),streamEnd:value('streamEnd'),raceTime:isRace?value('raceTime'):'',streamUrl:value('streamUrl')};
  // A streamed Daily or championship round keeps its race (and so its entries) through an edit.
  const join=state.editingEvent?.details?.join;if(join)details.join=join;
  const time=[details.streamTime,details.raceTime].filter(Boolean).sort()[0]||'';
  return {name:value('eventName'),format:'solo',sim:'stream',access:'open',rounds:[{circuit:'',durationMinutes:60,categories:[]}],categories:[],details,
    departures:[{id:state.editingEvent?.departures?.[0]?.id,date:value('streamDate'),time,tbd:false}]};
}
function updatePreview(form){
  const event=streamFormData(form),departure=event.departures[0];
  // The preview needs a date tile only; the server resolves the actual Paris start time on save.
  departure.startsAt=departure.date?Date.parse(`${departure.date}T12:00:00Z`):null;
  form.querySelector('[data-stream-card-preview]').innerHTML=streamEventCard(event,{preview:true});
  const panel=form.querySelector('[data-stream-logo-preview]');
  panel.innerHTML=form.querySelector('.is-stream').innerHTML;
  form.querySelector('[data-stream-logo-remove]').hidden=!event.details.logoUrl;
  // An event of that day already streamed (« En stream »): announcing it again would make two stream posters.
  const twin=departure.date&&state.events.find(item=>item.format==='solo'&&!isStream(item)&&item.id!==state.editingEvent?.id&&item.details?.streamTime&&(item.departures||[]).some(start=>Number.isFinite(Number(start.startsAt))&&new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris'}).format(Number(start.startsAt))===departure.date));
  const note=form.querySelector('[data-stream-duplicate]');note.hidden=!twin;note.textContent=twin?`« ${twin.name} » est déjà annoncé en stream ce jour-là.`:'';
}
function checkTimes(form){
  const time=form.elements.streamTime,missing=!time.value&&!(form.elements.streamRace.checked&&form.elements.raceTime.value);
  time.setCustomValidity(missing?(form.elements.streamRace.checked?'Indique l’heure du stream ou celle du départ.':'Indique l’heure du stream.'):'');
  return !missing;
}
// Compress locally to a bounded raster data URL; the existing event JSON stores it without a new upload endpoint.
async function importLogo(file){
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>STREAM_LOGO_MAX_FILE_SIZE)throw Error('Choisis une image PNG, JPG ou WebP de 5 Mo maximum.');
  let bitmap;
  try{bitmap=await createImageBitmap(file);}catch{throw Error('Cette image ne peut pas être lue. Choisis un autre fichier.');}
  try{
    if(bitmap.width*bitmap.height>40000000)throw Error('Cette image est trop grande. Choisis une version plus petite.');
    const canvas=document.createElement('canvas');
    for(const size of [256,192,128]){
      const scale=Math.min(1,size/bitmap.width,size/bitmap.height);
      canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
      for(const quality of [.85,.65,.45]){
        const logo=canvas.toDataURL('image/webp',quality);
        if(logo.length<=STREAM_LOGO_MAX_LENGTH&&isStreamLogo(logo))return logo;
      }
    }
    throw Error('Cette image reste trop lourde. Choisis une version plus simple.');
  }finally{bitmap.close();}
}
// Continuer checks the fields of the steps left behind; Retour never does.
function goToStep(form,target){
  const current=Number(form.dataset.step)||1,wanted=target==='back'?current-1:target==='next'?current+1:Number(target);
  if(wanted>current)for(let n=current;n<wanted;n++){
    const invalid=[...form.querySelectorAll(`[data-stream-step-pane="${n}"] input:not([type="file"])`)].find(field=>!field.checkValidity());
    if(invalid){invalid.reportValidity();return;}
    if(n===2&&!checkTimes(form)){form.elements.streamTime.reportValidity();return;}
  }
  showStep(form,Math.max(1,Math.min(LAST,wanted)));
}
function showStep(form,n){
  form.dataset.step=String(n);
  form.querySelectorAll('[data-stream-step-pane]').forEach(pane=>{pane.hidden=Number(pane.dataset.streamStepPane)!==n;});
  form.querySelectorAll('[data-stream-progress] span').forEach((bar,index)=>bar.classList.toggle('done',index<n));
  form.querySelector('[data-stream-step-label]').textContent=`Étape ${n} sur ${LAST} · ${STEPS[n-1]}`;
  form.querySelector('[data-stream-step="back"]').hidden=n===1;
  form.querySelector('[data-stream-step="next"]').hidden=n===LAST;
  form.querySelector('[data-stream-submit]').hidden=n!==LAST;
  form.scrollIntoView({block:'start',behavior:'auto'});
}

if(typeof document!=='undefined'){
  document.addEventListener('input',event=>{
    const form=event.target.closest?.('form[data-kind="stream-event"]');if(!form||event.target.type==='file')return;
    form.querySelector('.stream-race').hidden=!form.elements.streamRace.checked;
    checkTimes(form);updatePreview(form);
  });
  document.addEventListener('click',event=>{
    const step=event.target.closest?.('form[data-kind="stream-event"] [data-stream-step]');
    if(step){goToStep(step.closest('form'),step.dataset.streamStep);return;}
    const button=event.target.closest?.('[data-stream-logo-remove]'),form=button?.closest('form[data-kind="stream-event"]');if(!form)return;
    form.elements.logoUrl.value='';form.elements.streamLogoFile.value='';form.querySelector('[data-stream-logo-status]').textContent='Logo retiré.';updatePreview(form);
  });
  document.addEventListener('change',async event=>{
    const field=event.target,form=field.closest?.('form[data-kind="stream-event"]');if(!form)return;
    if(!field.matches('[data-stream-logo-file]')||!field.files?.[0])return;
    const status=form.querySelector('[data-stream-logo-status]'),submit=form.querySelector('[type="submit"]');
    field.disabled=true;submit.disabled=true;form.querySelector('[data-stream-logo-remove]').disabled=true;form.dataset.logoBusy='true';status.textContent='Préparation du logo…';
    try{form.elements.logoUrl.value=await importLogo(field.files[0]);status.textContent='Logo prêt.';updatePreview(form);}
    catch(error){status.textContent=error.message;}
    finally{field.value='';field.disabled=false;submit.disabled=false;form.querySelector('[data-stream-logo-remove]').disabled=false;delete form.dataset.logoBusy;}
  });
}
export async function submitStreamEvent(form){
  if(form.dataset.logoBusy)return;
  // Enter in a field of an earlier step goes on to the next step.
  if(Number(form.dataset.step)<LAST){goToStep(form,'next');return;}
  if(!checkTimes(form)){if(form.classList.contains('plan-sheet'))planError(form,form.elements.streamTime.validationMessage);else form.elements.streamTime.reportValidity();return;}
  if(!form.classList.contains('plan-sheet'))return saveEvent(streamFormData(form),'Stream modifié.');
  planError(form,'');
  if(!form.elements.eventName.value.trim())return planError(form,'Donne un titre à ton stream.');
  if(!form.elements.streamDate.value)return planError(form,'Choisis le jour du stream.');
  try{await saveEvent(streamFormData(form),'Stream modifié.');}catch(error){planError(form,error.message);}
}
