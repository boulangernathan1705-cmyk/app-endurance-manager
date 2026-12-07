import {test,expect} from '@playwright/test';

test('category badges use compact LMU assets without changing the original catalog images',async({page,request})=>{
  await page.goto('/lmu/');
  const badges=await page.evaluate(async()=>{
    const {logo}=await import('/front/app/core.mjs');
    const {GAME_CATALOGS}=await import('/shared/catalog.mjs');
    return ['LMP3','GT3','GTE','Hypercar','LMP2 WEC'].map(category=>{
      const template=document.createElement('template');
      template.innerHTML=logo(category,'lmu');
      return {category,src:template.content.querySelector('img')?.getAttribute('src'),original:GAME_CATALOGS.lmu.categories[category].image};
    });
  });
  const expected=['P3.webp','GT3.webp','GTE.webp','HC.png','LMP2.png'];
  for(const [index,badge] of badges.entries()){
    expect(badge.original).toBe(expected[index]);
    expect(badge.src).toBe('/images/'+(index<3?'category-small/':'')+expected[index]);
    if(index>=3)continue;
    const image=await request.get(badge.src);
    expect(image.ok()).toBe(true);
    expect((await image.body()).length).toBeLessThanOrEqual(20000);
  }
  const iracing=await page.evaluate(async()=>{const {logo}=await import('/front/app/core.mjs');return logo('GT3','iracing');});
  expect(iracing).toContain('/images/iracing-gt3.svg');
});
