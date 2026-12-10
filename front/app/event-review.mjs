import {api} from './api-client.mjs';
import {esc,state} from './core.mjs';
import {initials,roleStyle,roleTextStyle} from '../discord-display-identity.mjs';
function reviewIdentity(row,tag='') {
  const src=typeof row.avatarUrl==='string'&&/^https:\/\/cdn\.discordapp\.com\/avatars\/\d{15,22}\/(?:a_)?[a-f0-9]{32}\.png\?size=128$/i.test(row.avatarUrl)?row.avatarUrl:'';
  return '<span class="review-identity"><span class="review-avatar" aria-hidden="true"'+roleStyle(row)+'><span>'+esc(initials(row.author))+'</span>'+(src?'<img loading="lazy" decoding="async" src="'+esc(src)+'" alt="" referrerpolicy="no-referrer">':'')+'</span><strong'+roleTextStyle(row)+'>'+esc(row.author)+'</strong>'+tag+'</span>';
}
document.addEventListener('error',event=>{if(event.target.matches?.('.review-avatar img'))event.target.remove();},true);

const formatRating = value => Number(value).toLocaleString('fr-FR',{maximumFractionDigits:1});
const starPath = 'M16 2.5 20 11 29.5 12.4 22.7 19 24.3 28.3 16 24 7.7 28.3 9.3 19 2.5 12.4 12 11Z';
const starMarkup = n => `<span class="event-review-star" data-star="${n}" aria-hidden="true"><svg viewBox="0 0 32 32"><path d="${starPath}"/></svg><span class="event-review-star-fill"><svg viewBox="0 0 32 32"><path d="${starPath}"/></svg></span></span>`;

// A new review starts without a preset score: the pilot picks it (a preset would steer the vote).
export function bindRatingPicker(form, initial=null) {
  const slider=form.elements.rating, output=form.querySelector('[data-rating-value]');
  const stars=[...form.querySelectorAll('[data-star]')];
  const submit=form.querySelector('[type=submit]');
  let chosen=initial!=null;
  const sync=()=>{
    const value=chosen?Number(slider.value):0;
    output.textContent=chosen?formatRating(value):'–';
    slider.setAttribute('aria-valuetext',chosen?formatRating(value)+' sur 5 étoiles':'Aucune note choisie');
    stars.forEach((star,index)=>star.style.setProperty('--star-fill',Math.max(0,Math.min(1,value-index))*100+'%'));
    if(submit) submit.disabled=!chosen;
  };
  const pick=()=>{chosen=true;if(form.dataset)form.dataset.reviewDirty='true';sync();};
  slider.value=String(initial??0.5);
  slider.addEventListener('input',pick);
  slider.addEventListener('change',pick);
  stars.forEach((star,index)=>star.addEventListener('click',event=>{
    const rect=star.getBoundingClientRect();
    slider.value=String(index+(event.clientX-rect.left<rect.width/2?0.5:1));
    pick();
    slider.focus({preventScroll:true});
  }));
  sync();
  return {chosen:()=>chosen};
}

// One render per panel at a time: an older answer arriving late never overwrites a newer one.
const renders=new WeakMap();
// Keep thread pages only for the current race visit. The existing summary read
// still revalidates access on each render, but does not poll the full threads.
let threadCache=null;
const threadScope=(path,data)=>JSON.stringify([path,state.user?.id,state.community?.id,state.permissions,state.manager,data.count,data.average,data.replyClosed,data.discussionEndsAt]);
if(typeof document!=='undefined')document.addEventListener('endurance:render',e=>{
  if(e.detail?.page!=='event'||!threadCache?.path.endsWith('/'+encodeURIComponent(e.detail?.eventId)+'/review'))threadCache=null;
});
const done={PUT:'Ton avis a été enregistré.',DELETE:'Ton avis a été supprimé.'};

// Renders the panel. With refresh, a failed read is thrown to the caller (the action itself succeeded);
// otherwise the panel stays empty. Every outcome replaces the previous content: nothing stale stays on screen.
// With onDone (the Avis page), only the form is drawn: the page shows the marks and the comments itself.
export async function mountEventReview(panel,eventId,{refresh=false,onDone=null}={}) {
  const path='/api/events/'+encodeURIComponent(eventId)+'/review';
  if(refresh)threadCache=null;
  const token={};renders.set(panel,token);
  let data;
  try {data=await api(path);}
  catch(error) {if(renders.get(panel)===token){panel.replaceChildren();threadCache=null;}if(refresh)throw error;return;}
  if (!panel.isConnected || renders.get(panel)!==token) return;
  panel.replaceChildren();
  if(!data.canReadThreads)threadCache=null;
  if (!data.available) return;
  if (!data.canVote && !data.own && data.average==null && !data.canReadThreads && !data.archived) return;
  if(onDone)panel.replaceChildren();
  else panel.innerHTML=(data.average!=null?`<p class="event-review-average"><span aria-hidden="true">★</span> <strong>${Number(data.average).toFixed(1).replace('.',',')}/5</strong> · ${data.count} avis</p>`:'');
  if(data.archived&&!onDone)panel.insertAdjacentHTML('beforeend','<p>Discussion archivée. Seules les statistiques anonymes sont conservées.</p>');
  // After a change, the panel is drawn again; the outcome is said below it, also when the read failed.
  const after=async(method)=>{
    if(onDone)return onDone(method);
    let message=done[method];
    try {await mountEventReview(panel,eventId,{refresh:true});}
    catch {message+=' Actualise la page pour voir la mise à jour.';}
    if (panel.isConnected) {const note=document.createElement('p');note.setAttribute('role','status');note.textContent=message;panel.append(note);}
  };
  if (!data.canVote) {
    if(data.own) panel.insertAdjacentHTML('beforeend',`<p>Ton avis : ${formatRating(data.own.rating)}/5</p>${data.own.comment?`<p>${esc(data.own.comment)}</p>`:''}`);
    if(data.canDelete) {
      const button=document.createElement('button');button.type='button';button.className='secondary-button';button.textContent='Supprimer mon avis';
      const status=document.createElement('span');status.setAttribute('role','status');
      button.onclick=async()=>{
        if(!confirm('Supprimer ton avis et ses réponses ?'))return;
        button.disabled=true;button.dataset.reviewPending='true';status.textContent='';
        try{await api(path,'DELETE');}catch(error){status.textContent=error.message;button.disabled=false;delete button.dataset.reviewPending;return;}
        await after('DELETE');
      };
      panel.append(button,status);
    }
    if(!onDone)mountThreads(panel,path,data);
    return;
  }
  panel.insertAdjacentHTML('beforeend',`<form class="event-review-form"><fieldset><legend>Comment as-tu trouvé cet événement ?</legend>
    <div class="event-review-picker">
      <p class="event-review-score"><strong data-rating-value></strong><span> / 5</span></p>
      <div class="event-review-stars" aria-hidden="true">${[1,2,3,4,5].map(starMarkup).join('')}</div>
      <input type="range" name="rating" min="0.5" max="5" step="0.5" value="0.5" aria-label="Note sur 5 étoiles">
      <div class="event-review-scale"><span>Insatisfait</span><span>Excellent</span></div>
    </div></fieldset>
    <label>Commentaire (facultatif)<textarea name="comment" maxlength="1000" rows="3" placeholder="Une suggestion sur le format, la durée, l’organisation…">${esc(data.own?.comment||'')}</textarea></label>
    <small class="event-review-visibility">Ton avis est visible avec ton pseudo par la communauté pendant 90 jours après l’ouverture des avis.</small>
    ${data.own&&!data.own.public?'<small class="event-review-visibility">Ton ancien avis reste anonyme jusqu’à sa republication.</small>':''}
    <div class="event-review-actions"><button class="primary-button" type="submit">${data.own?.public?'Modifier mon avis':'Publier mon avis'}</button>${data.own?'<button class="secondary-button" type="button" data-delete-review>Supprimer mon avis</button>':''}<span role="status"></span></div></form>`);
  const form=panel.querySelector('form'), status=form.querySelector('[role=status]');
  const picker=bindRatingPicker(form,data.own?.rating??null);
  form.addEventListener('input',()=>{form.dataset.reviewDirty='true';});
  const save=async(method)=>{
    form.dataset.reviewPending='true';
    const buttons=[...form.querySelectorAll('button')]; buttons.forEach(b=>b.disabled=true);
    status.textContent='';
    try {
      await api(path,method,method==='PUT'?{rating:Number(form.elements.rating.value),comment:form.elements.comment.value,public:true}:undefined);
    } catch(error) {
      // The action failed: the form stays as typed, its buttons usable again.
      status.textContent=error.message;
      delete form.dataset.reviewPending;
      buttons.forEach(b=>b.disabled=b.type==='submit'&&!picker.chosen());
      return;
    }
    await after(method);
  };
  form.addEventListener('submit',e=>{e.preventDefault();if(picker.chosen())void save('PUT');});
  form.querySelector('[data-delete-review]')?.addEventListener('click',()=>{if(confirm('Supprimer ton avis et ses réponses ?'))void save('DELETE');});
  if(!onDone)mountThreads(panel,path,data);
}

// The race page's « Avis » button: shown once the summary says there is something to give or to read.
// The last answer is shown at once on a redraw of the same race, then read again.
let lastLink=null;
const showLink=(root,label)=>{const link=root.querySelector('[data-review-link]');if(link&&label){link.textContent=label;link.hidden=false;}};
const coursePath=eventId=>'/api/events/'+encodeURIComponent(eventId)+'/review';
const streamPath=eventId=>'/api/events/'+encodeURIComponent(eventId)+'/stream-review';
const readable=data=>!!data?.available&&!!(data.canVote||data.own||data.average!=null||data.canReadThreads||data.archived);
const stars=data=>data?.average!=null?'★ '+Number(data.average).toFixed(1).replace('.',','):'';
// The race page's « Avis » button: a race to rate first, then a stream to rate, then the marks.
export async function syncReviewLink(root,eventId,{course=true,stream=false}={}){
  if(lastLink?.eventId===eventId)showLink(root,lastLink.label);
  const [race,live]=await Promise.all([course?api(coursePath(eventId)).catch(()=>null):null,stream?api(streamPath(eventId)).catch(()=>null):null]);
  let label='';
  if(race?.available&&race.canVote&&!race.own)label='Donner mon avis';
  else if(live?.available&&live.canVote&&!live.own)label='Noter le stream';
  else if(race?.average!=null)label='Avis · '+stars(race);
  else if(readable(race)||live?.available)label='Avis';
  lastLink={eventId,label};
  const link=root.querySelector('[data-review-link]');
  if(link&&!label)link.hidden=true;
  showLink(root,label);
}

// The Avis page of an event: the marks stay apart at the top (« Course », « 📺 Stream »), one button
// opens each form, then every comment in one list, newest first, tagged « pilote » or « stream ».
export async function mountReviewPage(root,eventId,{course,stream,focus=false,message=''}){
  const panel=root.querySelector('#event-reviews');
  const token={};if(panel)renders.set(panel,token);
  const [race,live]=await Promise.all([course?api(coursePath(eventId)).catch(()=>null):null,stream?api(streamPath(eventId)).catch(()=>null):null]);
  if(!panel?.isConnected||renders.get(panel)!==token)return;
  const raceOk=readable(race), liveOk=!!live?.available;
  if(!raceOk&&!liveOk){panel.innerHTML='<p>Les avis ne sont pas disponibles pour cet événement.</p>';return;}
  const mark=(name,data)=>'<div class="review-mark"><span>'+name+'</span><p>'+(data.average!=null?'<strong><span aria-hidden="true">★</span> '+Number(data.average).toFixed(1).replace('.',',')+'</strong> · '+data.count+' avis':'Pas encore de note')+'</p></div>';
  const forms=[
    raceOk&&race.canVote?{kind:'course',label:race.own?'Modifier mon avis':'Donner mon avis',pending:!race.own}:null,
    liveOk&&live.canVote?{kind:'stream',label:live.own?'Modifier ma note du stream':'Noter le stream',pending:!live.own}:null,
  ].filter(Boolean);
  const primary=forms.find(form=>form.pending);
  panel.innerHTML='<div class="review-marks">'+(raceOk?mark('Course',race):'')+(liveOk?mark('📺 Stream',live):'')+'</div>'
    +(raceOk&&race.archived?'<p>Discussion archivée. Seules les statistiques anonymes sont conservées.</p>':'')
    +(liveOk&&!live.canVote&&live.own?'<p>Ta note du stream : '+formatRating(live.own.rating)+'/5</p>':'')
    +(forms.length?'<div class="event-review-actions review-buttons">'+forms.map(form=>'<button type="button" class="'+(form===primary?'primary-button':'secondary-button')+'" data-review-form="'+form.kind+'" aria-expanded="false">'+esc(form.label)+'</button>').join('')+'</div>':'')
    +'<div class="review-form-host"></div>';
  const host=panel.querySelector('.review-form-host');
  if(message){const note=document.createElement('p');note.setAttribute('role','status');note.textContent=message;host.before(note);}
  // After a change, the whole page is read again: the marks, the buttons and the list stay in step.
  const reload=method=>mountReviewPage(root,eventId,{course,stream,message:done[method]});
  const open=kind=>{
    const button=panel.querySelector('[data-review-form="'+kind+'"]'), shut=button?.getAttribute('aria-expanded')==='true';
    panel.querySelectorAll('[data-review-form]').forEach(b=>b.setAttribute('aria-expanded','false'));
    host.replaceChildren();
    if(shut)return;
    button?.setAttribute('aria-expanded','true');
    if(kind==='course')void mountEventReview(host,eventId,{onDone:reload});else mountStreamForm(host,streamPath(eventId),live,reload);
  };
  panel.querySelectorAll('[data-review-form]').forEach(button=>button.onclick=()=>open(button.dataset.reviewForm));
  if(primary&&!message)open(primary.kind);
  else if(raceOk&&!race.canVote&&race.own)void mountEventReview(host,eventId,{onDone:reload});
  mountThreads(panel,coursePath(eventId),raceOk?race:{},{
    stream:liveOk?{path:streamPath(eventId),data:live}:null,
    hint:raceOk&&!race.canReadThreads&&race.canVote?'Donne ton avis pour lire les commentaires des pilotes.':'',
  });
  if(focus){panel.tabIndex=-1;panel.focus({preventScroll:true});}
}

// The stream's form: a mark and a comment, no replies.
function mountStreamForm(host,path,data,onDone){
  host.insertAdjacentHTML('beforeend',`<form class="event-review-form"><fieldset><legend>Comment as-tu trouvé le stream ?</legend>
    <div class="event-review-picker">
      <p class="event-review-score"><strong data-rating-value></strong><span> / 5</span></p>
      <div class="event-review-stars" aria-hidden="true">${[1,2,3,4,5].map(starMarkup).join('')}</div>
      <input type="range" name="rating" min="0.5" max="5" step="0.5" value="0.5" aria-label="Note sur 5 étoiles">
      <div class="event-review-scale"><span>Insatisfait</span><span>Excellent</span></div>
    </div></fieldset>
    <label>Commentaire (facultatif)<textarea name="comment" maxlength="1000" rows="3" placeholder="L’ambiance, les explications, l’image…">${esc(data.own?.comment||'')}</textarea></label>
    <small class="event-review-visibility">Ton avis est visible avec ton pseudo par la communauté.</small>
    <div class="event-review-actions"><button class="primary-button" type="submit">${data.own?'Modifier mon avis':'Publier mon avis'}</button>${data.own?'<button class="secondary-button" type="button" data-delete-review>Supprimer mon avis</button>':''}<span role="status"></span></div></form>`);
  const form=host.querySelector('form'),status=form.querySelector('[role=status]');
  const picker=bindRatingPicker(form,data.own?.rating??null);
  form.addEventListener('input',()=>{form.dataset.reviewDirty='true';});
  const save=async method=>{
    form.dataset.reviewPending='true';
    const buttons=[...form.querySelectorAll('button')];buttons.forEach(b=>b.disabled=true);status.textContent='';
    try{await api(path,method,method==='PUT'?{rating:Number(form.elements.rating.value),comment:form.elements.comment.value}:undefined);}
    catch(error){status.textContent=error.message;delete form.dataset.reviewPending;buttons.forEach(b=>b.disabled=b.type==='submit'&&!picker.chosen());return;}
    await onDone(method);
  };
  form.addEventListener('submit',e=>{e.preventDefault();if(picker.chosen())void save('PUT');});
  form.querySelector('[data-delete-review]')?.addEventListener('click',()=>{if(confirm('Supprimer ton avis ?'))void save('DELETE');});
}

// The comments of the pilots and, on the Avis page, of the stream, in one list: newest first, then
// « Voir plus ». With both, filters « Tous / Pilotes / Stream » and a tag next to each name.
function mountThreads(panel,path,data,{stream=null,hint=''}={}){
  const courseOn=!!data.canReadThreads;
  if(!courseOn&&!stream){if(hint)panel.insertAdjacentHTML('beforeend','<p>'+esc(hint)+'</p>');return;}
  const scope=threadScope(path,data);
  if(threadCache?.scope!==scope)threadCache={scope,path,pages:new Map(),mode:'comments',filter:'all'};
  const cache=threadCache;
  const both=courseOn&&!!stream;
  let filter=both?cache.filter:courseOn?'course':'stream';
  const section=document.createElement('section');section.className='event-review-threads';
  // Comments first; the ratings without a comment come on request, below them.
  section.innerHTML='<h3>Commentaires</h3>'
    +(both?'<div class="after-race-filters review-filters" role="group" aria-label="Filtrer les commentaires">'+[['all','Tous'],['course','Pilotes'],['stream','Stream']].map(([key,label])=>'<button type="button" class="secondary-button" data-review-filter="'+key+'">'+label+'</button>').join('')+'</div>':'')
    +(hint?'<p>'+esc(hint)+'</p>':'')
    +(courseOn&&data.replyClosed?'<p data-reply-closed>Les réponses sont closes.</p>':'')
    +'<div class="event-review-thread-list"></div>';
  panel.append(section);
  const list=section.lastElementChild;
  const syncFilters=()=>{
    section.querySelectorAll('[data-review-filter]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.reviewFilter===filter)));
    const closed=section.querySelector('[data-reply-closed]');if(closed)closed.hidden=filter==='stream';
  };
  section.querySelectorAll('[data-review-filter]').forEach(button=>button.onclick=()=>{filter=cache.filter=button.dataset.reviewFilter;syncFilters();void load();});
  syncFilters();
  let mode=cache.mode,readToken=0;
  const date=value=>new Intl.DateTimeFormat('fr-FR',{dateStyle:'short',timeStyle:'short'}).format(new Date(value));
  const action=(label,run,cls='link-button')=>{const b=document.createElement('button');b.type='button';b.className=cls;b.textContent=label;b.onclick=run;return b;};
  async function mutate(url,method,body,refresh,button){
    if(button){button.disabled=true;button.dataset.reviewPending='true';}
    try{await api(url,method,body);cache.pages.clear();await refresh();}
    catch(error){alert(error.message);}
    finally{if(button){button.disabled=false;delete button.dataset.reviewPending;}}
  }
  // Update just the message controls; never remount a thread or lose a draft.
  function heart(host,url,item){
    const wrap=document.createElement('span');wrap.className='review-heart-controls';
    const toggle=action('',async()=>{
      toggle.disabled=true;toggle.dataset.reviewPending='true';status.textContent='';
      try{
        const result=await api(url,item.hearted?'DELETE':'PUT');
        item.hearted=result.hearted;item.heartCount=result.heartCount;
        names.hidden=true;names.replaceChildren();sync();
      }catch(error){status.textContent=error.message;}
      finally{delete toggle.dataset.reviewPending;sync();}
    },'review-heart-toggle');
    toggle.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/></svg><span></span>';
    const names=document.createElement('span');names.className='review-heart-names';names.hidden=true;
    const status=document.createElement('span');status.setAttribute('role','status');
    let read=0;
    async function showNames(offset=0){
      const token=++read;names.hidden=false;names.textContent='Chargement…';
      try{
        const result=await api(url+'?offset='+offset);
        if(token!==read||names.hidden)return;
        names.textContent=result.authors.join(', ')||'Aucune réaction';
        if(offset)names.append(action('Précédents',()=>showNames(Math.max(0,offset-20))));
        if(result.more)names.append(action('Suivants',()=>showNames(offset+20)));
      }catch(error){if(token===read&&!names.hidden)names.textContent=error.message;}
    }
    const people=action('Voir qui a réagi',()=>{if(names.hidden)void showNames();else{read++;names.hidden=true;}});
    function sync(){
      toggle.setAttribute('aria-pressed',String(!!item.hearted));
      toggle.setAttribute('aria-label',item.hearted?'Retirer mon cœur':'Ajouter un cœur');
      toggle.title=item.hearted?'Retirer mon cœur':'Ajouter un cœur';
      toggle.lastElementChild.textContent=String(item.heartCount||0);
      toggle.disabled=!!toggle.dataset.reviewPending||(!data.canReact&&!item.hearted);
      people.hidden=!item.heartCount;
    }
    sync();wrap.append(toggle,people,names,status);host.prepend(wrap);
  }
  function editor(host,url,method,refresh,{comment='',replyTo}={}){
    host.querySelector('form.event-review-reply-form')?.remove();
    const form=document.createElement('form');form.className='event-review-reply-form';
    form.innerHTML='<label>Ton message<textarea name="comment" maxlength="1000" rows="3" required></textarea></label><small>Ton pseudo est visible par la communauté.</small><div class="event-review-actions"><button class="primary-button" type="submit">Envoyer</button><button type="button" class="link-button" data-cancel>Annuler</button></div>';
    form.elements.comment.value=comment;host.append(form);form.elements.comment.focus();
    form.querySelector('[data-cancel]').onclick=()=>form.remove();
    form.onsubmit=e=>{e.preventDefault();void mutate(url,method,{comment:form.elements.comment.value,...(replyTo?{replyTo}:{})},refresh,form.querySelector('[type=submit]'));};
  }
  async function showReplies(host,review,offset=0){
    const url=path+'/'+encodeURIComponent(review.key)+'/replies';
    host.textContent='Chargement…';
    try{
      const page=await api(url+'?offset='+offset);
      host.replaceChildren();
      const reload=()=>showReplies(host,review,offset);
      for(const reply of page.replies){
        const row=document.createElement('article');row.className='event-review-reply';
        row.innerHTML=reviewIdentity(reply)+'<small>'+esc(date(reply.createdAt))+'</small><p>'+esc(reply.comment)+'</p>';
        const actions=document.createElement('div');actions.className='event-review-actions';row.append(actions);
        heart(actions,url+'/'+encodeURIComponent(reply.id)+'/heart',reply);
        if(data.canReply)actions.append(action('Répondre',()=>editor(row,url,'POST',reload,{replyTo:reply.id})));
        if(reply.mine&&!data.replyClosed)actions.append(action('Modifier',()=>editor(row,url+'/'+encodeURIComponent(reply.id),'PUT',reload,{comment:reply.comment})));
        if(reply.mine||reply.canModerate)actions.append(action('Supprimer',e=>{if(confirm('Supprimer ce message ?'))void mutate(url+'/'+encodeURIComponent(reply.id),'DELETE',undefined,reload,e.currentTarget);}));
        host.append(row);
      }
      if(!page.replies.length&&data.canReply)editor(host,url,'POST',reload);
      else if(!page.replies.length)host.textContent='Aucune réponse pour le moment.';
      else if(data.canReply)host.append(action('Répondre à cet avis',()=>editor(host,url,'POST',reload),'secondary-button'));
      if(offset)host.append(action('Réponses précédentes',()=>showReplies(host,review,Math.max(0,offset-20))));
      if(page.more)host.append(action('Réponses suivantes',()=>showReplies(host,review,offset+20)));
    }catch(error){host.textContent=error.message;}
  }
  const tag=kind=>both?' <span class="review-kind-tag review-kind-'+kind+'">'+(kind==='stream'?'stream':'pilote')+'</span>':'';
  const head=review=>'<div class="event-review-thread-head">'+reviewIdentity(review,tag(review.kind))+'<span class="event-review-thread-rating">★ '+formatRating(review.rating)+'/5</span></div><small>'+esc(date(review.createdAt))+'</small>';
  function courseArticle(review){
    const article=document.createElement('article');article.className='event-review-thread';
    article.innerHTML=head(review)+(review.comment?'<p>'+esc(review.comment)+'</p>':'<p>Aucun commentaire.</p>');
    const buttons=document.createElement('div');buttons.className='event-review-actions';article.append(buttons);
    if(review.comment)heart(buttons,path+'/'+encodeURIComponent(review.key)+'/heart',review);
    if(review.comment&&(review.replyCount||data.canReply)){
      const replies=document.createElement('details');replies.className='event-review-replies';
      replies.innerHTML='<summary>'+(review.replyCount?review.replyCount+' réponse'+(review.replyCount===1?'':'s')+(data.canReply?' · Répondre':''):'Répondre')+'</summary><div></div>';article.append(replies);
      replies.addEventListener('toggle',()=>{if(replies.open)void showReplies(replies.lastElementChild,review);});
    }
    if(review.mine||review.canModerate)buttons.append(action('Supprimer le commentaire et ses réponses',e=>{if(confirm('Supprimer le commentaire et ses réponses ? La note est conservée.'))void mutate(path+'/'+encodeURIComponent(review.key)+'/comment','DELETE',undefined,()=>load(),e.currentTarget);}));
    return article;
  }
  function streamArticle(review){
    const article=document.createElement('article');article.className='event-review-thread';
    article.innerHTML=head(review)+(review.comment?'<p>'+esc(review.comment)+'</p>':'');
    if(review.canDelete&&!review.mine){
      const remove=action('Supprimer',async()=>{if(!confirm('Supprimer cet avis ?'))return;remove.disabled=true;try{await api(stream.path+'/'+encodeURIComponent(review.key),'DELETE');article.remove();}catch(error){remove.disabled=false;alert(error.message);}});
      const actions=document.createElement('div');actions.className='event-review-actions';actions.append(remove);article.append(actions);
    }
    return article;
  }
  const fetchPage=(kind,offset)=>{
    if(kind==='stream')return api(stream.path+'/list?mode='+mode+'&offset='+offset);
    const key=mode+':'+offset;
    if(!cache.pages.has(key))cache.pages.set(key,api(path+'/threads?mode='+mode+'&offset='+offset).catch(error=>{cache.pages.delete(key);throw error;}));
    return cache.pages.get(key);
  };
  // Each source keeps its own place; a page merges what they return, newest first.
  let cursor={},shown=0;
  async function load(more=false){
    const token=++readToken;
    section.firstElementChild.textContent=mode==='ratings'?'Notes sans commentaire':'Commentaires';
    if(!more){
      cursor={};shown=0;
      if(courseOn&&filter!=='stream')cursor.course={offset:0,more:true};
      if(stream&&filter!=='course')cursor.stream={offset:0,more:true};
      list.textContent='Chargement…';
    }
    const kinds=Object.keys(cursor).filter(kind=>cursor[kind].more);
    try{
      const pages=await Promise.all(kinds.map(kind=>fetchPage(kind,cursor[kind].offset)));
      if(token!==readToken||!list.isConnected)return;
      if(more)list.querySelector('[data-more]')?.remove();else list.replaceChildren();
      const items=[];
      kinds.forEach((kind,index)=>{const page=pages[index];cursor[kind].offset+=page.reviews.length;cursor[kind].more=!!page.more;items.push(...page.reviews.map(review=>({...review,kind})));});
      items.sort((x,y)=>new Date(y.createdAt)-new Date(x.createdAt));
      for(const review of items)list.append(review.kind==='stream'?streamArticle(review):courseArticle(review));
      shown+=items.length;
      if(!shown)list.textContent=mode==='comments'?'Aucun commentaire pour le moment.':'Aucune note seule.';
      const total=(cursor.course?Number(data.count)||0:0)+(cursor.stream?Number(stream.data.count)||0:0);
      let next=null;
      if(Object.values(cursor).some(place=>place.more))next=action('Voir plus',()=>{next.disabled=true;void load(true);});
      else if(mode==='comments'&&total>shown)next=action('Voir les notes sans commentaire',()=>{mode=cache.mode='ratings';void load();});
      else if(mode==='ratings')next=action('Revenir aux commentaires',()=>{mode=cache.mode='comments';void load();});
      if(next){next.dataset.more='';list.append(next);}
    }catch(error){
      if(token!==readToken||!list.isConnected)return;
      if(more){const next=list.querySelector('[data-more]');if(next){next.disabled=false;next.textContent='Voir plus · '+error.message;}}
      else list.textContent=error.message;
    }
  }
  void load();
}
