import {test, expect} from '@playwright/test';

for (const width of [390, 1440]) test('LMU Solo shares calendar cards and shows one site banner at '+width+'px', async ({page}) => {
  await page.setViewportSize({width,height:900});
  const now=Date.parse('2026-12-16T10:00:00Z');
  await page.clock.setFixedTime(now);
  const race={name:'LMGT3 Fixed',circuit:'spa',track:'Spa (WEC)',categories:['GT3'],durationMinutes:20,grid:20,tyres:8,setup:'fixed'};
  const weekly={weeks:[{weekStart:'2026-12-15',daily:{bronze:{cadence:'every 12min',races:[race]}},weekly:[]}],updatedAt:now};
  await page.route('**/api/**',route=>{
    const path=new URL(route.request().url()).pathname;
    let data={ok:true};
    if(path==='/api/session')data={user:{id:'111111111111111111',name:'Nathan',communityIntroSeen:true},access:'member',permissions:['access','endurance'],community:{id:'test',slug:'test',name:'Test',appearance:{}},communities:[],lmuWeeklySolo:true};
    else if(path==='/api/lmu/weekly-solo')data=weekly;
    else if(['/api/races','/api/events'].includes(path))data={events:[]};
    else if(path==='/api/participants')data={participants:[]};
    else if(path.includes('/notifications'))data={notifications:[],unread:0};
    return route.fulfill({json:data});
  });
  await page.addInitScript(()=>localStorage.setItem('endurance_manager_locale','fr'));
  await page.goto('/lmu/#courses-solo');
  const card=page.locator('#app .lmu-solo-card.calendar-universal-card[data-lmu-open-race]');
  await expect(card).toHaveCount(1);
  await expect(card).toBeVisible();
  await expect(page.locator('header.site-hero')).toHaveCount(1);
  await expect(page.locator('#app header')).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
  await card.click();
  await expect(page.locator('#app .lmu-solo-detail-header')).toHaveCount(1);
  await expect(page.locator('#app .lmu-solo-detail-header')).toBeVisible();
  await expect(page.locator('header.site-hero')).toHaveCount(1);
  await expect(page.locator('#app header')).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
  await page.locator('[data-lmu-back]').click();
  await expect(card).toBeVisible();
});
