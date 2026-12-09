import {api} from './api-client.mjs';
import {esc,state} from './core.mjs';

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
export async function mountEventReview(panel,eventId,{refresh=false}={}) {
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
  panel.innerHTML=(data.average!=null?`<p class="event-review-average"><span aria-hidden="true">★</span> <strong>${Number(data.average).toFixed(1).replace('.',',')}/5</strong> · ${data.count} avis</p>`:'');
  if(data.archived)panel.insertAdjacentHTML('beforeend','<p>Discussion archivée. Seules les statistiques anonymes sont conservées.</p>');
  // After a change, the panel is drawn again; the outcome is said below it, also when the read failed.
  const after=async(method)=>{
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
    mountThreads(panel,path,data);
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
  mountThreads(panel,path,data);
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

// The Avis page of an event: « Course » (the pilots) and « 📺 Stream » (everyone but the streamer), never mixed.
// A pilot lands on the race, a viewer on the stream.
export async function mountReviewPage(root,eventId,{course,stream,focus=false}){
  const racePanel=root.querySelector('#event-reviews'), livePanel=root.querySelector('#stream-reviews'), tabs=root.querySelector('.review-tabs');
  const [race,live]=await Promise.all([course?api(coursePath(eventId)).catch(()=>null):null,stream?api(streamPath(eventId)).catch(()=>null):null]);
  if(!racePanel?.isConnected)return;
  const raceOk=readable(race), liveOk=!!live?.available;
  if(!raceOk&&!liveOk){racePanel.innerHTML='<p>Les avis ne sont pas disponibles pour cet événement.</p>';return;}
  const show=kind=>{
    racePanel.hidden=kind!=='course';livePanel.hidden=kind!=='stream';
    tabs.querySelectorAll('[data-review-tab]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.reviewTab===kind)));
  };
  if(raceOk&&liveOk){
    const label=(name,data)=>esc(name)+(data.count?' <small>'+esc([stars(data),data.count].filter(Boolean).join(' · '))+'</small>':'');
    tabs.innerHTML='<button type="button" class="secondary-button" data-review-tab="course">'+label('Course',race)+'</button><button type="button" class="secondary-button" data-review-tab="stream">'+label('📺 Stream',live)+'</button>';
    tabs.hidden=false;
    tabs.querySelectorAll('[data-review-tab]').forEach(button=>button.onclick=()=>show(button.dataset.reviewTab));
  }
  const first=liveOk&&(!raceOk||!(race.canVote||race.own))?'stream':'course';
  if(raceOk)void mountEventReview(racePanel,eventId);else racePanel.replaceChildren();
  if(liveOk)void mountStreamReview(livePanel,eventId);
  show(first);
  if(focus){const panel=first==='stream'?livePanel:racePanel;panel.tabIndex=-1;panel.focus({preventScroll:true});}
}

// « Avis sur le stream »: a mark and a comment, no replies. Comments first, then the marks alone.
export async function mountStreamReview(panel,eventId){
  const path=streamPath(eventId);
  let data;
  try{data=await api(path);}catch{panel.replaceChildren();return;}
  if(!panel.isConnected)return;
  panel.replaceChildren();
  if(!data.available){panel.innerHTML='<p>Les avis sur ce stream sont clos.</p>';return;}
  if(data.average!=null)panel.insertAdjacentHTML('beforeend',`<p class="event-review-average"><span aria-hidden="true">★</span> <strong>${Number(data.average).toFixed(1).replace('.',',')}/5</strong> · ${data.count} avis</p>`);
  const after=async message=>{await mountStreamReview(panel,eventId);if(panel.isConnected){const note=document.createElement('p');note.setAttribute('role','status');note.textContent=message;panel.append(note);}};
  if(data.streamer)panel.insertAdjacentHTML('beforeend','<p>C’est ton stream : tu ne le notes pas.</p>');
  else if(!data.canVote&&data.own)panel.insertAdjacentHTML('beforeend',`<p>Ton avis : ${formatRating(data.own.rating)}/5</p>`);
  if(data.canVote){
    panel.insertAdjacentHTML('beforeend',`<form class="event-review-form"><fieldset><legend>Comment as-tu trouvé le stream ?</legend>
      <div class="event-review-picker">
        <p class="event-review-score"><strong data-rating-value></strong><span> / 5</span></p>
        <div class="event-review-stars" aria-hidden="true">${[1,2,3,4,5].map(starMarkup).join('')}</div>
        <input type="range" name="rating" min="0.5" max="5" step="0.5" value="0.5" aria-label="Note sur 5 étoiles">
        <div class="event-review-scale"><span>Insatisfait</span><span>Excellent</span></div>
      </div></fieldset>
      <label>Commentaire (facultatif)<textarea name="comment" maxlength="1000" rows="3" placeholder="L’ambiance, les explications, l’image…">${esc(data.own?.comment||'')}</textarea></label>
      <small class="event-review-visibility">Ton avis est visible avec ton pseudo par la communauté.</small>
      <div class="event-review-actions"><button class="primary-button" type="submit">${data.own?'Modifier mon avis':'Publier mon avis'}</button>${data.own?'<button class="secondary-button" type="button" data-delete-review>Supprimer mon avis</button>':''}<span role="status"></span></div></form>`);
    const form=panel.querySelector('form'),status=form.querySelector('[role=status]');
    const picker=bindRatingPicker(form,data.own?.rating??null);
    form.addEventListener('input',()=>{form.dataset.reviewDirty='true';});
    const save=async method=>{
      form.dataset.reviewPending='true';
      const buttons=[...form.querySelectorAll('button')];buttons.forEach(b=>b.disabled=true);status.textContent='';
      try{await api(path,method,method==='PUT'?{rating:Number(form.elements.rating.value),comment:form.elements.comment.value}:undefined);}
      catch(error){status.textContent=error.message;delete form.dataset.reviewPending;buttons.forEach(b=>b.disabled=b.type==='submit'&&!picker.chosen());return;}
      await after(done[method]);
    };
    form.addEventListener('submit',e=>{e.preventDefault();if(picker.chosen())void save('PUT');});
    form.querySelector('[data-delete-review]')?.addEventListener('click',()=>{if(confirm('Supprimer ton avis ?'))void save('DELETE');});
  }
  const section=document.createElement('section');section.className='event-review-threads';
  section.innerHTML='<h3>Avis sur le stream</h3><div class="event-review-thread-list"></div>';
  panel.append(section);
  const list=section.lastElementChild;
  const date=value=>new Intl.DateTimeFormat('fr-FR',{dateStyle:'short',timeStyle:'short'}).format(new Date(value));
  async function load(offset=0){
    if(!offset)list.textContent='Chargement…';
    try{
      const page=await api(path+'/list?offset='+offset);
      if(!list.isConnected)return;
      if(!offset)list.replaceChildren();
      list.querySelector('[data-more]')?.remove();
      if(!offset&&!page.reviews.length)list.textContent='Aucun avis pour le moment.';
      for(const review of page.reviews){
        const article=document.createElement('article');article.className='event-review-thread';
        article.innerHTML='<div class="event-review-thread-head"><strong>'+esc(review.author)+(review.pilot?' <span class="review-pilot-tag">pilote</span>':'')+'</strong><span class="event-review-thread-rating">★ '+formatRating(review.rating)+'/5</span></div><small>'+esc(date(review.createdAt))+'</small>'+(review.comment?'<p>'+esc(review.comment)+'</p>':'');
        if(review.canDelete&&!review.mine){
          const remove=document.createElement('button');remove.type='button';remove.className='link-button';remove.textContent='Supprimer';
          remove.onclick=async()=>{if(!confirm('Supprimer cet avis ?'))return;remove.disabled=true;try{await api(path+'/'+encodeURIComponent(review.key),'DELETE');article.remove();}catch(error){remove.disabled=false;alert(error.message);}};
          const actions=document.createElement('div');actions.className='event-review-actions';actions.append(remove);article.append(actions);
        }
        list.append(article);
      }
      if(page.more){const more=document.createElement('button');more.type='button';more.className='link-button';more.dataset.more='';more.textContent='Voir plus';more.onclick=()=>load(offset+20);list.append(more);}
    }catch(error){if(list.isConnected&&!offset)list.textContent=error.message;}
  }
  void load();
}

function mountThreads(panel,path,data){
  if(!data.canReadThreads)return;
  const scope=threadScope(path,data);
  if(threadCache?.scope!==scope)threadCache={scope,path,pages:new Map(),mode:'comments',offset:0};
  const cache=threadCache;
  const section=document.createElement('section');section.className='event-review-threads';
  // Comments first; the ratings without a comment come on request, below them.
  section.innerHTML='<h3>Commentaires</h3>'+(data.replyClosed?'<p>Les réponses sont closes.</p>':'')+'<div class="event-review-thread-list"></div>';
  panel.append(section);
  const list=section.lastElementChild;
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
        row.innerHTML='<strong>'+esc(reply.author)+'</strong><small>'+esc(date(reply.createdAt))+'</small><p>'+esc(reply.comment)+'</p>';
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
  async function load(offset=0){
    const token=++readToken;cache.offset=offset;
    section.firstElementChild.textContent=mode==='ratings'?'Notes sans commentaire':'Commentaires';
    const key=mode+':'+offset;
    list.textContent='Chargement…';
    try{
      if(!cache.pages.has(key))cache.pages.set(key,api(path+'/threads?mode='+mode+'&offset='+offset));
      const page=await cache.pages.get(key);
      if(token!==readToken||!list.isConnected)return;
      list.replaceChildren();
      if(!page.reviews.length)list.textContent=mode==='comments'?'Aucun commentaire pour le moment.':'Aucune note seule.';
      for(const review of page.reviews){
        const article=document.createElement('article');article.className='event-review-thread';
        article.innerHTML='<div class="event-review-thread-head"><strong>'+esc(review.author)+'</strong><span class="event-review-thread-rating">★ '+formatRating(review.rating)+'/5</span></div><small>'+esc(date(review.createdAt))+'</small>'+(review.comment?'<p>'+esc(review.comment)+'</p>':'<p>Aucun commentaire.</p>');
        const buttons=document.createElement('div');buttons.className='event-review-actions';article.append(buttons);
        if(review.comment)heart(buttons,path+'/'+encodeURIComponent(review.key)+'/heart',review);
        if(review.comment&&(review.replyCount||data.canReply)){
          const replies=document.createElement('details');replies.className='event-review-replies';
          replies.innerHTML='<summary>'+(review.replyCount?review.replyCount+' réponse'+(review.replyCount===1?'':'s')+(data.canReply?' · Répondre':''):'Répondre')+'</summary><div></div>';article.append(replies);
          replies.addEventListener('toggle',()=>{if(replies.open)void showReplies(replies.lastElementChild,review);});
        }
        if(review.mine||review.canModerate)buttons.append(action('Supprimer le commentaire et ses réponses',e=>{if(confirm('Supprimer le commentaire et ses réponses ? La note est conservée.'))void mutate(path+'/'+encodeURIComponent(review.key)+'/comment','DELETE',undefined,()=>load(offset),e.currentTarget);}));
        list.append(article);
      }
      if(offset)list.append(action('Avis précédents',()=>load(Math.max(0,offset-20))));
      if(page.more)list.append(action('Avis suivants',()=>load(offset+20)));
      else if(mode==='comments'&&data.count>offset+page.reviews.length)list.append(action('Voir les notes sans commentaire',()=>{mode=cache.mode='ratings';void load();}));
      else if(mode==='ratings')list.append(action('Revenir aux commentaires',()=>{mode=cache.mode='comments';void load();}));
    }catch(error){cache.pages.delete(key);if(token===readToken&&list.isConnected)list.textContent=error.message;}
  }
  void load(cache.offset);
}
