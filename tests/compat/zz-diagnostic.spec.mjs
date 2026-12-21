import {test,expect} from '@playwright/test';

const NOW = Date.parse('2026-12-17T10:00:00Z');
const mk = (iso, mins) => {
  const startsAt = Date.parse(iso);
  return {
    startsAt,
    endsAt: startsAt + mins * 60000,
    date: iso.slice(0, 10),
    time: new Date(startsAt).toLocaleTimeString('fr-FR', {timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit'}),
  };
};

const EVENTS = [
  {
    id: 'past-spa', name: '6h de Spa', format: 'endurance', eventType: 'lmu', official: true,
    circuit: 'spa', durationMinutes: 360, durationHours: 6, categories: ['Hypercar', 'GT3'], version: 1,
    departures: [{id: 'd-spa', ...mk('2026-12-05T13:00:00Z', 360), availability: [{id: 'r1', name: 'Nathan', category: 'Hypercar', status: 'whole', mine: true}], crews: []}],
  },
  {
    id: 'multi-fuji', name: '12h de Fuji', format: 'endurance', eventType: 'special', official: true,
    circuit: 'fuji', durationMinutes: 720, durationHours: 12, categories: ['GT3'], version: 1,
    departures: [
      {id: 'd-f1', ...mk('2026-12-19T07:00:00Z', 720), availability: [{id: 'rf1', name: 'Nathan', category: 'GT3', status: 'whole', mine: true}], crews: []},
      {id: 'd-f2', ...mk('2026-12-19T13:00:00Z', 720), availability: [{id: 'rf2', name: 'StreamerMax', category: 'GT3', status: 'whole', streamTime: '12:45', streamEnd: '18:00'}], crews: [{id: 'cf1', name: 'Tondeuz #42', registrationIds: ['rf2']}]},
    ],
  },
  {
    id: 'gridfest-1', name: 'Gridfest de Noël', format: 'solo', access: 'open', eventType: 'private',
    circuit: 'sebring', durationMinutes: 180, details: {sim: 'lmu', type: 'Gridfest', grindfest: true}, categories: ['GT3'], version: 1,
    departures: [{id: 'd-gf', ...mk('2026-12-19T14:00:00Z', 180), availability: [], crews: []}],
  },
  {
    id: 'undated-empty', name: '24h à confirmer', format: 'endurance', eventType: 'special', schedulePending: true,
    circuit: 'le-mans', durationMinutes: 1440, durationHours: 24, categories: ['GT3'], version: 1,
    departures: [],
  },
];


const PROBE='@media (max-width:760px){html{--probe:1}}';
function split(css){css=css.replace(/\/\*[\s\S]*?\*\//g,'');const out=[];let depth=0,from=0;for(let k=0;k<css.length;k++){const c=css[k];if(c==='{')depth++;else if(c==='}'&&--depth===0||c===';'&&!depth){out.push(css.slice(from,k+1).trim());from=k+1;}}return out;}
test('diagnostic',async({page,browserName})=>{
  test.setTimeout(900000);
  if(browserName!=='webkit')return;
  let source='',served='',runs=0;
  await page.route(/app[^/]*\.css/,async route=>{const response=await route.fetch();source=await response.text();await route.fulfill({response,body:source});});
  await page.route('**/diag-*.css',route=>route.fulfill({contentType:'text/css',body:served}));
  await page.clock.setFixedTime(NOW);
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    let data = {ok: true};
    if (url.pathname === '/api/session') {
      data = {
        user: {id: '1', name: 'Nathan', communityIntroSeen: true},
        access: 'member',
        permissions: ['access', 'endurance', 'create_race'],
        community: {id: 'tdz', slug: 'tdz', name: 'TDZ', shortName: 'TDZ', appearance: {}},
        communities: [],
        soloRaces: true,
        soloVisible: true,
        eventTdz: true,
        tdzSeason: {start: '2026-10', months: 4, version: 1},
        eventTypes: ['OPEN', 'SAFE'],
      };
    } else if (['/api/races', '/api/events'].includes(url.pathname)) {
      data = {events: url.searchParams.get('game') === 'iracing' ? [] : EVENTS};
    } else if (url.pathname === '/api/participants') data = {participants: []};
    else if (url.pathname.includes('notifications')) data = {notifications: [], unread: 0};
    return route.fulfill({json: data});
  });
  await page.addInitScript(() => {
    localStorage.setItem('endurance_manager_locale', 'fr');
    document.cookie = 'em_sim=lmu; Path=/';
  });

  await page.setViewportSize({width: 1440, height: 900});
  await page.goto('/lmu/#accueil');
  await page.getByRole('button', {name: 'Mois', exact: true}).click();
  await page.getByRole('button', {name: 'Tout', exact: true}).click();
  await expect(page.locator('.cal-grid')).toBeVisible();


  await page.locator('.cal-num[data-day="2026-12-19"]').click();
  await page.getByRole('button',{name:'Mois V4',exact:true}).click();
  // Serves this stylesheet in place of the site's, then narrows the window: true when Safari misses the change.
  const misses=async(list,from=1024,to=760)=>{
    served=list.join('\n')+'\n'+PROBE;runs++;
    await page.setViewportSize({width:1440,height:844});
    await page.evaluate(url=>new Promise(done=>{const link=document.querySelector('link[rel="stylesheet"][href*="app"],link[data-diag]');link.dataset.diag='1';link.onload=done;link.onerror=done;link.href=url;}),`/diag-${runs}.css`);
    await page.setViewportSize({width:from,height:844});await page.waitForTimeout(60);
    await page.setViewportSize({width:to,height:844});await page.waitForTimeout(60);
    return !(await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--probe').trim()));
  };
  const say=text=>console.log('DIAG '+text);
  const OLD='height:clamp(64px,6vw,92px)',NEW='height:clamp(64px,6cqi,92px)',list=split(source),swap=text=>list.map(rule=>rule.includes('.cal-v4-feature .cal-v4-art')?rule.replace(NEW,text).replace(OLD,text):rule);
  const width=await page.evaluate(()=>[document.querySelector('.cal-body').clientWidth,document.querySelector('.cal-v4-feature .cal-v4-art')?.clientHeight].join(' '));
  say(`body width and art height at 1440: ${width}`);
  for(const [name,text] of [['old',OLD],['cqi',NEW],['fixed','height:84px']])say(`${name} 1024-760=${await misses(swap(text))} 1133-744=${await misses(swap(text),1133,744)} 1366-760=${await misses(swap(text),1366,760)} 800-740=${await misses(swap(text),800,740)}`);
});
