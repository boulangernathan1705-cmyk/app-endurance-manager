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

const OLD="/* ---------- \u00ab \uff0b Ajouter \u00bb : les cr\u00e9ations des admins derri\u00e8re un seul petit bouton (core.mjs addMenu, 2026-11-03) ---------- */\n.home-create:has(.add-menu, .add-menu-single),\n.home-create-event:has(.add-menu, .add-menu-single) { display: flex; flex: 0 0 auto; width: auto; margin: 0 0 0 auto; }\n.home-create > .add-menu, .home-create > .add-menu-single,\n.home-create-event > .add-menu, .home-create-event > .add-menu-single { flex: 0 0 auto !important; width: auto !important; }\n.add-menu { position: relative; }\n.add-menu-toggle, .add-menu-single { display: inline-flex; width: auto; min-width: 0 !important; align-items: center; min-height: var(--em-control-height); padding: 0 14px; font-size: var(--em-text-sm); white-space: nowrap; cursor: pointer; list-style: none; }\n.add-menu-toggle::-webkit-details-marker { display: none; }\n.add-menu-toggle::marker { content: \"\"; }\n.add-menu-list { position: absolute; right: 0; top: calc(100% + 6px); z-index: 1000; display: grid; min-width: 210px; padding: 6px; border: 1px solid var(--em-border); border-radius: var(--em-radius-md); background: linear-gradient(var(--em-panel), var(--em-panel)), var(--em-bg); box-shadow: var(--em-shadow-menu-compact); }\n.add-menu-item { display: block; width: 100%; padding: 10px 12px; border: 0; border-radius: var(--em-radius-sm); background: transparent; color: var(--em-text-strong); font: inherit; font-weight: 700; text-align: left; cursor: pointer; }\n.add-menu-item:hover, .add-menu-item:focus-visible { background: color-mix(in srgb, var(--em-accent) 14%, transparent); }\n/* T\u00e9l\u00e9phone : le \u00ab \uff0b \u00bb se range au bout de la ligne des fl\u00e8ches de la semaine ou des filtres, sans ligne \u00e0 lui. */\n@media (max-width: 760px) {\n  html[data-game] #app .page-head:has(.add-menu, .add-menu-single) { flex-wrap: nowrap; align-items: center; gap: var(--em-space-2); }\n  html[data-game] #app .page-head:has(.add-menu, .add-menu-single) > :is(.week-nav, .event-filter) { flex: 1 1 auto; min-width: 0; width: auto; margin: 0; }\n  html[data-game] #app .page-head:has(.add-menu, .add-menu-single) > :is(.home-create, .home-create-event) { order: 5; margin: 0; }\n  :is(.add-menu-toggle, .add-menu-single) { min-height: var(--em-control-height-touch) !important; padding: 0 10px !important; justify-content: center; font-size: var(--em-text-sm); }\n  /* Accueil : les fl\u00e8ches et la semaine restent sur une ligne, le texte de la semaine se resserre. */\n  html[data-game] #app .page-head:has(.add-menu, .add-menu-single) > .week-nav:not(:has(.week-back)) { flex-wrap: nowrap; }\n  html[data-game] #app .page-head:has(.add-menu, .add-menu-single) > .week-nav .week-label { min-width: 0; font-size: 14px; }\n  html[data-game] #app .page-head:has(.add-menu, .add-menu-single) > .week-nav .week-label small { font-size: 11px; white-space: nowrap; }\n  /* Quatre filtres (\u00c0 venir, Mes courses, Archiv\u00e9s, Filtres) : pas la place, \u00ab Ajouter \u00bb passe \u00e0 droite en dessous. */\n  html[data-game] #app .page-head:has(.add-menu, .add-menu-single):has(> .event-filter > :nth-child(4)) { flex-wrap: wrap; }\n  html[data-game] #app .page-head:has(> .event-filter > :nth-child(4)) > :is(.home-create, .home-create-event) { margin-left: auto; }\n}\n";

const strip=(css,from,to)=>{const a=css.indexOf(from),b=css.indexOf(to,a+1);return a<0||b<0?css:css.slice(0,a)+css.slice(b);};
const VARIANTS={
  raw:{css:css=>css},
  emptyMedia:{css:css=>css+'\n@media (max-width: 700px) {\n}\n'},
  noPlanning:{css:css=>css.replace(/[^{}]*\.plan-[^{}]*\{[^{}]*\}/g,'')},
  oldMenu:{css:css=>css+OLD},
  extraMedia:{css:css=>css+'\n@media (max-width: 760px) {html{--probe:1}}\n'},
  noCreate:{css:css=>css,noCreate:true},
  slow:{css:css=>css,slow:true},
  direct:{css:css=>css,widths:[760,390]}
};
for(const [name,variant] of Object.entries(VARIANTS))test(`diagnostic ${name}`,async({page})=>{
  let changed=0;
  await page.route(/app[^/]*\.css/,async route=>{const response=await route.fetch(),css=await response.text();changed++;await route.fulfill({response,body:variant.css(css)});});
  await page.clock.setFixedTime(NOW);
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    let data = {ok: true};
    if (url.pathname === '/api/session') {
      data = {
        user: {id: '1', name: 'Nathan', communityIntroSeen: true},
        access: 'member',
        permissions: ['access', 'endurance', ...(variant.noCreate?[]:['create_race'])],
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
  const probe=()=>page.evaluate(()=>{const title=[...document.querySelectorAll('.cal-v4-mobile-title')].find(node=>node.textContent.includes('Fuji')),rect=title.getBoundingClientRect();
    return [innerWidth,matchMedia('(max-width:760px)').matches,getComputedStyle(title).display,getComputedStyle(title.parentElement).display,getComputedStyle(title.closest('.cal-tap')).display,getComputedStyle(title.closest('.cal-dots')).display,Math.round(rect.width),Math.round(rect.height),getComputedStyle(document.querySelector('.site-nav-shell')||document.body).display,getComputedStyle(document.documentElement).getPropertyValue('--probe')].join(' ');});
  const lines=[];
  for(const width of variant.widths||[1024,760,390]){
    await page.setViewportSize({width,height:844});
    if(variant.slow)await page.waitForTimeout(700);
    lines.push('now '+await probe());await page.waitForTimeout(800);lines.push('later '+await probe());
  }
  console.log(`DIAG ${name} css=${changed}\n  `+lines.join('\n  '));
});
