import {test,expect} from '@playwright/test';
import {parisMonth} from '../../shared/season.mjs';
const month=parisMonth();
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR2kAAAAASUVORK5CYII=';
async function fixture(page,{count=2,pilots=50,manager=false}={}){
 const errors=[],calls=[],writes=[];page.on('pageerror',e=>errors.push(e.message));
 let challenges=['ams2','acrally','acc'].slice(0,count).map((sim,index)=>({month,sim,car:'Voiture de compétition avec un nom particulièrement long',circuit:'Circuit ou rallye au nom particulièrement long pour vérifier le retour à la ligne',layout:index===1?'Spéciale avec un nom très long':'Tracé complet',dlc:index===1,description:'',photos:[],version:1,entries:Array.from({length:pilots},(_,i)=>({id:i===4?'self':'pilot-'+i,name:i===4?'Pilote connecté':'Pilote '+i+' au nom particulièrement long',ms:80500+i*123,...(i===0?{avatarUrl:'https://cdn.discordapp.com/ta-avatar.png'}:{})}))}));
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
 await page.goto('/lmu/#time-attack');await expect(page.locator('.ta-page')).toBeVisible();return {errors,calls,writes};
}

// Retain coverage for large standings and narrow viewports after the rollback.
for(const width of [320,360,390,430,760,761,1024,1440])test('stable Time Attack layout and full standings at '+width,async({page})=>{
 await page.setViewportSize({width,height:900});const {errors}=await fixture(page,{count:3,pilots:50});
 const cards=page.locator('.ta-challenge');await expect(cards).toHaveCount(3);
 await expect(page.locator('.ta-simulator-banner,.ta-native-menu,.ta-shortcuts')).toHaveCount(0);
 for(const card of await cards.all()){
  await expect(card.locator('.ta-line:not(.ta-table-head)')).toHaveCount(50);
  await expect(card.locator('.ta-own')).toContainText('Pilote connecté');
  await expect(card.locator('.ta-line:not(.ta-table-head)').nth(1).locator('.ta-gap')).toHaveText('+0.123');
  await expect(card.locator('.ta-submit')).toBeVisible();
 }
 expect(await page.locator('.ta-page').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
 expect(errors).toEqual([]);
});
for(const [count,pilots] of [[0,0],[1,0],[1,1],[2,8]])test('stable challenge count '+count+' and pilots '+pilots,async({page})=>{
 const {errors}=await fixture(page,{count,pilots});await expect(page.locator('.ta-challenge')).toHaveCount(count);
 if(!count)await expect(page.locator('.ta-page')).toContainText('Aucun combo publié');
 else await expect(page.locator('.ta-line:not(.ta-table-head)')).toHaveCount(count*pilots);
 await expect(page.getByRole('button',{name:'Gestion',exact:true})).toHaveCount(0);expect(errors).toEqual([]);
});
test('stable lap entry and archives',async({page})=>{
 const {writes,errors}=await fixture(page);const card=page.locator('.ta-challenge').first();
 await card.getByRole('button',{name:'Améliorer mon chrono'}).click();
 await card.locator('[data-ta-lap]').fill('120500');
 await card.getByRole('button',{name:'Enregistrer',exact:true}).click();
 await expect(card.locator('.ta-own .ta-time')).toHaveText('1:20.500');
 await card.getByRole('button',{name:'Améliorer mon chrono'}).click();
 await card.locator('[data-ta-lap]').fill('119000');
 await card.getByRole('button',{name:'Enregistrer',exact:true}).click();
 await expect(card.locator('.ta-own .ta-time')).toHaveText('1:19.000');expect(writes.map(w=>w.ms)).toEqual([80500,79000]);
 await page.getByRole('button',{name:'Archives',exact:true}).click();await expect(page.locator('.ta-challenge')).toHaveCount(1);await expect(page.locator('.ta-deadline')).toContainText('lecture seule');await expect(page.locator('.ta-submit')).toHaveCount(0);expect(errors).toEqual([]);
});
