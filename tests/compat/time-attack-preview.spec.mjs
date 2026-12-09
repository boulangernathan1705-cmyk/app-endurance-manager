import {test,expect} from '@playwright/test';
import {weekStart} from '../../front/week-days.mjs';

for(const width of [3440,2560,1920,1536,1440,1280,1024,768,430,390,375,360,320])test('TDZ Time Attack dev preview at '+width+'px',async({page})=>{
  await page.setViewportSize({width,height:900});
  const errors=[],writes=[];
  const oldStart=(weekStart(Date.now(),-1)+1)*86400000+18*3600000;
  const oldRace={id:'review-demo',name:'Sprint test terminé',format:'solo',eventType:'private',sim:'lmu',circuit:'monza',access:'open',durationMinutes:45,durationHours:1,categories:['GT3'],details:{type:'OPEN'},communityId:'test',departures:[{id:'review-start',date:new Date(oldStart).toISOString().slice(0,10),time:'19:00',startsAt:oldStart,availability:[],crews:[]}]};
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/api/**',route=>{
    const request=route.request(),url=new URL(request.url());
    if(request.method()!=='GET'&&url.pathname.includes('time-attack'))writes.push(url.pathname);
    let data={ok:true};
    if(url.pathname==='/api/session')data={user:{id:'111111111111111111',name:'Pilote test',communityIntroSeen:true},access:'member',permissions:['access','admin','crews'],eventReviews:true,soloRaces:true,eventTdz:true,timeAttackPreview:true,combos:true,community:{id:'test',slug:'test',name:'Test',appearance:{logoUrl:'/not-tdz-logo.png'}},communities:[{id:'test',slug:'test',logoUrl:'/not-tdz-logo.png'},{id:'tdz',slug:'tdz',logoUrl:'/tdz-test-logo.png'}]};
    else if(['/api/events','/api/races'].includes(url.pathname))data={events:url.searchParams.get('scope')==='archived'&&url.searchParams.get('game')==='lmu'?[oldRace]:[]};
    else if(url.pathname==='/api/event-reviews/feed')data={items:[{id:'review-demo',name:'Sprint test',game:'lmu',opensAt:Date.now()-86400000,activity:Date.now()-3600000,average:4.5,count:4,comments:3,canRead:true,preview:{author:'Pilote test',text:'Belle course !'}}],more:false,nextOffset:0};
    else if(url.pathname==='/api/participants')data={participants:[]};
    else if(url.pathname.includes('notifications'))data={notifications:[],unread:0};
    return route.fulfill({contentType:'application/json',body:JSON.stringify(data)});
  });
  await page.addInitScript(()=>{localStorage.setItem('endurance_manager_locale','fr');document.cookie='em_sim=lmu; Path=/';});
  await page.route('**/tdz-test-logo.png', route=>route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR2kAAAAASUVORK5CYII=','base64')}));
  await page.goto('/lmu/#time-attack');
  await expect(page.locator('.ta-hero')).toContainText('Cadwell Park');
  await expect(page.locator('.ta-deadline')).toBeVisible();
  await expect(page.locator('.ta-line:not(.ta-table-head)')).toHaveCount(12);
  await expect(page.locator('.ta-podium, .ta-reference, .ta-prev')).toHaveCount(0);
  await expect(page.locator('.ta-mark .ta-academy')).toContainText('TONDEUZ AGAZON Driver Academy');
  await expect(page.locator('.ta-academy .ta-community-logo')).toHaveAttribute('src','/tdz-test-logo.png');
  await expect(page.locator('.ta-table-head [role=columnheader]')).toHaveText(['Pos.','Pilote','Chrono','Écart leader']);
  await expect(page.locator('.ta-line:not(.ta-table-head)').nth(1).locator('.ta-gap')).toHaveText('+0.099');
  const [hero,board]=await Promise.all([page.locator('.ta-hero').boundingBox(),page.locator('.ta-board').boundingBox()]);
  if(width>=980){expect(board.x).toBeGreaterThan(hero.x+hero.width-1);expect(Math.abs(board.y-hero.y)).toBeLessThan(3);}else{expect(board.y).toBeGreaterThan(hero.y+hero.height-1);}
  await page.getByRole('button',{name:'Ajouter mon chrono',exact:true}).click();
  await expect(page.locator('#ta-lap')).toHaveAttribute('inputmode','numeric');
  await page.locator('#ta-lap').pressSequentially('120500');
  await expect(page.locator('#ta-lap')).toHaveValue('1:20.500');
  await page.locator('#ta-lap').press('Backspace');
  await expect(page.locator('#ta-lap')).toHaveValue('1:20.50');
  await page.locator('#ta-lap').pressSequentially('0');
  await expect(page.locator('#ta-lap')).toHaveValue('1:20.500');
  await page.getByRole('button',{name:'Enregistrer',exact:true}).click();
  await expect(page.locator('.ta-line:not(.ta-table-head)').first()).toContainText('Pilote test');
  await expect(page.locator('.ta-line:not(.ta-table-head)').first()).toContainText('1:20.500');
  await expect(page.locator('.ta-line:not(.ta-table-head)').nth(1).locator('.ta-gap')).toHaveText('+0.317');
  await page.getByRole('button',{name:'Améliorer mon chrono',exact:true}).click();
  await page.locator('#ta-lap').fill('160000');
  await page.getByRole('button',{name:'Enregistrer',exact:true}).click();
  await expect(page.locator('#ta-lap')).toHaveValue('1:60.000');
  await page.locator('#ta-lap').fill('1:24.000');
  await expect(page.locator('#ta-lap')).toHaveValue('1:24.000');
  await page.getByRole('button',{name:'Enregistrer',exact:true}).click();
  await expect(page.locator('.ta-own')).toContainText('1:20.500');
  await page.getByRole('button',{name:'Archives',exact:true}).click();
  await expect(page.locator('.ta-line:not(.ta-table-head)')).toHaveCount(12);
  await expect(page.locator('.ta-own')).toHaveCount(0);
  await expect(page.locator('[data-ta-archive]')).toHaveValue('2026-09');
  await expect(page.locator('[data-ta-open]')).toHaveCount(0);
  await page.getByRole('button',{name:'Défi du mois',exact:true}).click();
  await expect(page.locator('.ta-own')).toContainText('1:20.500');
  expect(await page.locator('.ta-page').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBeTruthy();
  if(width<=760){const bar=page.locator('.tab-bar');await expect(bar).toBeVisible();expect(await bar.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();}
  await page.goto('/lmu/#accueil');
  await expect(page.locator('.home-side .ta-home-card')).toContainText('Cadwell Park');
  await expect(page.locator('.ta-home-card')).toContainText('TIME ATTACK');
  await expect(page.locator('#after-race')).toContainText('Sprint test');
  await expect(page.locator('.home-crews-box')).toBeVisible();
  const [week,shortcut,afterRace,crews]=await Promise.all([page.locator('.home-week').boundingBox(),page.locator('.ta-home-card').boundingBox(),page.locator('#after-race').boundingBox(),page.locator('.home-crews-box').boundingBox()]);
  if(width<=760||width>=1800){
    expect(afterRace.y).toBeGreaterThanOrEqual(shortcut.y+shortcut.height-1);
    expect(afterRace.y).toBeGreaterThanOrEqual(crews.y+crews.height-1);
  }
  if(width<1800){
    expect(afterRace.y).toBeGreaterThanOrEqual(week.y+week.height-1);
    expect(shortcut.y).toBeGreaterThanOrEqual(week.y+week.height-1);
  }
  if(width>=1280&&width<1800){
    expect(crews.x).toBeGreaterThanOrEqual(shortcut.x+shortcut.width-1);
    expect(afterRace.x).toBeGreaterThanOrEqual(crews.x+crews.width-1);
  }
  if(width>=1800)expect(shortcut.x).toBeGreaterThanOrEqual(week.x+week.width-1);
  await page.getByRole('button',{name:'Semaine précédente'}).click();
  const finished=page.locator('.week-block.is-past').filter({hasText:'Sprint test terminé'});
  await expect(finished).toBeVisible();
  await expect(finished.locator('.week-block-name')).toBeVisible();
  await expect(finished.locator('.week-block-circuit')).toBeVisible();
  await expect(finished.locator('.week-block-meta')).toContainText('Terminé');
  await expect(finished).toHaveCSS('filter','grayscale(0.85)');
  await expect(page.locator('.week-done')).toHaveCount(0);
  await page.locator('.ta-home-card').click();
  await expect(page.locator('.ta-page')).toBeVisible();
  expect(errors).toEqual([]);
  expect(writes).toEqual([]);
});
