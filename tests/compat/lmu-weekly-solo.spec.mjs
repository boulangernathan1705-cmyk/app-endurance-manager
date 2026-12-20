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
const team = {name:'ELMS US Tour',requirement:'Lineup Bronze 2 SR',categories:['LMP2 ELMS','LMP3','GT3'],setup:'open',tyresRaw:'4h race: 10, 6h race: 16',rounds:[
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
  const clipped = await page.locator('.lmu-solo-page :is(.solo-race-body,.solo-hero-copy,.solo-rule,.solo-round-name,.solo-peek,.solo-slot)').evaluateAll(nodes=>nodes.filter(n=>n.scrollWidth>n.clientWidth+2).map(n=>({text:n.textContent,width:n.clientWidth,scroll:n.scrollWidth})));
  expect(clipped).toEqual([]);
}
for (const width of [320,390,768,1024,1440,3440]) test('Solo LMU V5: quatre écrans, départs, filtres et manches à '+width+'px', async ({page}) => {
  // This scenario navigates all four screens, multiple weeks and every round. On
  // emulated iPhone at an ultrawide viewport the complete journey can exceed 30s.
  // Keep the 10s assertion timeout and every viewport/interaction unchanged.
  test.setTimeout(60_000);
  await setup(page,width);
  const root=page.locator('.lmu-solo-page');
  const cards=root.locator('[data-lmu-open-race]');
  await expect(cards).toHaveCount(3);
  await expect(cards.first()).toContainText('Toutes les 12 min');
  await expect(cards.first()).toContainText('Circuit de Spa-Francorchamps (WEC)');
  await expect(cards.first().locator('.endurance-card-head')).toHaveCount(1);
  await expect(cards.nth(1)).toContainText('Circuit futur (Variante B)');
  await expect(cards.nth(1)).toContainText('Fréquence non renseignée');
  await expect(root.locator('.solo-common')).toHaveCount(0);
  await expect(root.locator('[data-lmu-week]').first()).toBeDisabled();
  await expect(page.locator('header.site-hero')).toHaveCount(1);
  await noOverflow(page,width);
  await cards.first().click();
  await expect(root.locator('.solo-hero img[data-circuit=spa]')).toHaveAttribute('src', /Spa-Francorchamps%20of%20Belgium\.svg$/);
  await expect(root.locator('.solo-frequency')).toContainText('Toutes les 12 min');
  await expect(root.locator('.solo-rule-grid')).toContainText('8 pneus');
  await expect(root.locator('.solo-rule-grid')).toContainText('20 voitures');
  await expect(root.locator('.solo-rule-grid')).toContainText('70 %');
  await expect(root.locator('.topic-review-details')).toHaveCount(1);
  await noOverflow(page,width);
  await root.locator('[data-lmu-back]').click();
  await root.locator('[data-lmu-tier=weekly]').click();
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText('00h30');
  await expect(cards.first()).toContainText('16h');
  await expect(cards.first()).toContainText('Spa-Francorchamps (Endurance)');
  await cards.first().click();
  await expect(root.locator('.solo-slots')).toContainText('00h30');
  await expect(root.locator('.solo-slots')).toContainText('16h');
  await expect(root.locator('.solo-frequency')).toHaveCount(0);
  await expect(root.locator('.solo-rule-grid')).toContainText('Pluie possible en fin de course');
  await expect(root.locator('.solo-rule-grid')).toContainText('8 pts');
  await expect(root.locator('.solo-rule-grid')).toContainText('exception réservoir');
  await root.locator('[data-lmu-back]').click();
  await expect(root.locator('[data-lmu-tier=weekly]')).toHaveAttribute('aria-pressed','true');
  await root.locator('[data-lmu-tier=all]').click();
  await root.getByRole('button',{name:'Semaine suivante'}).click();
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(0)).toContainText('Toutes les 30 min');
  await expect(cards.nth(1)).toContainText('Toutes les 45 min');
  await expect(root.locator('.solo-common')).toContainText('fixes');
  await expect(root.locator('.solo-common')).not.toContainText('Aides');
  await expect(cards.nth(0)).not.toContainText('Réglages fixes');
  await expect(cards.nth(0)).toContainText('Aucune aide');
  await expect(cards.nth(1)).toContainText('Aides faibles');
  await expect(cards.nth(1).locator('.event-category-badge')).toHaveCount(3);
  const columns = await root.locator('.solo-race-grid').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length);
  if(width<=390) expect(columns).toBe(1);
  if(width>=1440) expect(columns).toBe(2);
  await noOverflow(page,width);
  await root.getByRole('button',{name:'Semaine suivante'}).click();
  await expect(root.locator('.lmu-solo-empty')).toContainText('Aucune course annoncée pour cette semaine');
  await root.getByRole('button',{name:'Revenir à cette semaine'}).click();
  await root.locator('[data-lmu-tab=championships]').click();
  const champs=root.locator('.lmu-champ');
  const tabs = root.locator('.solo-tabs');
  expect(await tabs.evaluate(el => el.getBoundingClientRect().width)).toBeLessThan(await root.locator('.solo-head').evaluate(el => el.getBoundingClientRect().width));
  await expect(root.locator('.solo-season-meta')).toContainText('Saison 14');
  await expect(root.locator('.solo-season-meta')).toContainText('8 déc. 2026 – 12 janv. 2027');
  expect(await root.locator('.solo-champ-toolbar').evaluate(el => getComputedStyle(el).borderTopWidth)).toBe('0px');
  await expect(champs).toHaveCount(3);
  await expect(champs.first()).toContainText('1/3 manches terminées');
  await expect(champs.first()).toContainText('Manche 2 en cours');
  await noOverflow(page,width);
  await root.locator('[data-lmu-champ-filter=solo]').click();
  await expect(champs).toHaveCount(2);
  await champs.first().locator('[data-lmu-round="3"]').first().click();
  await expect(root.locator('.solo-hero')).toContainText('Watkins Glen International (Short)');
  await expect(root.locator('.solo-hero img[data-circuit=watkins-glen-short]')).toBeVisible();
  await expect(root.locator('.solo-format')).toContainText('1 h 30');
  await expect(root.locator('.solo-slots')).toContainText('16h');
  await expect(root.locator('.solo-rule-grid').filter({hasText:'5 pts'})).toHaveCount(1);
  await expect(root.locator('.solo-rule-grid').filter({hasText:'exception Le Mans'})).toHaveCount(1);
  await expect(root.locator('.solo-rule-grid').locator('.solo-rule').filter({hasText:'Manches joker'})).toContainText('0');
  await expect(root.locator('.solo-round-row')).toHaveCount(3);
  await noOverflow(page,width);
  await root.getByRole('button',{name:'Revenir à la manche actuelle'}).click();
  await expect(root.locator('.solo-hero img[data-circuit=watkins-glen]')).toBeVisible();
  await expect(root.locator('.solo-format')).toContainText('1 h');
  await root.locator('.solo-round-row[data-lmu-round="1"]').click();
  await expect(root.locator('.solo-hero')).toContainText('Fuji Speedway (Classic');
  await expect(root.locator('.solo-format')).toContainText('45 min');
  await noOverflow(page,width);
  await root.locator('[data-lmu-back]').click();
  await expect(root.locator('[data-lmu-champ-filter=solo]')).toHaveAttribute('aria-pressed','true');
  await root.locator('[data-lmu-champ-filter=team]').click();
  await expect(champs).toHaveCount(1);
  await champs.first().locator('[data-lmu-round="2"]').first().click();
  await expect(root.locator('.solo-slots')).toContainText('02h');
  await expect(root.locator('.solo-slots')).toContainText('16h');
  const tyres = root.locator('.solo-rule').filter({has:page.locator('dt',{hasText:/^Pneus$/})}).locator('dd');
  await expect(tyres).toHaveText('10 pneus');
  await expect(root.getByRole('link',{name:'Ouvrir la fiche Endurance →'})).toHaveAttribute('href',/11111111-2222-4333-8444-555555555555/);
  await root.locator('.solo-round-row[data-lmu-round="4"]').click();
  await expect(tyres).toHaveText('16 pneus');
  await expect(root.locator('.solo-slots')).toHaveCount(0);
  await expect(root.locator('.solo-panel').first()).toContainText('Horaires non renseignés');
  await expect(root.getByRole('link',{name:'Ouvrir la fiche Endurance →'})).toHaveCount(0);
  await expect(root.locator('.solo-panel').first()).toContainText('Fiche Endurance pas encore disponible');
  await noOverflow(page,width);
});

test('Hebdo et championnat : conversion heure été et état vide', async ({page}) => {
  const summerHebdo={...hebdo,starts:[Date.parse('2027-07-02T23:30:00Z')]};
  await setup(page,390,{weeks:[{weekStart:'2027-06-29',daily:{},weekly:[summerHebdo]}],season:null},Date.parse('2027-07-01T10:00:00Z'));
  const root=page.locator('.lmu-solo-page');
  await expect(root.locator('[data-lmu-open-race]')).toContainText('01h30');
  await root.locator('[data-lmu-open-race]').click();
  await expect(root.locator('.solo-slots')).toContainText('01h30');
  await root.locator('[data-lmu-back]').click();
  await root.locator('[data-lmu-tab=championships]').click();
  await expect(root.locator('.lmu-solo-empty')).toContainText('Aucun championnat annoncé');
});

