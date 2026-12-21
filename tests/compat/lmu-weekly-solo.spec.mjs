import {test, expect} from '@playwright/test';

const now = Date.parse('2026-12-16T10:00:00Z');
const race = {name:'LMGT3 Fixed',circuit:'spa',trackRaw:'Spa (WEC)',categories:['GT3'],durationMinutes:20,grid:20,tyres:8,setup:'fixed',every:'12min',assists:'high',tyreWarmers:true,trackLimits:'strict',fuelNote:'70% VE'};
const gold = [
  {...race,name:'Hypercar rapide',every:'30min',categories:['Hypercar'],assists:'none'},
  {...race,name:'Endurance sprint',every:'45min',categories:['Hypercar','GT3','LMP2 WEC'],assists:'low'}
];
const hebdo = {name:'WEC Weekly',circuit:'spa-endurance',categories:['Hypercar','GT3'],durationMinutes:60,starts:[Date.parse('2026-12-18T23:30:00Z'),Date.parse('2026-12-20T15:00:00Z')],requirement:'Gold 2 SR',weather:'mixed',weatherNote:'Pluie possible en fin de course',trackLimitsRaw:'Strict (8 pts)',fuelNote:'70% VE; exception réservoir limité au Mans'};
const rounds = [
  {weekNumber:1,weekStart:'2026-12-08',circuit:'fuji-classic',durationMinutes:45},
  {weekNumber:2,weekStart:'2026-12-15',circuit:'watkins-glen',durationMinutes:60},
  {weekNumber:3,weekStart:'2026-12-22',circuit:'watkins-glen-short',durationMinutes:90}
];
const solo = {name:'Golden Hour GTs',requirement:'Bronze 2 SR',categories:['GT3'],durationMinutes:60,totalRounds:3,rounds,setup:'open',tyres:8,trackLimitsRaw:'strict (5 pts)',attempts:3,dropRounds:0,splitSize:'Max supported at layout',fuelRaw:'70% VE, 1x (default), exception Le Mans',sessionLengths:'3min Practice, 12min Private Quali, 60min Races',scheduleRules:[{days:[2,6],times:[{h:15,min:0},{h:17,min:0}]}]};
const team = {name:'ELMS US Tour',requirement:'Lineup Bronze 2 SR; player B2 SR, no Rookie or Warning badges',categories:['LMP2 ELMS','LMP3','GT3'],setup:'open',tyresRaw:'4h race: 10, 6h race: 16',rounds:[
  {weekNumber:2,weekStart:'2026-12-22',circuit:'road-atlanta',durationMinutes:240,tyres:10,starts:[Date.parse('2026-12-26T01:00:00Z'),Date.parse('2026-12-27T15:00:00Z')],eventId:'11111111-2222-4333-8444-555555555555'},
  {weekNumber:4,weekStart:'2027-01-05',circuit:'daytona',durationMinutes:360,starts:[]}
]};
const season = {season:14,startDate:'2026-12-08',endDate:'2027-01-12',soloChampionships:[solo,{...solo,name:'Deuxième série',rounds:[rounds[2]]}],teamChampionships:[team]};
const weekly = {weeks:[
  {weekStart:'2026-12-22',daily:{gold:{cadence:'Toutes les 30min / 45min',races:gold}},weekly:[]},
  {weekStart:'2026-12-15',daily:{bronze:{cadence:'every 12min',races:[race]},silver:{races:[{...race,name:'Circuit inconnu',circuit:'',trackRaw:'Circuit futur (Variante B)',every:'',assists:null}]}},weekly:[hebdo]},
  {weekStart:'2026-12-29',daily:{},weekly:[]}
],season,updatedAt:now};
async function setup(page,width,data=weekly,clock=now) {
  await page.setViewportSize({width,height:900});
  await page.clock.setFixedTime(clock);
  await page.route('https://commons.wikimedia.org/wiki/Special:Redirect/file/**', route=>route.fulfill({contentType:'image/svg+xml',path:'images/circuits/track-placeholder.svg'}));
  await page.route('**/api/**',route=>{
    const path=new URL(route.request().url()).pathname;
    let payload={ok:true};
    if(path==='/api/session')payload={user:{id:'111111111111111111',name:'Nathan',communityIntroSeen:true},access:'member',permissions:['access','endurance'],community:{id:'test',slug:'test',name:'Test',appearance:{}},communities:[],lmuWeeklySolo:true};
    else if(path==='/api/lmu/weekly-solo')payload=data;
    else if(['/api/races','/api/events'].includes(path))payload={events:[]};
    else if(path==='/api/participants')payload={participants:[]};
    else if(path.includes('/notifications'))payload={notifications:[],unread:0};
    return route.fulfill({json:payload});
  });
  await page.addInitScript(()=>localStorage.setItem('endurance_manager_locale','fr'));
  await page.goto('/lmu/#courses-solo');
}
async function noOverflow(page,width) {
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1);
  const clipped = await page.locator('.lmu-solo-page :is(.solo-card-main,.solo-card-stat,.solo-hero-copy,.solo-rules > span,.solo-stats > span,.solo-round-text,.solo-now,.solo-week,.solo-tier,.champ-hero-copy,.champ-facts dt,.champ-facts dd,.champ-start)').evaluateAll(nodes=>nodes.filter(n=>n.scrollWidth>n.clientWidth+2).map(n=>({text:n.textContent,width:n.clientWidth,scroll:n.scrollWidth})));
  expect(clipped).toEqual([]);
}
const rule = (root,label) => root.locator('.solo-rules > span,.champ-facts > div').filter({has:root.page().locator('small,dt',{hasText:new RegExp(`^${label}$`)})}).locator('b,dd');
for (const width of [320,390,768,1024,1440,3440]) test('Solo LMU : semaine, fiches, championnats et manches à '+width+'px', async ({page}) => {
  // This scenario navigates all four screens, multiple weeks and every round. On
  // emulated iPhone at an ultrawide viewport the complete journey can exceed 30s.
  test.setTimeout(60_000);
  await setup(page,width);
  const root=page.locator('.lmu-solo-page');
  const cards=root.locator('[data-lmu-open-race]');
  await expect(cards).toHaveCount(3);
  await expect(root.locator('.solo-week')).toContainText('Cette semaine');
  await expect(cards.first().locator('.solo-card-cadence')).toContainText('Départ toutes les');
  await expect(cards.first().locator('.solo-card-cadence b')).toHaveText('12 min');
  await expect(cards.first()).toContainText('Circuit de Spa-Francorchamps (WEC)');
  await expect(cards.first().locator('.endurance-card-head')).toHaveCount(1);
  await expect(cards.nth(1)).toContainText('Circuit futur (Variante B)');
  await expect(cards.nth(1)).toContainText('Fréquence non renseignée');
  // One race in a level: all its rules go in the table above it, not in the card.
  await expect(root.locator('.solo-section').first().locator('.solo-rules')).toContainText('Fixes');
  await expect(cards.first().locator('.solo-card-facts')).toHaveCount(0);
  await expect(root.locator('.solo-level-head').first()).toContainText('SR Bronze');
  await expect(root.locator('[data-lmu-week]').first()).toBeDisabled();
  await expect(page.locator('header.site-hero')).toHaveCount(1);
  await noOverflow(page,width);
  await cards.first().click();
  await expect(root.locator('.solo-hero h1')).toHaveText('LMGT3 Fixe');
  await expect(root.locator('.solo-hero')).toContainText('SR Bronze · Daily');
  await expect(root.locator('.solo-hero img[data-circuit=spa]')).toHaveAttribute('src', /Spa-Francorchamps%20of%20Belgium\.svg$/);
  await expect(root.locator('.solo-hero img[data-circuit=spa]')).toBeVisible();
  await expect.poll(async()=> (await root.locator('.solo-hero img[data-circuit=spa]').boundingBox())?.width ?? 0).toBeGreaterThan(40);
  await expect(root.locator('.solo-stats .is-hot')).toContainText('12 min');
  await expect(rule(root,'Pneus')).toHaveText('8');
  await expect(rule(root,'Grille')).toHaveText('20 voitures');
  await expect(rule(root,'Énergie')).toHaveText('70 % VE');
  await expect(root.locator('.topic-review-details')).toHaveCount(1);
  await noOverflow(page,width);
  await root.locator('[data-lmu-back]').click();
  await root.locator('[data-lmu-tier=weekly]').click();
  await expect(cards).toHaveCount(1);
  await expect(cards.first().locator('.solo-card-cadence b')).toHaveText('2 départs');
  await expect(cards.first()).toContainText('00h30');
  await expect(cards.first()).toContainText('16h');
  await expect(cards.first()).toContainText('Spa-Francorchamps (Endurance)');
  await cards.first().click();
  await expect(root.locator('.solo-starts')).toContainText('00h30');
  await expect(root.locator('.solo-starts')).toContainText('16h');
  await expect(root.locator('.solo-weather-line')).toContainText('Pluie possible en fin de course');
  await expect(rule(root,'Limites de piste')).toContainText('8 pts');
  await expect(rule(root,'Énergie')).toContainText('exception réservoir');
  await noOverflow(page,width);
  await root.locator('[data-lmu-back]').click();
  await expect(root.locator('[data-lmu-tier=weekly]')).toHaveAttribute('aria-pressed','true');
  await root.locator('[data-lmu-tier=all]').click();
  await root.getByRole('button',{name:'Semaine suivante'}).click();
  await expect(root.locator('.solo-week')).toContainText('Semaine prochaine');
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(0).locator('.solo-card-cadence b')).toHaveText('30 min');
  await expect(cards.nth(1).locator('.solo-card-cadence b')).toHaveText('45 min');
  await expect(root.locator('.solo-rules')).toContainText('Fixes');
  await expect(root.locator('.solo-rules')).not.toContainText('Aides');
  await expect(cards.nth(0)).not.toContainText('Réglages fixes');
  await expect(cards.nth(0)).toContainText('Aucune aide');
  await expect(cards.nth(1)).toContainText('Aides faibles');
  await expect(cards.nth(1).locator('.event-category-badge')).toHaveCount(3);
  expect(await root.locator('.solo-race-grid').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(1);
  await noOverflow(page,width);
  await root.getByRole('button',{name:'Semaine suivante'}).click();
  await expect(root.locator('.lmu-solo-empty')).toContainText('Aucune course annoncée pour cette semaine');
  await root.locator('[data-lmu-tab=championships]').click();
  const champs=root.locator('.lmu-champ');
  await expect(root.locator('.solo-top')).toContainText('Saison 14');
  await expect(root.locator('.solo-top')).toContainText('8 déc. 2026 – 12 janv. 2027');
  await expect(champs).toHaveCount(3);
  await expect(root.locator('.solo-note').first()).toContainText('du mardi au lundi');
  await expect(champs.first().locator('.solo-now')).toContainText('Manche 2/3 en cours');
  await expect(champs.first().locator('.solo-now')).toContainText("Jusqu'au 21 déc.");
  // The list shows only the round in progress and the next one; all rounds are on the championship page.
  await expect(champs.first().locator('.solo-round')).toHaveCount(2);
  await expect(champs.first().locator('.solo-round.is-past')).toHaveCount(0);
  await expect(champs.first().locator('.solo-round.is-current')).toContainText('15–21 déc.');
  await expect(champs.first().locator('.solo-round.is-next')).toContainText('prochaine');
  // A team round is « en cours » until its race, like a Solo round during its week.
  // Team rounds in season weeks 2 and 4 are rounds 1 and 2.
  await expect(champs.nth(2).locator('.solo-now')).toContainText('Manche 1/2 en cours');
  await expect(champs.nth(2).locator('.solo-now')).toContainText('26 déc.');
  await expect(champs.nth(2).locator('.solo-champ-kicker')).toContainText('pilote SR Bronze 2, sans badge débutant ni avertissement');
  await expect(champs.nth(2).locator('.solo-round.is-current')).toContainText('Manche 1 · en cours');
  await noOverflow(page,width);
  await root.locator('[data-lmu-champ-filter=solo]').click();
  await expect(champs).toHaveCount(2);
  await champs.first().locator('[data-lmu-round="3"]').first().click();
  await expect(root.locator('.champ-hero h1')).toHaveText('Golden Hour GTs');
  await expect(root.locator('.champ-status')).toContainText('Manche 3/3 · prochaine');
  await expect(root.locator('.champ-hero .solo-track-full')).toHaveText('Watkins Glen International (Short)');
  await expect(root.locator('.solo-round[data-lmu-round="2"]')).not.toContainText('(Short)');
  await expect(root.locator('.solo-round[data-lmu-round="3"]')).toHaveAttribute('aria-pressed','true');
  await expect(root.locator('.solo-round[data-lmu-round="3"]')).toHaveAttribute('title','Watkins Glen International (Short)');
  await expect(root.locator('.champ-hero img[data-circuit=watkins-glen-short]')).toBeVisible();
  await expect(root.locator('.champ-hero .endurance-card-duration')).toContainText('1 h 30');
  await expect(root.locator('.solo-starts')).toContainText('16h');
  await expect(rule(root,'Limites de piste')).toContainText('5 pts');
  await expect(rule(root,'Énergie')).toContainText('exception Le Mans');
  await expect(rule(root,'Manches joker')).toContainText('0');
  await expect(root.locator('.solo-champ-side .solo-round')).toHaveCount(3);
  await expect(root.locator('.champ-hero .endurance-card-head')).toHaveCount(1);
  await expect(root.locator('.champ-start-times .endurance-start-icon')).toHaveCount(2);
  const layout = await root.locator('.solo-champ-layout').evaluate(el=>({
    width:el.clientWidth,hero:el.querySelector('.champ-hero').getBoundingClientRect().toJSON(),
    side:el.querySelector('.solo-champ-side').getBoundingClientRect().toJSON(),
    main:el.querySelector('.solo-champ-main').getBoundingClientRect().toJSON()
  }));
  expect(layout.main.top).toBeGreaterThanOrEqual(layout.hero.bottom);
  if(layout.width>1000)expect(layout.side.left).toBeGreaterThanOrEqual(layout.hero.right);
  else {
    expect(layout.side.top).toBeGreaterThanOrEqual(layout.hero.bottom);
    expect(layout.main.top).toBeGreaterThanOrEqual(layout.side.bottom);
  }
  await noOverflow(page,width);
  await root.locator('.solo-round[data-lmu-round="2"]').click();
  await expect(root.locator('.champ-status')).toContainText('Manche 2/3 en cours');
  await expect(root.locator('.champ-hero .endurance-card-duration')).toContainText('1 h');
  await root.locator('.solo-round[data-lmu-round="1"]').click();
  await expect(root.locator('.champ-hero .solo-track-full')).toContainText('Fuji');
  await expect(root.locator('.solo-track-full')).toHaveText('Fuji Speedway (Classic – sans chicane)');
  const past = root.locator('.solo-round.is-past');
  await expect(past).toHaveCSS('opacity','1');
  await expect(past.locator('.solo-art')).toHaveCSS('opacity','0.55');
  await expect(root.locator('.champ-status')).toContainText('terminée');
  await expect(root.locator('.champ-hero .endurance-card-duration')).toContainText('45 min');
  await noOverflow(page,width);
  await root.locator('[data-lmu-back]').click();
  await expect(root.locator('[data-lmu-champ-filter=solo]')).toHaveAttribute('aria-pressed','true');
  await root.locator('[data-lmu-champ-filter=team]').click();
  await expect(champs).toHaveCount(1);
  await champs.first().locator('[data-lmu-round="2"]').first().click();
  await expect(root.locator('.solo-starts')).toContainText('02h');
  await expect(root.locator('.solo-starts')).toContainText('16h');
  await expect(rule(root,'Pneus')).toHaveText('10');
  await expect(root.getByRole('link',{name:'Ouvrir la fiche Endurance →'})).toHaveAttribute('href',/11111111-2222-4333-8444-555555555555/);
  await root.locator('.solo-round[data-lmu-round="4"]').click();
  await expect(rule(root,'Pneus')).toHaveText('16');
  await expect(root.locator('.solo-starts')).toContainText('Horaires à venir');
  await expect(root.getByRole('link',{name:'Ouvrir la fiche Endurance →'})).toHaveCount(0);
  await noOverflow(page,width);
});

test('Hebdo et championnat : conversion heure été et état vide', async ({page}) => {
  const summerHebdo={...hebdo,starts:[Date.parse('2027-07-02T23:30:00Z')]};
  await setup(page,390,{weeks:[{weekStart:'2027-06-29',daily:{},weekly:[summerHebdo]}],season:null},Date.parse('2027-07-01T10:00:00Z'));
  const root=page.locator('.lmu-solo-page');
  await expect(root.locator('[data-lmu-open-race]')).toContainText('01h30');
  await root.locator('[data-lmu-open-race]').click();
  await expect(root.locator('.solo-starts')).toContainText('01h30');
  await root.locator('[data-lmu-back]').click();
  await root.locator('[data-lmu-tab=championships]').click();
  await expect(root.locator('.lmu-solo-empty')).toContainText('Aucun championnat annoncé');
});


test('Hebdo sans départs datés : la cadence seule ne devient pas un nombre de départs', async ({page}) => {
  const cadenceOnly={name:'Cadence seule',circuit:'spa',durationMinutes:20,cadence:'Thu, Sat, Mon @ every hour',scheduleDays:[4,6,1]};
  await setup(page,390,{weeks:[{weekStart:'2026-12-15',daily:{},weekly:[cadenceOnly]}],season:null});
  const card=page.locator('.lmu-solo-page [data-lmu-open-race]');
  await expect(card.locator('.solo-card-cadence b')).toHaveText('—');
  await expect(card.locator('.solo-card-cadence')).toContainText('toutes les heures');
  await expect(card).not.toContainText('1 départ');
});

test('Finitions Solo : colonnes stables, huit manches équilibrées et sélection visible', async ({page}) => {
  const eight = Array.from({length:8},(_,i)=>({...rounds[i%rounds.length],weekNumber:i+1,
    weekStart:new Date(Date.parse('2026-12-08T12:00:00Z')+i*7*86400000).toISOString().slice(0,10)}));
  const fixture = {...weekly,weeks:[{weekStart:'2026-12-15',daily:{bronze:{races:[race,{...race,name:'Multicatégorie',categories:gold[1].categories},{...race,name:'Sans catégorie',categories:[]}]}},weekly:[]}],
    season:{...season,soloChampionships:[{...solo,rounds:eight,totalRounds:8}]}};
  await setup(page,1440,fixture);
  const root=page.locator('.lmu-solo-page');
  await expect(root.locator('.solo-card')).toHaveCount(3);
  const cols=await root.locator('.solo-card').evaluateAll(cards=>cards.map(card=>Array.from(card.querySelectorAll('.solo-categories,.solo-card-stat'),el=>Math.round(el.getBoundingClientRect().left))));
  expect(cols).toHaveLength(3);
  expect(cols[0]).toEqual(cols[1]);
  expect(cols[0]).toEqual(cols[2]);
  await root.locator('[data-lmu-tab=championships]').click();
  const grid=root.locator('.solo-champ .solo-rounds').first();
  await expect(grid.locator('.solo-round')).toHaveCount(2);
  for(const width of [1440,768,390,320]) {
    await page.setViewportSize({width,height:900});
    await expect.poll(()=>grid.evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(2);
    await noOverflow(page,width);
  }
  await page.setViewportSize({width:1440,height:900});
  await root.locator('.solo-champ-band').first().click();
  const side=root.locator('.solo-champ-side .solo-round');
  await expect(side).toHaveCount(8);
  await side.and(root.locator('.is-past')).first().click();
  const selected=root.locator('.solo-round.is-selected');
  await expect(selected).toHaveAttribute('aria-pressed','true');
  await page.setViewportSize({width:390,height:900});
  await side.last().click();
  await expect(side.last()).toHaveAttribute('aria-pressed','true');
  await expect.poll(()=>side.last().evaluate(el=>{
    const rect=el.getBoundingClientRect(), parent=el.parentElement.getBoundingClientRect();
    return rect.left>=parent.left-1 && rect.right<=parent.right+1;
  })).toBe(true);
  await noOverflow(page,390);
  expect(await selected.evaluate(el=>getComputedStyle(el).outlineColor)).toBe(await root.evaluate(el=>{
    const swatch=document.createElement('span');
    swatch.style.color='var(--em-accent)';
    el.append(swatch);
    const color=getComputedStyle(swatch).color;
    swatch.remove();
    return color;
  }));
});


for(const width of [320,1440])test('Solo LMU : avis compact et note modifiable à '+width+'px',async({page})=>{
  await setup(page,width);
  let rating=null, comment='';
  await page.route('**/api/feedback-topics/**',async route=>{
    const url=new URL(route.request().url()),method=route.request().method();
    let data={ok:true};
    if(url.pathname.endsWith('/threads'))data={reviews:comment?[{key:'comment',id:'comment',author:'Nathan',mine:true,comment,createdAt:now,replyCount:0}]:[],total:comment?1:0,more:false};
    else if(method==='POST')comment=route.request().postDataJSON().comment;
    else if(method==='PUT')rating=route.request().postDataJSON().rating;
    else data={available:true,canVote:true,canDelete:rating!==null,own:rating===null?null:{rating,public:true},average:rating,count:rating===null?0:1,canReadThreads:true,canReply:true,canReact:true,ratingStatus:'open'};
    return route.fulfill({json:data});
  });
  const root=page.locator('.lmu-solo-page');
  await root.locator('[data-lmu-open-race]').first().click();
  await root.locator('.topic-review-details > summary').click();
  const panel=root.locator('[data-topic-review]');
  await expect(panel.getByRole('button',{name:'Donner une note'})).toBeVisible();
  expect((await panel.boundingBox()).width).toBeLessThanOrEqual(900);
  expect((await panel.locator('.review-average-stars .event-review-star').first().boundingBox()).width).toBeLessThanOrEqual(24);
  await expect(panel.locator('.review-composer-form textarea')).toBeVisible();
  await panel.locator('.review-composer-form textarea').fill('Brouillon indépendant');
  await panel.getByRole('button',{name:'Donner une note'}).click();
  await expect(panel.getByRole('button',{name:'Publier ma note'})).toBeDisabled();
  const star=panel.locator('form [data-star="4"]');
  await star.click({position:{x:5,y:5}});
  await expect(panel.locator('[data-rating-value]')).toHaveText('3,5');
  await panel.getByRole('button',{name:'Publier ma note'}).click();
  await expect(panel.getByRole('button',{name:'Modifier ma note'})).toBeVisible();
  expect(rating).toBe(3.5);
  await expect(panel.locator('.review-composer-form textarea')).toHaveValue('Brouillon indépendant');
  await panel.getByRole('button',{name:'Publier',exact:true}).click();
  await expect(panel.getByText('Brouillon indépendant',{exact:true})).toBeVisible();
  await expect(panel.locator('.review-rating-score strong')).toHaveText('3,5');
  await noOverflow(page,width);
});
