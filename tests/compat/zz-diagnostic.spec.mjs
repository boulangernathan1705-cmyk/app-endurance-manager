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


const PROBE='@media (max-width:760px){html{--b:1}}@media (max-width:1235px){html{--a:1}}';
test('diagnostic',async({page,browserName})=>{
  test.setTimeout(900000);
  if(browserName!=='webkit')return;
  let edit=css=>css;
  await page.route(/app[^/]*\.css/,async route=>{const response=await route.fetch();await route.fulfill({response,body:edit(await response.text())+PROBE});});
  await page.route('**/safari-resize.mjs*',route=>route.fulfill({contentType:'text/javascript',body:''}));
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

  const say=text=>console.log('DIAG '+text);
  const flat=css=>css.replace('container:monthly-calendar / inline-size','').replace('@container monthly-calendar (min-width:1200px)','@media (min-width:1236px)');
  const none=css=>css.replace(/container:[^;}]*\/ ?inline-size/g,'');
  const FIXES={
    nothing:null,
    'style kept':()=>{const style=document.createElement('style');style.textContent='*{orphans:2}';document.head.append(style);},
    'style one frame':()=>new Promise(done=>{const style=document.createElement('style');style.textContent='*{orphans:2}';document.head.append(style);requestAnimationFrame(()=>{style.remove();done();});}),
    'style read then removed':()=>{const style=document.createElement('style');style.textContent='*{orphans:2}';document.head.append(style);document.body.offsetHeight;style.remove();},
    'adopted sheet':()=>{const sheet=new CSSStyleSheet();sheet.replaceSync('*{orphans:2}');document.adoptedStyleSheets=[sheet];document.body.offsetHeight;document.adoptedStyleSheets=[];},
    'display toggled':()=>{const root=document.documentElement;root.style.display='none';root.offsetHeight;root.style.display='';},
    'link media toggled':()=>{const link=document.querySelector('link[rel="stylesheet"]');link.media='print';document.body.offsetHeight;link.media='all';}
  };
  for(const [css,change] of [['site',text=>text],['no month container',flat],['no container',none]])for(const [name,fix] of Object.entries(FIXES)){
    if(css!=='site'&&!['nothing','style one frame'].includes(name))continue;
    for(const view of ['Mois','Mois V4']){
      edit=change;const seen=[];
      try{
        await page.setViewportSize({width:1440,height:844});await page.goto('about:blank');await page.goto('/lmu/#accueil');
        await page.getByRole('button',{name:'Mois',exact:true}).click();await page.locator('.cal-num[data-day="2026-12-19"]').click();
        const button=page.getByRole('button',{name:'Mois V4',exact:true}),pressed=await button.getAttribute('aria-pressed')==='true';if(pressed!==(view==='Mois V4'))await page.getByRole('button',{name:view,exact:true}).click();
        await page.waitForTimeout(200);
        for(const width of [1024,760,1024,1440,760]){
          await page.setViewportSize({width,height:844});await page.waitForTimeout(100);if(fix){await page.evaluate(fix);await page.waitForTimeout(60);}
          const [a,b,columns]=await page.evaluate(()=>[...['--a','--b'].map(key=>getComputedStyle(document.documentElement).getPropertyValue(key).trim()==='1'),getComputedStyle(document.querySelector('.cal-main .cal-grid')).gridTemplateColumns.split(' ').length]);
          seen.push(`${width}:${a===(width<=1235)&&b===(width<=760)?'ok':'STALE'}/${columns}`);
        }
      }catch(error){seen.push('ERROR '+String(error.message).slice(0,120));}
      say(`${css} | ${name} | ${view} | ${seen.join(' ')}`);
    }
  }
});
