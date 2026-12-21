// A community whose planning answers as server/planning.mjs does, for the specs that prepare events.
export const NOW = Date.parse('2030-11-04T09:00:00Z');
export async function openPlanning(page, {session = {}, events = [], models = [], weekly = null, path = '/lmu/#planning'} = {}) {
  const store = {drafts:[], published:[], events, saved:null, errors:[]};
  page.on('pageerror', error => store.errors.push(error.message));
  await page.clock.setFixedTime(NOW);
  const at = start => Date.parse(`${start.date}T${start.time || '12:00'}:00+01:00`);
  await page.route('**/api/**', route => {
    const request = route.request(), {pathname} = new URL(request.url()), method = request.method();
    let data = {ok:true};
    if (pathname === '/api/session') data = {user:{id:'111111111111111111', name:'Max', communityIntroSeen:true}, access:'member', permissions:['access','admin','create_race','manage_races','endurance','solo_open'],
      soloRaces:true, eventTdz:true, eventTypes:['OPEN','SAFE','BOULOULES','TONDEUZ TRAINING'], lmuWeeklySolo:true, communityStreamUrl:'https://www.twitch.tv/max', community:{id:'tdz', slug:'tdz', name:'TDZ', appearance:{}}, communities:[], ...session};
    else if (['/api/events','/api/races'].includes(pathname) && method === 'GET') data = {events:store.events};
    else if (pathname === '/api/lmu/weekly-solo') data = weekly || {weeks:[], season:{}};
    else if (pathname === '/api/planning/publish') {
      const {ids, at:when} = request.postDataJSON();
      if (when === 'now') { store.published.push(...ids); store.drafts = store.drafts.filter(draft => !ids.includes(draft.id)); }
      else for (const draft of store.drafts) if (ids.includes(draft.id)) draft.publishAt = when;
    }
    else if (pathname.startsWith('/api/planning')) {
      const id = pathname.split('/')[3];
      if (method === 'GET') data = {drafts:store.drafts, models};
      else if (method === 'DELETE') store.drafts = store.drafts.filter(draft => draft.id !== id);
      else {
        const {event} = store.saved = request.postDataJSON(), old = store.drafts.find(draft => draft.id === id);
        const draft = {id:id || `draft-${store.drafts.length + 1}`, version:(old?.version || 0) + 1, publishAt:old?.publishAt || null, official:false, mine:true,
          missing:event.sim !== 'stream' && event.format === 'solo' && event.rounds.some(round => !round.circuit) ? 'Circuit à choisir' : '',
          event:{...event, departures:event.departures.map((start, index) => ({...start, id:`start-${index}`, startsAt:at(start)}))}};
        store.drafts = [...store.drafts.filter(item => item !== old), draft]; data = {id:draft.id};
      }
    }
    else if (pathname === '/api/participants') data = {participants:[]};
    else if (pathname.includes('notifications')) data = {notifications:[], unread:0};
    return route.fulfill({json:data});
  });
  await page.addInitScript(() => localStorage.setItem('endurance_manager_locale', 'fr'));
  await page.goto(path);
  return store;
}
// « ＋ » on a day, then what is done with the community.
export async function add(page, date, kind) {
  await page.locator(`[data-plan-new="${date}"]`).click();
  await page.locator(kind).click();
}
export const clock = (form, name) => ({
  box:form.locator('[data-clock]').filter({has:form.page().locator(`[name="${name}"]`)}),
  async set(value) { await this.box.locator('[data-clock-hour]').selectOption(value.slice(0, 2)); await this.box.locator('[data-clock-minute]').selectOption(value.slice(3)); }
});
