import {test,expect} from '@playwright/test';
import {parisMonth} from '../../shared/season.mjs';

const checkComboIconAlignment=async card=>{
 const details=card.locator('[data-ta-detail]');
 for(const detail of await details.all()){
  const offset=await detail.evaluate(el=>{
   const icon=el.querySelector('.ta-detail-icon').getBoundingClientRect();
   const value=el.querySelector('.ta-detail-value');
   const box=value.getBoundingClientRect(),lineHeight=parseFloat(getComputedStyle(value).lineHeight);
   return Math.abs((icon.top+icon.height/2)-(box.top+lineHeight/2));
  });
  expect(offset).toBeLessThan(2);
 }
};

test('live TDZ challenge never shows preview data and saves through the API',async({page})=>{
 const month=parisMonth(),challenge={month,sim:'ams2',car:'Vraie voiture',circuit:'Vrai circuit',description:'',photo:'',dlc:false,version:1};
 let current=null,entries=[],writes=[];
 await page.route('**/api/**',async route=>{
  const request=route.request(),url=new URL(request.url());
  let data={ok:true};
  if(url.pathname==='/api/session')data={user:{id:'111111111111111111',name:'Pilote test',communityIntroSeen:true},access:'member',permissions:['access','time_attack'],soloRaces:true,eventTdz:true,timeAttackPreview:true,timeAttackLive:true,community:{id:'tdz',slug:'tdz',name:'TDZ'}};
  else if(['/api/events','/api/races'].includes(url.pathname))data={events:[]};
  else if(url.pathname==='/api/participants')data={participants:[]};
  else if(url.pathname.includes('notifications'))data={notifications:[],unread:0};
  else if(url.pathname.startsWith('/api/time-attack')){
   if(request.method()==='PUT'){writes.push(request.postDataJSON());current=challenge;}
   if(request.method()==='POST'){writes.push(request.postDataJSON());entries=[{id:'self',name:'Pilote test',ms:80500}];}
   data={current,entries,archives:[],upcoming:[]};
  }
  return route.fulfill({json:data});
 });
 await page.addInitScript(()=>{localStorage.setItem('endurance_manager_locale','fr');document.cookie='em_sim=lmu; Path=/';});
 await page.goto('/lmu/#time-attack');
 await expect(page.locator('.ta-page')).toContainText('Aucun combo publié');
 await expect(page.locator('.ta-page')).not.toContainText('Cadwell Park');
 await expect(page.locator('.ta-organizer')).toHaveCount(0);
 await page.getByRole('button',{name:'Gestion',exact:true}).click();
 await page.getByRole('button',{name:'Créer un Time Attack'}).click();
 const wizard=page.locator('.ta-wizard');
 await expect(wizard.locator('[data-ta-step-label]')).toContainText('Étape 1 sur 4');
 await wizard.getByRole('button',{name:'Continuer'}).click();
 await expect(wizard.locator('[data-ta-step-label]')).toContainText('Étape 1 sur 4');
 await wizard.locator('label.sim-option.sim-ams2').click();
 await expect(wizard.locator('[name=sim][value=ams2]')).toBeChecked();
 await wizard.locator('[name=month]').fill(month);
 await wizard.getByRole('button',{name:'Continuer'}).click();
 await wizard.locator('[name=car]').fill(challenge.car);
 await wizard.locator('[name=circuit]').fill(challenge.circuit);
 await wizard.getByRole('button',{name:'Continuer'}).click();
 await wizard.getByRole('button',{name:'Continuer'}).click();
 await expect(wizard.locator('[data-ta-recap]')).toContainText(challenge.circuit);
 await wizard.getByRole('button',{name:'Créer le Time Attack'}).click();
 await expect(page.locator('.ta-hero')).toContainText(challenge.circuit);
 await expect(page.locator('.ta-preview-note')).toHaveCount(0);
 await expect(page.locator('.ta-line:not(.ta-table-head)')).toHaveCount(0);
 await page.getByRole('button',{name:'Ajouter mon chrono'}).click();
 await page.locator('#ta-lap').fill('120500');
 await page.getByRole('button',{name:'Enregistrer',exact:true}).click();
 await expect(page.locator('.ta-own')).toContainText('1:20.500');
 await expect(page.getByRole('columnheader',{name:'Écart leader'})).toBeVisible();
 await page.reload();
 await expect(page.locator('.ta-own')).toContainText('1:20.500');
 expect(writes[1]).toEqual({month,sim:'ams2',version:1,ms:80500});
});

test('multi-sim live cards, independent laps and four decoded PNG images',async({page})=>{
 const month=parisMonth(),writes=[];
 let challenges=['ams2','acrally'].map((sim,i)=>({month,sim,car:i?'Subaru':'Ultima',circuit:i?'Rally de Suède/ Spécial de Vargasen':'Cadwell Park',layout:i?'':'Circuit complet',description:'',photos:[],dlc:false,version:1,entries:[]}));
 await page.setViewportSize({width:1440,height:900});
 await page.route('**/api/**',async route=>{
  const request=route.request(),url=new URL(request.url());
  let data={ok:true};
  if(url.pathname==='/api/session')data={user:{id:'111111111111111111',name:'Pilote test',communityIntroSeen:true},access:'member',permissions:['access','time_attack'],soloRaces:true,eventTdz:true,timeAttackPreview:true,timeAttackLive:true,community:{id:'tdz',slug:'tdz',name:'TDZ'}};
  else if(['/api/events','/api/races'].includes(url.pathname))data={events:[]};
  else if(url.pathname==='/api/participants')data={participants:[]};
  else if(url.pathname.includes('notifications'))data={notifications:[],unread:0};
  else if(url.pathname.startsWith('/api/time-attack')){
   if(request.method()==='POST'){const input=request.postDataJSON();writes.push(input);challenges=challenges.map(c=>c.sim===input.sim?{...c,entries:[{id:'self',name:'Pilote test',ms:input.ms}]}:c);}
   if(request.method()==='PUT'){const input=request.postDataJSON();writes.push(input);challenges=challenges.map(c=>c.sim===input.sim?{...c,photos:input.photos,version:c.version+1}:c);}
   data={challenges,summary:{pilots:challenges.some(c=>c.entries.length)?1:0,laps:challenges.reduce((n,c)=>n+c.entries.length,0)},archives:[],upcoming:[]};
  }
  return route.fulfill({json:data});
 });
 await page.addInitScript(()=>{localStorage.setItem('endurance_manager_locale','fr');document.cookie='em_sim=lmu; Path=/';});
 await page.goto('/lmu/#time-attack');
 const cards=page.locator('.ta-challenge'),first=cards.nth(0),second=cards.nth(1);
 await expect(cards).toHaveCount(2);
 await expect(first.locator('[data-ta-detail=flag]')).toContainText('Circuit');
 await expect(first.locator('[data-ta-detail=car]')).toContainText('Ultima');
 await expect(second.locator('[data-ta-detail=mountain] .ta-detail-value')).toHaveText('Rally de Suède');
 await expect(second.locator('[data-ta-detail=route] .ta-detail-value')).toHaveText('Vargasen');
 await expect(second.locator('[data-ta-detail=route] small')).toHaveText('Spéciale');
 await expect(second.locator('.ta-hero-copy .event-sim-badge')).toHaveCount(0);
 await expect(first.locator('.ta-hero-copy .event-sim-badge')).toHaveCount(0);
 await expect(second.locator('.ta-banner-sim')).toHaveText('Assetto Corsa Rally');
 await expect(first.locator('.ta-banner-sim')).toHaveText('Automobilista 2');
 await expect(first.locator('[data-ta-detail=route]')).toContainText('Circuit complet');
 await checkComboIconAlignment(first);
 await checkComboIconAlignment(second);
 await expect(page.locator('.ta-month-banner h1')).toHaveText('TIME ATTACK');
 await expect(page.locator('[data-ta-stat="challenges"] strong')).toHaveText('2');

 const [a,b]=await Promise.all([first.boundingBox(),second.boundingBox()]);
 expect(b.x).toBeGreaterThan(a.x+a.width-1);
 await second.getByRole('button',{name:'Ajouter mon chrono'}).click();
 await second.locator('[data-ta-lap]').fill('342500');
 await second.getByRole('button',{name:'Enregistrer',exact:true}).click();
 await expect(second.locator('.ta-own')).toContainText('3:42.500');
 await expect(second.locator('.ta-own .ta-gap')).toHaveText('Leader');
 await expect(second.locator('.ta-own .ta-gap')).toHaveClass(/ta-leader/);

 await expect(first.locator('.ta-own')).toHaveCount(0);
 await page.getByRole('button',{name:'Gestion',exact:true}).click();
 await expect(cards).toHaveCount(0);
 await page.locator('[data-ta-edit="'+month+'|acrally"]').click();
 const wizard=page.locator('.ta-wizard');
 await wizard.getByRole('button',{name:'Continuer'}).click();
 await expect(wizard.locator('[name=car]')).toHaveAttribute('readonly','');
 await expect(wizard.locator('[data-ta-location-label]')).toHaveText('Rallye');
 await expect(wizard.locator('[data-ta-layout-label]')).toHaveText('Spéciale (facultatif)');
 await expect(wizard.locator('[name=layout]')).toHaveAttribute('readonly','');
 await expect(wizard.locator('[name=circuit]')).toHaveValue('Rally de Suède/ Spécial de Vargasen');
 await expect(wizard.locator('[name=layout]')).toHaveValue('');
 await wizard.getByRole('button',{name:'Continuer'}).click();
 const png=await page.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=32;canvas.height=32;const ctx=canvas.getContext('2d');ctx.fillStyle='red';ctx.fillRect(0,0,32,32);return canvas.toDataURL('image/png').split(',')[1];});
 await page.locator('[name=photos]').setInputFiles(Array.from({length:4},(_,i)=>({name:'capture-'+i+'.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')})));
 await expect(page.locator('[data-ta-preview=photos] img')).toHaveCount(4);
 await wizard.getByRole('button',{name:'Continuer'}).click();
 await expect(wizard.locator('[data-ta-recap]')).toContainText('4 image(s)');
 await wizard.locator('[data-ta-step="3"]').first().click();
 await expect(wizard.locator('[data-ta-preview=photos] img')).toHaveCount(4);
 await wizard.getByRole('button',{name:'Continuer'}).click();
 await wizard.getByRole('button',{name:'Enregistrer les modifications'}).click();
 await expect(second.locator('.ta-gallery summary')).toContainText('4');
 await expect(first.locator('.ta-simulator-banner')).toHaveAttribute('src','/images/time-attack/ams2-time-attack.webp');
 await expect(second.locator('.ta-simulator-banner')).toHaveAttribute('src','/images/time-attack/acrally-time-attack.webp');
 for(const card of [first,second]){
  await expect(card.locator('.ta-simulator-banner')).toBeVisible();
  await expect(card.locator('.ta-banner-signature')).toBeVisible();
  await expect(card.locator('.ta-banner-signature strong,.ta-banner-signature small')).toHaveCount(0);
  await expect.poll(()=>card.locator('.ta-simulator-banner').evaluate(img=>img.complete&&img.naturalWidth===1200&&img.naturalHeight===400)).toBeTruthy();
  await expect(card.locator('.ta-sim-logo')).toHaveCount(0);
 }
 await expect(second.locator('.ta-hero-copy .ta-academy')).toHaveCount(0);
 expect(writes[0].sim).toEqual('acrally');
 expect(writes[1].circuit).toBe('Rally de Suède/ Spécial de Vargasen');
 expect(writes[1].layout).toBe('');
 expect(writes[1].photos).toHaveLength(4);
 expect(writes[1].photos.every(p=>/^data:image\/(webp|jpeg);base64,/.test(p))).toBeTruthy();
 await second.locator('.ta-gallery summary').click();
 await second.locator('.ta-gallery-thumb').first().click();
 await expect(page.locator('.ta-image-dialog')).toBeVisible();
 await page.locator('[data-ta-close-image]').click();
 await page.setViewportSize({width:390,height:844});
 await expect(page.locator('.ta-month-banner')).toBeVisible();
 await expect(page.locator('.ta-month-stats')).toBeVisible();
 await expect(second.locator('.ta-hero-copy .ta-academy')).toHaveCount(0);
 for(const card of [first,second]){
  await checkComboIconAlignment(card);
  const bannerBox=await card.locator('.ta-simulator-banner').boundingBox();
  const signature=await card.locator('.ta-banner-signature').boundingBox();
  expect(signature.x).toBeGreaterThanOrEqual(bannerBox.x-1);
  expect(Math.abs(signature.x+signature.width-(bannerBox.x+bannerBox.width))).toBeLessThan(2);
  await expect(card.locator('.ta-period')).toHaveCount(0);
  await expect(card.locator('.ta-deadline')).toHaveCount(0);
  expect(await card.locator('.ta-banner-signature').evaluate(el=>getComputedStyle(el).backgroundImage.includes('linear-gradient'))).toBeTruthy();
  expect(await card.locator('.ta-banner-signature').evaluate(el=>el.scrollHeight<=el.clientHeight+1&&el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
  expect(Math.abs(bannerBox.width/bannerBox.height-3)).toBeLessThan(.03);
 }
 const [mobileA,mobileB]=await Promise.all([first.boundingBox(),second.boundingBox()]);
 expect(mobileB.y).toBeGreaterThan(mobileA.y+mobileA.height-1);
 expect(await page.locator('.ta-page').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
});

test('simulator tabs retain existing standings and do not request new data',async({page})=>{
 const month=parisMonth();let reads=0;
 const challenges=['acrally','ams2'].map(sim=>({month,sim,car:'Voiture',circuit:'Circuit',layout:'',version:1,entries:[{id:'self',name:'Pilote test',ms:80500}]}));
 await page.route('**/api/**',async route=>{
  const url=new URL(route.request().url());let data={ok:true};
  if(url.pathname==='/api/session')data={user:{id:'111111111111111111',name:'Pilote test',communityIntroSeen:true},access:'member',permissions:['access'],soloRaces:true,eventTdz:true,timeAttackPreview:true,timeAttackLive:true,community:{id:'tdz',slug:'tdz',name:'TDZ'}};
  else if(url.pathname==='/api/time-attack'){reads++;data={month,challenges,archives:[],summary:{pilots:1,laps:2},participation:[{name:'Pilote test',own:true,positions:[{sim:'acrally',rank:1},{sim:'ams2',rank:1}]}]};}
  else if(['/api/events','/api/races'].includes(url.pathname))data={events:[]};
  else if(url.pathname==='/api/participants')data={participants:[]};
  else if(url.pathname.includes('notifications'))data={notifications:[],unread:0};
  return route.fulfill({json:data});
 });
 await page.addInitScript(()=>{localStorage.setItem('endurance_manager_locale','fr');document.cookie='em_sim=lmu; Path=/';});
 await page.goto('/lmu/#time-attack');
 await expect(page.locator('.ta-challenge')).toHaveCount(2);
 await expect(page.locator('.ta-participation')).toContainText('2/2');
 const before=reads;
 await page.locator('[data-ta-live-view="sim:acrally"]').first().click();
 await expect(page.locator('.ta-challenge')).toHaveCount(1);
 await expect(page.locator('.ta-detail-stats')).toContainText('1:20.500');
 await expect(page.locator('.ta-action-strip .ta-submit')).toBeVisible();
 expect(await page.locator('.ta-action-strip').evaluate(el=>el.getBoundingClientRect().bottom<=el.nextElementSibling.getBoundingClientRect().top+1)).toBeTruthy();
 await page.locator('[data-ta-live-view="sim:ams2"]').first().click();
 await expect(page.locator('.ta-challenge')).toHaveCount(1);
 await expect(page.locator('.ta-simulator-banner')).toHaveAttribute('src','/images/time-attack/ams2-time-attack.webp');
 await page.locator('[data-ta-live-view="current"]').click();
 await expect(page.locator('.ta-challenge')).toHaveCount(2);
 expect(reads).toBe(before);
});
