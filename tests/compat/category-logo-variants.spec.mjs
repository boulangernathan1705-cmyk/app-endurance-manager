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

test('LMU P2 badges show the championship beside the P2 logo without renaming the category',async({page})=>{
  await page.goto('/lmu/');
  const result=await page.evaluate(async()=>{
    const {badge,eventBadge}=await import('/front/app/core.mjs');
    const {GAME_CATALOGS}=await import('/shared/catalog.mjs');
    const read=html=>{
      const template=document.createElement('template');template.innerHTML=html;
      const root=template.content.firstElementChild;
      return {text:(root.querySelector('.calendar-category-name,.event-category-copy strong')||root.querySelector(':scope > span:last-child'))?.textContent?.trim(),alt:root.querySelector('img')?.alt,src:root.querySelector('img')?.getAttribute('src'),tip:root.title||root.dataset.tip||''};
    };
    return {
      lmu:['LMP2 ELMS','LMP2 WEC'].map(category=>({
        category,original:GAME_CATALOGS.lmu.categories[category].image,
        normal:read(badge(category,'lmu')),compact:read(badge(category,'lmu',{compact:true})),count:read(eventBadge(category,2,'lmu'))
      })),
      ir:read(badge('LMP2 P217','iracing',{compact:true})),
      hyper:read(badge('Hypercar','lmu'))
    };
  });
  for (const [index,item] of result.lmu.entries()){
    const label=index===0?'ELMS':'WEC';
    expect(item.original).toBe('LMP2.png');
    for (const variant of [item.normal,item.compact,item.count]){
      expect(variant).toMatchObject({alt:'P2',src:'/images/LMP2.png'});
      expect(variant.tip).toContain(item.category);
    }
    expect(item.normal.text).toBe(label);
    expect(item.compact.text).toBe(label);
    expect(item.count.text).toBe(label);
  }
  expect(result.ir.text).toBe('LMP2');
  expect(result.hyper.text).toBe('Hypercar');
});
