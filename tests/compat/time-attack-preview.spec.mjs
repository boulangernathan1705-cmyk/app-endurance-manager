import {test,expect} from '@playwright/test';

for(const width of [1440,390])test('TDZ Time Attack dev preview at '+width+'px',async({page})=>{
  await page.setViewportSize({width,height:900});
  const errors=[],writes=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/api/**',route=>{
    const request=route.request(),url=new URL(request.url());
    if(request.method()!=='GET'&&url.pathname.includes('time-attack'))writes.push(url.pathname);
    let data={ok:true};
    if(url.pathname==='/api/session')data={user:{id:'111111111111111111',name:'Pilote test',communityIntroSeen:true},access:'member',permissions:['access','admin'],soloRaces:true,eventTdz:true,timeAttackPreview:true,community:{id:'tdz',slug:'tdz',name:'TDZ',appearance:{}},communities:[]};
    else if(['/api/events','/api/races'].includes(url.pathname))data={events:[]};
    else if(url.pathname==='/api/participants')data={participants:[]};
    else if(url.pathname.includes('notifications'))data={notifications:[],unread:0};
    return route.fulfill({contentType:'application/json',body:JSON.stringify(data)});
  });
  await page.addInitScript(()=>{localStorage.setItem('endurance_manager_locale','fr');document.cookie='em_sim=lmu; Path=/';});
  await page.goto('/lmu/#time-attack');
  await expect(page.locator('.ta-hero')).toContainText('Cadwell Park');
  await expect(page.locator('.ta-line:not(.ta-table-head)')).toHaveCount(12);
  await page.getByRole('button',{name:'Ajouter mon chrono',exact:true}).click();
  await page.locator('#ta-lap').fill('1:20.500');
  await page.getByRole('button',{name:'Enregistrer',exact:true}).click();
  await expect(page.locator('.ta-line:not(.ta-table-head)').first()).toContainText('Pilote test');
  await expect(page.locator('.ta-line:not(.ta-table-head)').first()).toContainText('1:20.500');
  await page.getByRole('button',{name:'Ajouter mon chrono',exact:true}).click();
  await page.locator('#ta-lap').fill('1:24.000');
  await page.getByRole('button',{name:'Enregistrer',exact:true}).click();
  await expect(page.locator('.ta-own')).toContainText('1:20.500');
  await page.getByRole('button',{name:'Archives',exact:true}).click();
  await expect(page.locator('.ta-line:not(.ta-table-head)')).toHaveCount(12);
  await expect(page.locator('.ta-own')).toHaveCount(0);
  await page.getByRole('button',{name:'Défi du mois',exact:true}).click();
  await expect(page.locator('.ta-own')).toContainText('1:20.500');
  expect(await page.locator('.ta-page').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
  expect(errors).toEqual([]);
  expect(writes).toEqual([]);
});
