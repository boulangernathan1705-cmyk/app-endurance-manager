import {test,expect} from '@playwright/test';
import {parisMonth} from '../../shared/season.mjs';
const month=parisMonth();
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR2kAAAAASUVORK5CYII=';
async function fixture(page,{count=2,pilots=50,manager=false,native=false}={}){
 const errors=[],calls=[],writes=[];page.on('pageerror',e=>errors.push(e.message));
 let challenges=['ams2','acrally','acc'].slice(0,count).map((sim,index)=>({month,sim,car:'Voiture de compétition avec un nom particulièrement long',circuit:'Circuit ou rallye au nom particulièrement long pour vérifier le retour à la ligne',layout:index===1?'Spéciale avec un nom très long':'Tracé complet',dlc:index===1,description:'',photos:[],version:1,entries:Array.from({length:pilots},(_,i)=>({id:i===4?'self':'pilot-'+i,name:i===4?'Pilote connecté':'Pilote '+i+' au nom particulièrement long',ms:80500+i*123,...(i===0?{avatarUrl:'https://cdn.discordapp.com/ta-avatar.png'}:{})}))}));
 if(native)challenges=challenges.map(c=>({...c,month:'2026-12',car:c.sim==='ams2'?'Sprint Race':'Subaru Impreza S3 de 1993',circuit:c.sim==='ams2'?'Jerez Moto':'Rally de Suède/ Spécial de Vargasen',layout:'',version:c.sim==='ams2'?3:5,description:c.sim==='acrally'?'Ransbysätter Sud  Variante 8/8':'',photos:Array.from({length:c.sim==='ams2'?1:4},()=>('data:image/png;base64,'+png))}));
 await page.route('**/ta-avatar.png',r=>r.fulfill({contentType:'image/png',body:Buffer.from(png,'base64')}));
 await page.route('**/api/**',async route=>{
  const req=route.request(),u=new URL(req.url());calls.push(u.pathname);let data={ok:true};
  if(u.pathname==='/api/session')data={user:{id:'111111111111111111',name:'Pilote connecté',communityIntroSeen:true},access:'member',permissions:['access',...(manager?['time_attack']:[])],soloRaces:true,eventTdz:true,timeAttackPreview:true,timeAttackLive:true,community:{id:'tdz',slug:'tdz',name:'TDZ'}};
  else if(['/api/events','/api/races'].includes(u.pathname))data={events:[]};
  else if(u.pathname==='/api/participants')data={participants:[]};
  else if(u.pathname.includes('notifications'))data={notifications:[],unread:0};
  else if(u.pathname.startsWith('/api/time-attack')){
   if(req.method()==='POST'){const input=req.postDataJSON();writes.push(input);challenges=challenges.map(c=>c.sim===input.sim?{...c,entries:[...c.entries.filter(r=>r.id!=='self'),{id:'self',name:'Pilote connecté',ms:input.ms}]}:c);}
   data=u.searchParams.has('sim')?{...challenges[0],month:'2026-01'}:{month,challenges,archives:count?[{...challenges[0],month:'2026-01'}]:[],upcoming:[]};
  }
  await route.fulfill({json:data});
 });
 await page.addInitScript(()=>{localStorage.setItem('endurance_manager_locale','fr');document.cookie='em_sim=lmu; Path=/';});
 await page.goto('/lmu/#time-attack');await expect(page.locator('.ta-live')).toBeVisible();return {errors,calls,writes};
}
for(const width of [320,360,390,430,760,761,1024,1440])test('complete standings and sticky shortcuts at '+width,async({page})=>{
 await page.setViewportSize({width,height:900});const {errors,calls}=await fixture(page,{count:3});
 const cards=page.locator('.ta-challenge');await expect(cards).toHaveCount(3);
 for(const card of await cards.all()){
  await expect(card.locator('.ta-line:not(.ta-table-head)')).toHaveCount(50);
  await expect(card.locator('.ta-avatar')).toHaveCount(50);
  await expect(card.locator('.ta-own')).toContainText('Pilote connecté');
  await expect(card.locator('.ta-avatar').nth(1)).toHaveText('P1');
  await expect(card.locator('.ta-line:not(.ta-table-head)').nth(1).locator('.ta-gap')).toHaveText('+0.123');
  expect(await card.locator('.ta-submit').evaluate(el=>el.getBoundingClientRect().top>el.previousElementSibling.getBoundingClientRect().top)).toBeTruthy();
  if(await card.locator('.ta-native-menu').count()){await expect(card.locator('.ta-simulator-banner,.ta-banner-signature,.ta-art')).toHaveCount(0);}else{await expect(card.locator('.ta-banner-signature')).toBeVisible();}
  expect(await card.locator('.ta-board').evaluate(el=>getComputedStyle(el).overflowY)).not.toMatch(/auto|scroll/);
 }
 if(process.env.TA_CAPTURES&&[390,1440].includes(width)){await page.screenshot({path:process.env.TA_CAPTURES+'/time-attack-'+width+'.png'});}
 await expect(cards.first().locator('.ta-avatar img')).toHaveAttribute('src','https://cdn.discordapp.com/ta-avatar.png');
 const shortcuts=page.locator('.ta-shortcuts');await expect(shortcuts.locator('[data-ta-jump]')).toHaveCount(4);
 const requestCount=calls.filter(p=>p==='/api/time-attack').length;
 await shortcuts.getByRole('button',{name:/AC Rally|AC RALLY/i}).click();
 await expect.poll(()=>cards.nth(1).evaluate(el=>Math.abs(el.getBoundingClientRect().top-parseFloat(getComputedStyle(el).scrollMarginTop)-(parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop)||0)))).toBeLessThan(3);
 expect(await shortcuts.evaluate(el=>el.getBoundingClientRect().top>=0)).toBeTruthy();
 await expect(cards).toHaveCount(3);
 await shortcuts.getByRole('button',{name:'Revenir en haut de page'}).click();await expect(page.locator('.ta-month-banner')).toBeInViewport();
 expect(calls.filter(p=>p==='/api/time-attack').length).toBe(requestCount);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
 expect(await page.locator('.ta-live').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
 expect(errors).toEqual([]);
});
for(const [count,pilots] of [[0,0],[1,0],[1,1],[2,8]])test('challenge count '+count+' and pilots '+pilots,async({page})=>{
 const {errors}=await fixture(page,{count,pilots});await expect(page.locator('.ta-challenge')).toHaveCount(count);
 if(!count)await expect(page.locator('.ta-live')).toContainText('Aucun combo publié');
 else {await expect(page.locator('.ta-line:not(.ta-table-head)')).toHaveCount(count*pilots);if(!pilots)await expect(page.locator('.ta-empty')).toContainText('Soyez le premier');}
 await expect(page.getByRole('button',{name:'Gestion',exact:true})).toHaveCount(0);expect(errors).toEqual([]);
});
test('quick entry, automatic formatting, improvement and read-only archives',async({page})=>{
 const {writes,errors}=await fixture(page);const card=page.locator('.ta-challenge').first();
 await card.locator('.ta-quick-entry').click();await expect(card.locator('[data-ta-lap]')).toBeFocused();
 await card.locator('[data-ta-lap]').fill('120500');await expect(card.locator('[data-ta-lap]')).toHaveValue('1:20.500');
 await card.getByRole('button',{name:'Enregistrer',exact:true}).click();await expect(card.locator('.ta-own .ta-time')).toHaveText('1:20.500');
 await card.getByRole('button',{name:'Améliorer mon chrono'}).click();await card.locator('[data-ta-lap]').fill('119000');await card.getByRole('button',{name:'Enregistrer',exact:true}).click();
 await expect(card.locator('.ta-own .ta-time')).toHaveText('1:19.000');expect(writes.map(w=>w.ms)).toEqual([80500,79000]);
 await page.getByRole('button',{name:'Archives',exact:true}).click();await expect(page.locator('.ta-challenge')).toHaveCount(1);await expect(page.locator('.ta-period')).toContainText('lecture seule');await expect(page.locator('.ta-submit')).toHaveCount(0);expect(errors).toEqual([]);
});

test('native menu trial preserves live TDZ standings and original screenshot access',async({page})=>{
 await page.setViewportSize({width:1440,height:900});const {errors}=await fixture(page,{native:true,pilots:8});
 const ams=page.locator('.ta-native-menu.ta-native-ams2'),rally=page.locator('.ta-native-menu.ta-native-acrally');
 await expect(ams).toContainText('Sprint Race');await expect(ams).toContainText('Jerez Moto');
 await expect(rally).toContainText('Vargasen');await expect(rally).toContainText('Ransbysätter Sud');
 await expect(page.locator('.ta-simulator-banner,.ta-banner-signature,.ta-art')).toHaveCount(0);
 const board=page.locator('.ta-native-ranking');await expect(board.locator('.ta-line:not(.ta-table-head)')).toHaveCount(8);
 await expect(board.locator('.ta-own')).toContainText('Pilote connecté');
 await rally.locator('.ta-native-capture').first().click();await expect(page.locator('.ta-image-dialog')).toBeVisible();
 await page.locator('[data-ta-close-image]').click();await expect(page.locator('.ta-image-dialog')).not.toBeVisible();
 for(const width of [320,390,1440]){await page.setViewportSize({width,height:900});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();}
 expect(errors).toEqual([]);
});

test('native layout remains active without photos, for unrelated month and versions',async({page})=>{
 await fixture(page,{count:2,pilots:2});
 await expect(page.locator('.ta-native-menu')).toHaveCount(2);
 await expect(page.locator('.ta-simulator-banner,.ta-banner-signature,.ta-art')).toHaveCount(0);
 await expect(page.locator('.ta-native-ranking')).toBeVisible();
 await expect(page.locator('.ta-native-capture')).toHaveCount(0);
});
