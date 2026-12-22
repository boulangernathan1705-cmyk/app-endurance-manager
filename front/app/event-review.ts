import type {Row} from '../types.ts';
import {api} from './api-client.ts';
import {app,esc,state,notifyRender} from './core.ts';
import {scrollBehavior} from '../motion.ts';
import {initials,roleTextStyle,reviewAvatarUrl} from '../discord-display-identity.ts';
import {reviewMetrics,discussionIcon,chevronIcon,starIcon} from './review-summary.ts';
function reviewIdentity(row: Row,tag='') {
  const src=reviewAvatarUrl(row,state.user!);
  return '<span class="review-identity"><span class="review-avatar" aria-hidden="true"><span>'+esc(initials(row.author))+'</span>'+(src?'<img loading="lazy" decoding="async" src="'+esc(src)+'" alt="" referrerpolicy="no-referrer">':'')+'</span><strong'+roleTextStyle(row)+'>'+esc(row.author)+'</strong>'+tag+'</span>';
}
document.addEventListener('error',event=>{if(event.target!.matches?.('.review-avatar img'))event.target!.remove();},true);

const formatRating = (value: unknown) => Number(value).toLocaleString('fr-FR',{maximumFractionDigits:1});
const starPath = 'M16 2.5 20 11 29.5 12.4 22.7 19 24.3 28.3 16 24 7.7 28.3 9.3 19 2.5 12.4 12 11Z';
const starMarkup = (n: number) => `<span class="event-review-star" data-star="${n}" aria-hidden="true"><svg viewBox="0 0 32 32"><path d="${starPath}"/></svg><span class="event-review-star-fill"><svg viewBox="0 0 32 32"><path d="${starPath}"/></svg></span></span>`;

// A new review starts without a preset score: the pilot picks it (a preset would steer the vote).
export function bindRatingPicker(form: HTMLFormElement, initial=null) {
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
  stars.forEach((star,index)=>star.addEventListener('click',(event: PointerEvent)=>{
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
let threadCache: {scope: string; path: string; pages: Map<string, any>} | null=null;
const threadScope=(path: string,data: any)=>JSON.stringify([path,state.user?.id,state.community?.id,state.permissions,state.manager,data.count,data.average,data.replyClosed,data.discussionEndsAt]);
if(typeof document!=='undefined')document.addEventListener('endurance:render',e=>{
  if(inline&&!inline.panel.isConnected)inline=null;
  if(e.detail?.page!=='event'||!threadCache?.path.endsWith('/'+encodeURIComponent(e.detail?.eventId||'')+'/review'))threadCache=null;
});
const done: Record<string, string>={PUT:'Ta note a été enregistrée.',DELETE:'Ta note a été supprimée.'};

// Renders the panel. With refresh, a failed read is thrown to the caller (the action itself succeeded);
// otherwise the panel stays empty. Every outcome replaces the previous content: nothing stale stays on screen.
// With onDone (the Avis page), only the form is drawn: the page shows the marks and the comments itself.
export async function mountEventReview(panel: HTMLElement,eventId: string,{refresh=false,onDone,path='/api/events/'+encodeURIComponent(eventId)+'/review'}: {refresh?: boolean; onDone?: (method: string) => unknown; path?: string}={}) {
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
  const after=async(method: string)=>{
    if(onDone)return onDone(method);
    let message=done[method];
    try {await mountEventReview(panel,eventId,{refresh:true,path});}
    catch {message+=' Actualise la page pour voir la mise à jour.';}
    if (panel.isConnected) {const note=document.createElement('p');note.setAttribute('role','status');note.textContent=message;panel.append(note);}
  };
  if (!data.canVote) {
    if(data.own) panel.insertAdjacentHTML('beforeend',`<p>Ton avis : ${formatRating(data.own.rating)}/5</p>`);
    if(data.canDelete) {
      const button=document.createElement('button');button.type='button';button.className='secondary-button';button.textContent='Supprimer ma note';
      const status=document.createElement('span');status.setAttribute('role','status');
      button.onclick=async()=>{
        if(!confirm('Supprimer ta note ? Tes commentaires sont conservés.'))return;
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
    <small class="event-review-visibility">Ta note est indépendante des commentaires. Tu peux la modifier ou la supprimer.</small>
    ${data.own&&!data.own.public?'<small class="event-review-visibility">Ton ancien avis reste anonyme jusqu’à sa republication.</small>':''}
    <div class="event-review-actions"><button class="primary-button" type="submit">${data.own?.public?'Modifier ma note':'Publier ma note'}</button>${data.own?'<button class="secondary-button" type="button" data-delete-review>Supprimer ma note</button>':''}<span role="status"></span></div></form>`);
  const form=panel.querySelector('form'), status=form.querySelector('[role=status]');
  const picker=bindRatingPicker(form,data.own?.rating??null);
  form.addEventListener('input',()=>{form.dataset.reviewDirty='true';});
  const save=async(method: string)=>{
    form.dataset.reviewPending='true';
    const buttons=[...form.querySelectorAll('button')]; buttons.forEach(b=>b.disabled=true);
    status.textContent='';
    try {
      await api(path,method,method==='PUT'?{rating:Number(form.elements.rating.value),public:true}:undefined);
    } catch(error) {
      // The action failed: the form stays as typed, its buttons usable again.
      status.textContent=error.message;
      delete form.dataset.reviewPending;
      buttons.forEach(b=>b.disabled=b.type==='submit'&&!picker.chosen());
      return;
    }
    await after(method);
  };
  form.addEventListener('submit',(e: any)=>{e.preventDefault();if(picker.chosen())void save('PUT');});
  form.querySelector('[data-delete-review]')?.addEventListener('click',()=>{if(confirm('Supprimer ta note ? Tes commentaires sont conservés.'))void save('DELETE');});
  if(!onDone)mountThreads(panel,path,data);
}

// Every event (including a standalone stream) uses the same endpoint.
// The discussions are open from the start, on a race and on the other pages (Nathan 2026-12-22). One that he closes
// stays closed until the site is loaded again.
const closedDiscussions=new Set<string>();
// The discussion at the bottom of the race's page: kept when the page is drawn again, draft included.
let inline: {key: string; panel: HTMLElement; comments?: number} | null=null;
let lastLink: {key: string; data: any} | null=null;
export const unsentMessage='[data-review-dirty],[data-review-pending]';
const coursePath=(eventId: string)=>'/api/events/'+encodeURIComponent(eventId)+'/review';
const readable=(data: any)=>!!data?.available;
const pilotTag=(row: Row)=>row.pilot?' <span class="review-kind-tag review-kind-course">Pilote</span>':'';
export async function syncReviewLink(root: HTMLElement,eventId: string){
 const link=root.querySelector('[data-review-link]'),bar=root.querySelector('[data-review-bar]');
 if(!link||!bar)return;
 const key=JSON.stringify([state.community?.id,state.user?.id,eventId]);
 let openLabel='Voir la discussion';
 const label=()=>{const open=inline?.key===key;link.setAttribute('aria-expanded',String(open));link.innerHTML=open?'Fermer':esc(openLabel)+chevronIcon;};
 // The page was drawn again: the open discussion comes back as it was, draft included.
 if(inline&&inline.key!==key)inline=null;
 if(inline&&inline.panel.parentElement!==bar)bar.append(inline.panel);
 link.onclick=(event: MouseEvent)=>{
  // A new tab (Ctrl, middle click) still opens the discussion on its own page.
  if(event.ctrlKey||event.metaKey||event.shiftKey||event.button)return;
  event.preventDefault();
  if(inline){
   if(inline.panel.querySelector(unsentMessage)&&!confirm('Fermer sans publier ton message ?'))return;
   inline.panel.remove();inline=null;closedDiscussions.add(key);label();return;
  }
  closedDiscussions.delete(key);
  // Once drawn, the page is long enough to bring the discussion on screen.
  void open().then(()=>{if(bar.isConnected)bar.scrollIntoView({behavior:scrollBehavior(),block:'start'});});
 };
 const open=(data?: any)=>{
  const panel=document.createElement('div');panel.className='event-review-panel';panel.dataset.topicReview='';
  panel.innerHTML='<p role="status">Chargement…</p>';
  inline={key,panel,comments:data?.comments};bar.append(panel);label();
  return mountReviewPage(panel,eventId,{data});
 };
 function render(data: any){
  bar.hidden=!readable(data);
  if(!readable(data))return;
  bar.querySelector('[data-review-metrics]').innerHTML=reviewMetrics(data);
  openLabel=data.archived?'Voir les avis':'Voir la discussion';
  label();
 }
 if(lastLink?.key===key)render(lastLink.data);
 const data=await api(coursePath(eventId)).catch(()=>null);
 if(!link.isConnected||key!==JSON.stringify([state.community?.id,state.user?.id,eventId]))return;
 lastLink={key,data};render(data);
 if(!readable(data)||closedDiscussions.has(key))return;
 if(!inline)void open(data);
 // Someone wrote since it was drawn: read again, unless he is writing there himself.
 else if(inline.comments!==data.comments&&!inline.panel.contains(document.activeElement)&&!inline.panel.querySelector(unsentMessage)){
  inline.comments=data.comments;void mountReviewPage(inline.panel,eventId,{data});
 }
}

// The community score is a separate card. Updating a rating never replaces the discussion
// or an in-progress comment/reply. Only the score is refreshed after a rating mutation.
function communityStars(value: unknown){
 const fill=Number(value)||0;
 return '<span class="event-review-stars review-average-stars" aria-hidden="true">'+[1,2,3,4,5].map(n=>starMarkup(n).replace('data-star="'+n+'"','style="--star-fill:'+Math.max(0,Math.min(1,fill-n+1))*100+'%"')).join('')+'</span>';
}

export async function mountReviewPage(root: HTMLElement,eventId: string,{focus=false,message='',path=coursePath(eventId),data=null as any}={}){
 const panel=root.matches?.('[data-topic-review]')?root:root.querySelector('#event-reviews');
 const token={};if(panel)renders.set(panel,token);
 data??=await api(path).catch(()=>null);
 if(!panel?.isConnected||renders.get(panel)!==token)return;
 if(!readable(data)){panel.innerHTML='<p class="review-empty">Les commentaires et avis ne sont pas disponibles pour cet événement.</p>';return;}
 panel.innerHTML='<div class="review-rating-card"></div>';
 const ratingCard=panel.firstElementChild;
 const valid=()=>panel.isConnected&&renders.get(panel)===token;
 function renderRating(summary: any,notice=''){
  const count=Number(summary.count)||0;
  const score=summary.average==null?'—':formatRating(summary.average);
  ratingCard.innerHTML='<div class="review-marks"><div class="review-mark"><span class="review-rating-label">Note de la communauté</span>'
   +'<div class="review-rating-score"><strong aria-label="'+esc(summary.average==null?'Aucune note':score+' sur 5')+'">'+esc(score)+'</strong><span class="review-rating-denominator">/ 5</span><span class="review-rating-detail">'+communityStars(summary.average)+'<small>'+(count?count+' note'+(count===1?'':'s'):'Pas encore de note')+'</small></span></div></div>'
   +(summary.canVote||summary.canDelete?'<div class="event-review-actions review-buttons"><button type="button" class="secondary-button" data-review-form="course" aria-expanded="false">'+'<span aria-hidden="true">'+starIcon+'</span> '+(summary.own?(summary.canVote?'Modifier ma note':'Ma note'):'Donner une note')+'</button></div>':'')
   +'</div><div class="review-form-host" hidden></div>';
  if(!summary.canVote&&!summary.canDelete&&summary.ratingStatus&&!summary.archived)ratingCard.insertAdjacentHTML('beforeend','<p class="review-rating-unavailable">'+(summary.ratingStatus==='pending'?'Les notes ouvriront au début de la course ou de la période.':'Les notes sont closes.')+'</p>');
  if(summary.archived)ratingCard.insertAdjacentHTML('beforeend','<p class="review-archived">Discussion archivée. Seules les statistiques anonymes sont conservées.</p>');
  const host=ratingCard.querySelector('.review-form-host'),button=ratingCard.querySelector('[data-review-form]');
  if(notice){const note=document.createElement('p');note.className='review-rating-status';note.setAttribute('role','status');note.textContent=notice;ratingCard.append(note);}
  const reload=async (method: string)=>{
   threadCache=null;
   const fresh=await api(path).catch(()=>null);
   if(!valid())return;
   if(!readable(fresh)){
    // Do not display stale ratings if access or the refresh failed.
    ratingCard.replaceChildren();
    const status=document.createElement('p');status.setAttribute('role','status');status.textContent=done[method]+' Actualise la page pour voir la mise à jour.';ratingCard.append(status);return;
   }
   renderRating(fresh,done[method]);
  };
  if(button)button.onclick=()=>{
   const shut=button.getAttribute('aria-expanded')==='true';
   button.setAttribute('aria-expanded',String(!shut));host.hidden=shut;host.replaceChildren();
   if(!shut)void mountEventReview(host,eventId,{onDone:reload,path});
  };
 }
 renderRating(data,message);
 mountThreads(panel,path,data,{direct:true});
 if(focus){panel.tabIndex=-1;panel.focus({preventScroll:true});}
}

function mountThreads(panel: HTMLElement,path: string,data: any,{direct=false}={}){
 if(!data.canReadThreads)return;
 const scope=threadScope(path,data);
 if(threadCache?.scope!==scope)threadCache={scope,path,pages:new Map()};
 const cache=threadCache;
 const section=document.createElement('section');section.className='event-review-threads';
 section.innerHTML=(direct?'<div class="review-discussion-head"><h3>Discussion</h3><span data-discussion-count></span></div>':'<h3>Commentaires</h3>')+(data.replyClosed?'<p class="review-closed">Les commentaires sont clos.</p>':'')+'<div class="review-comment-host"></div><div class="event-review-thread-list"></div>';
 panel.append(section);
 const list=section.lastElementChild!, composer=section.querySelector('.review-comment-host');
 const date=(value: number)=>new Intl.DateTimeFormat('fr-FR',{dateStyle:'short',timeStyle:'short'}).format(new Date(value));
 const action=(label: string,run: (event: MouseEvent) => unknown,cls='link-button')=>{const b=document.createElement('button');b.type='button';b.className=cls;b.textContent=label;b.onclick=run;return b;};
 const messageUrl=(row: Row)=>path+'/messages/'+encodeURIComponent(row.id||row.key);
 async function mutate(url: string,method: string,input: any,refresh: () => unknown,button: HTMLElement){
  if(button){button.disabled=true;button.dataset.reviewPending='true';}
  try{await api(url,method,input);cache.pages.clear();await refresh();}
  catch(error){alert(error.message);}
  finally{if(button){button.disabled=false;delete button.dataset.reviewPending;}}
 }
  // Update just the message controls; never remount a thread or lose a draft.
  function heart(host: any,url: string,item: Row){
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
      toggle.lastElementChild!.textContent=String(item.heartCount||0);
      toggle.disabled=!!toggle.dataset.reviewPending||(!data.canReact&&!item.hearted);
      people.hidden=!item.heartCount;
    }
    sync();wrap.append(toggle,people,names,status);host.prepend(wrap);
  }
  function editor(host: any,url: string,method: string,refresh: () => unknown,{comment='',replyTo}: {comment?: string; replyTo?: string}={}){
    host.querySelector('form.event-review-reply-form')?.remove();
    const form=document.createElement('form');form.className='event-review-reply-form';
    form.innerHTML='<label>Ton message<textarea name="comment" maxlength="1000" rows="3" required></textarea></label><small>Ton pseudo est visible par la communauté.</small><div class="event-review-actions"><button class="primary-button" type="submit">Envoyer</button><button type="button" class="link-button" data-cancel>Annuler</button></div>';
    form.elements.comment.value=comment;host.append(form);form.addEventListener('input',()=>{form.dataset.reviewDirty='true';});form.elements.comment.focus();
    form.querySelector('[data-cancel]').onclick=()=>form.remove();
    form.onsubmit=e=>{e.preventDefault();void mutate(url,method,{comment:form.elements.comment.value,...(replyTo?{replyTo}:{})},refresh,form.querySelector('[type=submit]'));};
  }

 function article(row: Row,depth=0){
  const element=document.createElement('article');
  element.className=depth?'event-review-reply':'event-review-thread';
  element.innerHTML='<div class="event-review-thread-head">'+(row.deleted?'<strong>Message supprimé</strong>':reviewIdentity(row,pilotTag(row)))+'<small class="review-message-date">'+esc(date(row.createdAt))+'</small></div>'
    +(row.deleted?'':'<p>'+esc(row.comment)+'</p>');
  const buttons=document.createElement('div');buttons.className='event-review-actions';element.append(buttons);
  const url=messageUrl(row);
  if(!row.deleted){
   heart(buttons,url+'/heart',row);
   if(row.mine||row.canModerate){
    const menu=document.createElement('details');menu.className='review-message-menu';menu.innerHTML='<summary aria-label="Actions du message">•••</summary><div></div>';
    const choices=menu.lastElementChild!;
    if(row.mine&&data.canReply)choices.append(action('Modifier',()=>{menu.open=false;editor(element,url,'PUT',()=>load(),{comment:row.comment});}));
    choices.append(action('Supprimer',e=>{if(confirm('Supprimer ce message ? Les réponses sont conservées.'))void mutate(url,'DELETE',undefined,()=>load(),e.currentTarget as HTMLElement);}));
    element.querySelector('.event-review-thread-head').append(menu);
   }
  }
  if(row.replyCount||data.canReply&&!row.deleted){
   const replies=document.createElement('details');replies.className='event-review-replies';
   replies.innerHTML='<summary>'+discussionIcon+' '+(row.replyCount?row.replyCount+' réponse'+(row.replyCount===1?'':'s')+(data.canReply&&!row.deleted?' · Répondre':''):'Répondre')+'</summary><div></div>';
   buttons.append(replies);
   replies.addEventListener('toggle',()=>{if(replies.open)void showReplies(replies.lastElementChild,row,0,depth+1);});
  }
  return element;
 }
 async function showReplies(host: any,row: Row,offset: number,depth: number){
  const url=messageUrl(row)+'/replies';host.textContent='Chargement…';
  try{
   const page=await api(url+'?offset='+offset);if(!host.isConnected)return;host.replaceChildren();
   for(const reply of page.replies)host.append(article(reply,depth));
   if(data.canReply&&!row.deleted)host.append(action('Répondre',()=>editor(host,url,'POST',()=>load()),'secondary-button'));
   if(!page.replies.length)host.prepend(document.createTextNode('Aucune réponse pour le moment. '));
   if(offset)host.append(action('Précédentes',()=>showReplies(host,row,Math.max(0,offset-20),depth)));
   if(page.more)host.append(action('Suivantes',()=>showReplies(host,row,offset+20,depth)));
  }catch(error){host.textContent=error.message;}
 }
 function composerButton(){
  composer.replaceChildren();
  if(!data.canReply){composer.hidden=true;return;}
  if(!direct){
   composer.append(action('Écrire un commentaire',()=>editor(composer,path+'/messages','POST',async()=>{composerButton();await load();}),'primary-button'));return;
  }
  const viewer=state.user||{};
  const form=document.createElement('form');form.className='event-review-reply-form review-composer-form';
  form.innerHTML=reviewIdentity({author:viewer.name||'Membre',mine:true})
   +'<label class="review-composer-field"><span class="review-visually-hidden">Ton commentaire</span><textarea name="comment" maxlength="1000" rows="3" required placeholder="Partage ton expérience de cet événement…"></textarea></label>'
   +'<div class="review-composer-footer"><small>Visible par la communauté.</small><button type="submit" class="primary-button" disabled>Publier</button></div><p class="review-composer-error" role="alert" hidden></p>';
  composer.append(form);
  const input=form.elements.comment,button=form.querySelector('button'),error=form.querySelector('[role=alert]');
  const sync=()=>{const hasText=!!input.value.trim();if(hasText)form.dataset.reviewDirty='true';else delete form.dataset.reviewDirty;button.disabled=!hasText||!!form.dataset.reviewPending;};
  input.addEventListener('input',sync);
  form.onsubmit=async e=>{
   e.preventDefault();
   const comment=input.value.trim();if(!comment||form.dataset.reviewPending)return;
   form.dataset.reviewPending='true';input.readOnly=true;error.hidden=true;sync();
   try{await api(path+'/messages','POST',{comment});input.value='';cache.pages.clear();await load();}
   catch(err){error.textContent=err.message;error.hidden=false;}
   finally{delete form.dataset.reviewPending;input.readOnly=false;sync();}
  };
  sync();
 }
 let offset=0,token=0;
 async function load(more=false){
  const read=++token;
  if(!more){offset=0;list.textContent='Chargement…';}
  try{
   const page=await api(path+'/threads?offset='+offset);
   if(read!==token||!list.isConnected)return;
   if(!more)list.replaceChildren();else list.querySelector('[data-more]')?.remove();
   for(const row of page.reviews)list.append(article(row));
   offset+=page.reviews.length;
   if(!offset){const empty=document.createElement('p');empty.className='review-empty';empty.textContent='Aucun commentaire pour le moment.';list.append(empty);}
   const counter=section.querySelector('[data-discussion-count]');
   if(counter){const total=Number.isFinite(page.total)?page.total:offset;counter.textContent=total+(page.total==null&&page.more?'+':'')+' commentaire'+(total===1?'':'s');}
   if(page.more){const next=action('Voir plus',()=>{next.disabled=true;void load(true);});next.dataset.more='';list.append(next);}
  }catch(error){if(read===token)list.textContent=error.message;}
 }
 composerButton();void load();
}


// Use the same rating, thread, reactions and moderation UI for catalogue topics.
export function reviewCommunityLinks(){
 const here=state.community?.id;
 const options=(state.communities||[]).filter(c=>c.id!==here&&c.member!==false&&/^https:\/\//.test(c.url||''));
 return options.length?'<div class="review-community-links"><span>Autre communauté :</span> '+options.map(c=>'<a class="secondary-button" href="'+esc(c.url!.replace(/\/$/,'')+location.pathname+(state.page==='lmu-solo'&&state.lmuSoloTarget?'#courses-solo='+(state.lmuSoloTab==='championships'?'championnats':'daily')+'&detail='+encodeURIComponent(state.lmuSoloTarget):location.hash))+'">'+esc(c.shortName||c.name)+'</a>').join(' ')+'</div>':'';
}
export function topicReviewMarkup(key: string, {eventId=''}={}){
 if(state.access!=='member'||!state.user||(!key&&!eventId))return '';
 const scope=state.community?.name||'Communauté actuelle';
 return '<section class="solo-panel topic-discussion"><h2>Commentaires et avis</h2><p class="review-event-meta">Discussion privée · '+esc(scope)+'</p>'+((eventId||!key.startsWith('["ta"'))?'<div data-topic-community></div>':'')+'<details class="topic-review-details" data-topic-key="'+esc(key||eventId)+'"'+(closedDiscussions.has(key||eventId)?'':' open')+'><summary><span>Voir la discussion</span><span>Fermer</span></summary><div class="event-review-panel" data-topic-review="'+esc(key||'')+'" data-topic-event="'+esc(eventId)+'"><p role="status">Chargement…</p></div></details></section>';
}
export function mountTopicReviews(root: HTMLElement){
 for(const section of root.querySelectorAll('[data-topic-review]')){
  const details=section.closest('details');
  const links=details.parentElement.querySelector('[data-topic-community]');if(links)queueMicrotask(()=>{if(links.isConnected)links.innerHTML=reviewCommunityLinks();});
  const load=()=>{if(!details.open||section.dataset.loaded)return;section.dataset.loaded='1';
   const eventId=section.dataset.topicEvent;
   const path=eventId?coursePath(eventId):'/api/feedback-topics/'+encodeURIComponent(section.dataset.topicReview)+'/review';
   void mountReviewPage(section,eventId,{path});
  };
  details.addEventListener('toggle',()=>{
   const id=details.dataset.topicKey;
   if(details.open)closedDiscussions.delete(id);else closedDiscussions.add(id);
   load();
  });load();
 }
}

export async function renderTopicDiscussion(key: string){
 state.page='topic-discussion';state.topicDiscussion=key;state.currentEventId=null;
 const path='/api/feedback-topics/'+encodeURIComponent(key)+'/review';
 app.innerHTML='<div class="page-head"><h1 class="page-title">Commentaires et avis</h1><a class="secondary-button" href="#avis">Retour aux discussions</a></div><p class="review-event-meta">Discussion privée · '+esc(state.community?.name||'Communauté actuelle')+'</p><p data-topic-title role="status">Chargement…</p><section class="event-review-panel" data-topic-review></section>';
 notifyRender();
 const panel=app.querySelector('[data-topic-review]'),title=app.querySelector('[data-topic-title]');
 const data=await api(path).catch(()=>null);
 if(!panel.isConnected)return;
 title.textContent=data?.name||'Discussion indisponible';
 if(data?.available)void mountReviewPage(panel,'',{path});
}
