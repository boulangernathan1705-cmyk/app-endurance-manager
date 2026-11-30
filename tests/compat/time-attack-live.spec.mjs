import {test,expect} from '@playwright/test';
import {parisMonth} from '../../shared/season.mjs';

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
 await page.locator('.ta-manage > summary').click();
 await page.locator('[name=car]').fill(challenge.car);
 await page.locator('[name=circuit]').fill(challenge.circuit);
 await page.locator('[name=sim]').selectOption('ams2');
 await page.getByRole('button',{name:'Enregistrer le combo'}).click();
 await expect(page.locator('.ta-hero')).toContainText(challenge.circuit);
 await expect(page.locator('.ta-preview-note')).toHaveCount(0);
 await expect(page.locator('.ta-line:not(.ta-table-head)')).toHaveCount(0);
 await page.getByRole('button',{name:'Ajouter mon chrono'}).click();
 await page.locator('#ta-lap').fill('120500');
 await page.getByRole('button',{name:'Enregistrer',exact:true}).click();
 await expect(page.locator('.ta-own')).toContainText('1:20.500');
 await page.reload();
 await expect(page.locator('.ta-own')).toContainText('1:20.500');
 expect(writes[1]).toEqual({month,version:1,ms:80500});
});
