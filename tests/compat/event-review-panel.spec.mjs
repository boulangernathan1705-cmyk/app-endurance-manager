import {test,expect} from '@playwright/test';

// The review panel of a finished event: no preset score, the confirmation names the action really done,
// a failed action keeps the form usable and a failed refresh never leaves stale content on screen.
const session={user:{id:'111111111111111111',name:'Nathan',communityIntroSeen:true},permissions:['access','endurance'],access:'member',discordReady:true,eventReviews:true,community:{id:'alpha',slug:'alpha',name:'Alpha'},communities:[]};
const open={available:true,canVote:true,own:null,canDelete:false,canReadThreads:false,canReply:false,average:null,count:null};
const voted={...open,canReact:true,own:{rating:4.5,comment:'Top 🏁',public:true},canDelete:true,canReadThreads:true};
const closed={available:true,canVote:false,own:{rating:4,comment:'Bien',public:true},canDelete:true,canReadThreads:false,canReply:false,average:null,count:null};

async function setup(page,handler){
  await page.route('**/api/**',route=>{
    const url=new URL(route.request().url()),path=url.pathname;
    if(path==='/api/events/ev/review/a/heart')return route.fulfill({json:route.request().method()==='GET'?{authors:['Nathan'],more:false}:{heartCount:route.request().method()==='PUT'?1:0,hearted:route.request().method()==='PUT'}});
    if(path==='/api/events/ev/review')return handler(route,route.request().method());
    if(path==='/api/events/ev/review/threads')return route.fulfill({json:{reviews:[{key:'a',author:'Alice',rating:4,comment:'Une discussion visible',createdAt:Date.now(),replyCount:0}],more:false}});
    if(path==='/api/event-reviews/feed')return route.fulfill({json:{items:[],more:false,nextOffset:0}});
    let data={ok:true};
    if(path==='/api/session')data=session;else if(['/api/events','/api/races'].includes(path))data={events:[]};else if(path.includes('notifications'))data={notifications:[],unread:0};
    return route.fulfill({json:data});
  });
  await page.goto('/lmu/');
  await page.waitForLoadState('networkidle');
}
const mount=page=>page.evaluate(async()=>{
  const {mountEventReview}=await import('/front/app/event-review.mjs');
  document.querySelector('#review-test')?.remove();
  const panel=document.createElement('section');panel.id='review-test';panel.className='event-review-panel';document.body.prepend(panel);
  await mountEventReview(panel,'ev');
});

test('a new review starts without a score and confirms a publication',async({page})=>{
  let state=open,body=null;let threadReads=0;
  page.on('request',req=>{if(new URL(req.url()).pathname==='/api/events/ev/review/threads')threadReads++;});
  await setup(page,(route,method)=>{if(method==='PUT'){body=route.request().postDataJSON();state=voted;return route.fulfill({json:{ok:true}});}return route.fulfill({json:state});});
  await mount(page);
  const panel=page.locator('#review-test');
  await expect(panel.locator('[data-rating-value]')).toHaveText('–');
  await expect(panel.getByRole('button',{name:'Publier mon avis'})).toBeDisabled();
  const star=panel.locator('[data-star="4"]'),box=await star.boundingBox();
  await page.mouse.click(box.x+box.width*0.25,box.y+box.height/2);
  await expect(panel.locator('[data-rating-value]')).toHaveText('3,5');
  await expect(panel.locator('textarea')).toHaveCSS('font-family',await page.evaluate(()=>getComputedStyle(document.body).fontFamily));
  await panel.getByRole('button',{name:'Publier mon avis'}).click();
  await expect(panel.getByRole('status').last()).toHaveText('Ton avis a été enregistré.');
  expect(body).toEqual({rating:3.5,comment:'',public:true});
  await expect(panel.getByRole('button',{name:'Modifier mon avis'})).toBeEnabled();
  await expect(panel.getByText('Une discussion visible')).toBeVisible();
  await expect(panel.getByRole('button',{name:'Notes seules'})).toHaveCount(0);
  await expect(panel.getByRole('button',{name:/Actualiser/})).toHaveCount(0);
  await panel.getByRole('button',{name:'Ajouter un cœur'}).click();
  await expect(panel.getByRole('button',{name:'Retirer mon cœur'})).toHaveAttribute('aria-pressed','true');
  await panel.getByRole('button',{name:'Voir qui a réagi'}).click();
  await expect(panel.locator('.review-heart-names')).toContainText('Nathan');
  await panel.getByRole('button',{name:'Retirer mon cœur'}).click();
  await expect(panel.getByRole('button',{name:'Ajouter un cœur'})).toHaveAttribute('aria-pressed','false');
  await mount(page);
  await expect(panel.getByText('Une discussion visible')).toBeVisible();
  expect(threadReads).toBe(1);
});

test('deleting says so, and a failed delete keeps the form usable',async({page})=>{
  let state=voted,fail=true;
  await setup(page,(route,method)=>{
    if(method==='DELETE'){if(fail){fail=false;return route.fulfill({status:500,json:{error:'Serveur indisponible.'}});}state=open;return route.fulfill({json:{ok:true}});}
    return route.fulfill({json:state});
  });
  await mount(page);
  const panel=page.locator('#review-test');
  page.on('dialog',dialog=>dialog.accept());
  await panel.getByRole('button',{name:'Supprimer mon avis'}).click();
  await expect(panel.locator('form [role=status]')).toHaveText('Serveur indisponible.');
  await expect(panel.getByRole('button',{name:'Supprimer mon avis'})).toBeEnabled();
  await expect(panel.getByRole('button',{name:'Modifier mon avis'})).toBeEnabled();
  await panel.getByRole('button',{name:'Supprimer mon avis'}).click();
  await expect(panel.getByRole('status').last()).toHaveText('Ton avis a été supprimé.');
  await expect(panel).not.toContainText('Top 🏁');
  await expect(panel.getByRole('button',{name:'Publier mon avis'})).toBeDisabled();
});

test('after the votes close, deleting the last review clears the panel even when the refresh fails',async({page})=>{
  let deleted=false;
  await setup(page,(route,method)=>{
    if(method==='DELETE'){deleted=true;return route.fulfill({json:{ok:true}});}
    return deleted?route.fulfill({status:503,json:{error:'Indisponible.'}}):route.fulfill({json:closed});
  });
  await mount(page);
  const panel=page.locator('#review-test');
  await expect(panel).toContainText('Ton avis : 4/5');
  page.on('dialog',dialog=>dialog.accept());
  await panel.getByRole('button',{name:'Supprimer mon avis'}).click();
  await expect(panel.getByRole('status')).toHaveText('Ton avis a été supprimé. Actualise la page pour voir la mise à jour.');
  await expect(panel).not.toContainText('Ton avis : 4/5');
  await expect(panel.getByRole('button',{name:'Supprimer mon avis'})).toHaveCount(0);
});


for(const width of [390,1440])test('direct review links hide the race banner at '+width+'px',async({page})=>{
  const id='12345678-1234-4234-8234-123456789abc',start=Date.now()-86400000;
  const event={id,name:'2H de Spa',format:'endurance',eventType:'private',sim:'lmu',circuit:'spa',access:'open',durationHours:2,durationMinutes:120,categories:['GT3'],communityId:'alpha',details:{},departures:[{id:'12345678-1234-4234-8234-123456789abd',date:new Date(start).toISOString().slice(0,10),time:'19:00',startsAt:start,availability:[],crews:[]}]};
  await page.setViewportSize({width,height:844});
  await page.route('**/api/**',route=>{
    const url=new URL(route.request().url()),path=url.pathname;
    let data={ok:true};
    if(path==='/api/session')data=session;
    else if(['/api/events','/api/races'].includes(path))data={events:[event]};
    else if(path==='/api/events/'+id+'/review')data={...voted,average:4.5,count:4};
    else if(path==='/api/events/'+id+'/review/threads')data={reviews:[{key:'a',author:'Alice',rating:4,comment:'Une discussion visible',createdAt:Date.now(),replyCount:0}],more:false};
    else if(path.includes('notifications'))data={notifications:[],unread:0};
    return route.fulfill({json:data});
  });
  await page.goto('/lmu/#event='+id+'&view=reviews');
  await expect(page.locator('.review-page-head h1')).toHaveText('2H de Spa');
  await expect(page.locator('.review-page-head')).toHaveClass(/review-sim-lmu/);
  await expect(page.locator('.review-page-head h1')).toHaveCSS('color','rgb(229, 72, 77)');
  await expect(page.locator('#event-reviews')).toContainText('Une discussion visible');
  await expect(page.locator('#app .event-header,#app .endurance-detail-hero,#app .race-controls')).toHaveCount(0);
  await expect(page.locator('header.site-hero')).toBeVisible();
  await expect(page.locator('.site-nav-shell')).toBeVisible();
  await page.getByRole('button',{name:'Voir la course',exact:true}).click();
  await expect(page.locator('#app .event-header')).toBeVisible();
  await expect(page.locator('header.site-hero')).toBeVisible();
  await expect(page.locator('#app .review-page-head')).toHaveCount(0);
  expect(new URL(page.url()).hash).not.toContain('view=reviews');
  // The race page shows one « Avis » button at the top, never the panel at the bottom.
  await expect(page.locator('#app .event-review-panel')).toHaveCount(0);
  const link=page.locator('.race-controls [data-review-link]');
  await expect(link).toHaveText('Avis · ★ 4,5');
  await link.click();
  await expect(page.locator('.review-page-head h1')).toHaveText('2H de Spa');
  expect(new URL(page.url()).hash).toContain('view=reviews');
});

test('the Avis box links each race to its page and « Tout voir » opens the list page',async({page})=>{
  await page.route('https://cdn.discordapp.com/avatars/**',route=>route.fulfill({headers:{'access-control-allow-origin':'*','cross-origin-resource-policy':'cross-origin'},contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')}));
  const item={id:'12345678-1234-4234-8234-123456789abc',name:'2H de Spa',game:'lmu',sim:'lmu',pending:false,canRead:true,average:4.5,count:4,comments:2,activity:Date.now(),opensAt:Date.now(),preview:{author:'Alice',text:'Une discussion visible',avatarUrl:'https://cdn.discordapp.com/avatars/123456789012345678/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.png?size=128',roleColor:'#ffffff',mine:false}};
  await page.route('**/api/**',route=>{
    const path=new URL(route.request().url()).pathname;
    let data={ok:true};
    if(path==='/api/session')data=session;else if(['/api/events','/api/races'].includes(path))data={events:[]};
    else if(path==='/api/event-reviews/feed')data={items:[item],more:false,nextOffset:0};
    else if(path.includes('notifications'))data={notifications:[],unread:0};
    return route.fulfill({json:data});
  });
  await page.goto('/lmu/#avis');
  await expect(page.locator('.reviews-page-head h1')).toHaveText('AVIS');
  await expect(page.getByRole('button',{name:'Récentes'})).toHaveAttribute('aria-pressed','true');
  const row=page.locator('.after-race-row');
  await expect(row).toContainText('★ 4,5/5 · 4 avis · 2 messages');
  await expect(row.locator('.review-preview-author')).toHaveText('Alice :');
  await expect(row.locator('.review-preview-author')).toHaveCSS('color','rgb(255, 255, 255)');
  await expect(row.locator('.after-race-preview-avatar')).not.toHaveAttribute('style',/./);
  await expect(row.locator('.after-race-preview-avatar img')).toHaveAttribute('src',item.preview.avatarUrl);
  await expect(row.locator('.after-race-preview-avatar')).toHaveCSS('width','26px');
  await expect(row.locator('.after-race-preview-avatar img')).toHaveCSS('width','22px');
  await expect(row.locator('.after-race-preview-avatar img')).toHaveCSS('top','2px');
  await expect(row.locator('.after-race-preview-avatar img')).toHaveCSS('object-fit','contain');
  await expect(row).toHaveAttribute('href','/lmu/#event='+item.id+'&view=reviews');
  await expect(page.getByRole('button',{name:/Actualiser/})).toHaveCount(0);
});

test('a streamed race shows both marks apart and one list of comments, tagged and filtered',async({page})=>{
  const id='12345678-1234-4234-8234-123456789abc',start=Date.now()-86400000;
  const event={id,name:'2H de Spa',format:'endurance',eventType:'private',sim:'lmu',circuit:'spa',access:'open',durationHours:2,durationMinutes:120,categories:['GT3'],communityId:'alpha',details:{},
    departures:[{id:'12345678-1234-4234-8234-123456789abd',date:new Date(start).toISOString().slice(0,10),time:'19:00',startsAt:start,availability:[{id:'r1',name:'Bob',status:'whole',streamTime:'18:45'}],crews:[]}]};
  let rated=null;
  await page.route('**/api/**',route=>{
    const url=new URL(route.request().url()),path=url.pathname,method=route.request().method();
    let data={ok:true};
    if(path==='/api/session')data=session;
    else if(['/api/events','/api/races'].includes(path))data={events:[event]};
    else if(path==='/api/events/'+id+'/review')data={available:true,canVote:false,own:null,canReadThreads:true,canReply:false,average:4.2,count:5};
    else if(path==='/api/events/'+id+'/review/threads')data={reviews:[{key:'a',author:'Alice',rating:4,comment:'Course propre',createdAt:Date.now()-60000,replyCount:0}],more:false};
    else if(path==='/api/events/'+id+'/stream-review'&&method==='PUT'){rated=route.request().postDataJSON();data={ok:true};}
    else if(path==='/api/events/'+id+'/stream-review')data={available:true,canVote:true,own:rated?{rating:rated.rating,comment:rated.comment}:null,average:4.7,count:12};
    else if(path==='/api/events/'+id+'/stream-review/list')data={reviews:[{key:'k',author:'Tom',rating:4.5,comment:'Revu après la course',createdAt:Date.now(),pilot:true,mine:false,canDelete:false}],more:false};
    else if(path.includes('notifications'))data={notifications:[],unread:0};
    return route.fulfill({json:data});
  });
  await page.goto('/lmu/#event='+id+'&view=reviews');
  const panel=page.locator('#event-reviews');
  await expect(panel.locator('.review-mark').first()).toContainText('★ 4,2 · 5 avis');
  await expect(panel.locator('.review-mark').last()).toContainText('★ 4,7 · 12 avis');
  // One list, newest first, each name tagged.
  const rows=panel.locator('.event-review-thread');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('Tom');
  await expect(rows.first().locator('.review-kind-tag')).toHaveText('stream');
  await expect(rows.last().locator('.review-kind-tag')).toHaveText('pilote');
  await panel.getByRole('button',{name:'Pilotes',exact:true}).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Course propre');
  await panel.getByRole('button',{name:'Stream',exact:true}).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Revu après la course');
  await panel.getByRole('button',{name:'Tous',exact:true}).click();
  await expect(rows).toHaveCount(2);
  // The pending stream form is open; publishing reads the page again.
  await expect(panel.getByText('Comment as-tu trouvé le stream ?')).toBeVisible();
  const star=panel.locator('[data-star="5"]'),box=await star.boundingBox();
  await page.mouse.click(box.x+box.width*0.75,box.y+box.height/2);
  await panel.getByRole('button',{name:'Publier mon avis'}).click();
  await expect(panel.getByRole('status').first()).toHaveText('Ton avis a été enregistré.');
  expect(rated).toEqual({rating:5,comment:''});
  await expect(panel.getByRole('button',{name:'Modifier ma note du stream'})).toHaveAttribute('aria-expanded','false');
  await expect(panel.getByText('Comment as-tu trouvé le stream ?')).toHaveCount(0);
});

test('the Avis list shows one line per race: the pilots and the stream together',async({page})=>{
  const id='12345678-1234-4234-8234-123456789abc';
  await page.route('**/api/**',route=>{
    const path=new URL(route.request().url()).pathname;
    let data={ok:true};
    if(path==='/api/session')data=session;else if(['/api/events','/api/races'].includes(path))data={events:[]};
    else if(path==='/api/event-reviews/feed')data={items:[{id,name:'2H de Spa',game:'lmu',sim:'lmu',canRead:true,average:4,count:4,comments:2,activity:Date.now()-1000,opensAt:Date.now()}],
      streams:[{id,name:'2H de Spa',game:'lmu',sim:'lmu',stream:true,pending:false,average:5,count:4,comments:1,activity:Date.now(),opensAt:Date.now()}],more:false,nextOffset:0};
    else if(path.includes('notifications'))data={notifications:[],unread:0};
    return route.fulfill({json:data});
  });
  await page.goto('/lmu/#avis');
  await expect(page.locator('.after-race-row')).toHaveCount(1);
  await expect(page.locator('.after-race-row')).toContainText('★ 4,5/5 · 8 avis · 3 messages');
});
