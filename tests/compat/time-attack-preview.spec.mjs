import {test,expect} from '@playwright/test';

for(const width of [2560,1440,1024,768,430,390,375,360,320])test('TDZ Time Attack dev preview at '+width+'px',async({page})=>{
  await page.setViewportSize({width,height:900});
  const errors=[],writes=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/api/**',route=>{
    const request=route.request(),url=new URL(request.url());
    if(request.method()!=='GET'&&url.pathname.includes('time-attack'))writes.push(url.pathname);
    let data={ok:true};
    if(url.pathname==='/api/session')data={user:{id:'111111111111111111',name:'Pilote test',communityIntroSeen:true},access:'member',permissions:['access','admin'],soloRaces:true,eventTdz:true,timeAttackPreview:true,combos:true,community:{id:'test',slug:'test',name:'Test',appearance:{logoUrl:'/not-tdz-logo.png'}},communities:[]};
    else if(['/api/events','/api/races'].includes(url.pathname))data={events:[]};
    else if(url.pathname==='/api/participants')data={participants:[]};
    else if(url.pathname.includes('notifications'))data={notifications:[],unread:0};
    return route.fulfill({contentType:'application/json',body:JSON.stringify(data)});
  });
  await page.addInitScript(()=>{localStorage.setItem('endurance_manager_locale','fr');document.cookie='em_sim=lmu; Path=/';});
  await page.route('https://cdn.discordapp.com/icons/974662616112840746/fd1f0b09e2cde15452708f12f04e9661.png?size=256', route=>route.fulfill({contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR2kAAAAASUVORK5CYII=','base64')}));
  await page.goto('/lmu/#time-attack');
  await expect(page.locator('.ta-hero')).toContainText('Cadwell Park');
  await expect(page.locator('.ta-line:not(.ta-table-head)')).toHaveCount(12);
  await expect(page.locator('.ta-podium, .ta-reference, .ta-prev')).toHaveCount(0);
  await expect(page.locator('.ta-mark .ta-academy')).toContainText('TONDEUZ AGAZON Driver Academy');
  await expect(page.locator('.ta-academy .ta-community-logo')).toHaveAttribute('src','https://cdn.discordapp.com/icons/974662616112840746/fd1f0b09e2cde15452708f12f04e9661.png?size=256');
  await expect(page.locator('.ta-table-head [role=columnheader]')).toHaveText(['Pos.','Pilote','Chrono','Écart P1']);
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
  await page.getByRole('button',{name:'Défi du mois',exact:true}).click();
  await expect(page.locator('.ta-own')).toContainText('1:20.500');
  expect(await page.locator('.ta-page').evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBeTruthy();
  if(width<=760){const bar=page.locator('.tab-bar');await expect(bar).toBeVisible();expect(await bar.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();}
  expect(errors).toEqual([]);
  expect(writes).toEqual([]);
});
