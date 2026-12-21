import {gunzipSync} from 'node:zlib';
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

const HUNKS=JSON.parse(gunzipSync(Buffer.from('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','base64')));

const tokens=css=>css.match(/[^{}]*[{}]|[^{}]+$/g);
// Puts back the previous styles for the changes `back` accepts.
const patch=(css,back)=>{const list=tokens(css);let bad=0;for(let n=HUNKS.length-1;n>=0;n--){const [from,to,now,old]=HUNKS[n];if(list.slice(from,to).join('')!==now)bad++;if(back(n))list.splice(from,to-from,old);}return [list.join(''),bad];};
const STEPS={'1024-760':[1024,760],'1024-759':[1024,759],'1024-700':[1024,700],'1023-760':[1023,760],'900-760':[900,760],'800-760':[800,760],'1440-1200-760':[1200,760],'1440-1100-760':[1100,760],'1440-1025-760':[1025,760],'1024-761-760':[1024,761,760],'1024-390':[1024,390],'760-1024-760':[760,1024,760]};
test('diagnostic',async({page})=>{
  test.setTimeout(1500000);
  let create=true,back=()=>false,bad=0;
  await page.route(/app[^/]*\.css/,async route=>{const response=await route.fetch(),[css,wrong]=patch(await response.text(),back);bad=wrong;await route.fulfill({response,body:css});});
  await page.clock.setFixedTime(NOW);
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    let data = {ok: true};
    if (url.pathname === '/api/session') {
      data = {
        user: {id: '1', name: 'Nathan', communityIntroSeen: true},
        access: 'member',
        permissions: ['access', 'endurance', ...(create?['create_race']:[])],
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


  const run=async(widths=[1024,760])=>{
    await page.setViewportSize({width:1440,height:900});
    await page.goto('about:blank');await page.goto('/lmu/#accueil');
    await page.getByRole('button',{name:'Mois',exact:true}).click();
    await page.getByRole('button',{name:'Tout',exact:true}).click();
    await page.locator('.cal-num[data-day="2026-12-19"]').click();
    const v4=page.getByRole('button',{name:'Mois V4',exact:true});if(await v4.getAttribute('aria-pressed')!=='true')await v4.click();
    await page.locator('.cal-v4').waitFor();
    const seen=[];
    for(const width of widths){await page.setViewportSize({width,height:844});await page.waitForTimeout(150);
      seen.push(width+':'+await page.evaluate(()=>getComputedStyle([...document.querySelectorAll('.cal-v4-mobile-title')].find(node=>node.textContent.includes('Fuji')).closest('.cal-dots')).display));}
    return seen.join(' ')+' bad='+bad;
  };
  const say=async(name,widths)=>{let line;try{line=await run(widths);}catch(error){line='ERROR '+String(error.message).slice(0,150);}console.log(`DIAG ${name} | ${line}`);};
  for(const [name,widths] of Object.entries(STEPS))await say('now '+name,widths);
  back=()=>true;await say('all back');
  create=false;await say('all back, no create');create=true;
  for(let n=0;n<HUNKS.length;n++){back=m=>m===n;await say('back '+n);}
  for(let n=0;n<HUNKS.length;n++){back=m=>m!==n;await say('kept '+n);}
});
