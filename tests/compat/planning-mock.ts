// A community whose planning answers as server/planning.ts does, for the specs that prepare events.
const ME = '111111111111111111';
export const NOW = Date.parse('2030-11-04T09:00:00Z');
export async function openPlanning(
  page,
  {session = {}, events = [], models = [], streamers = [], weekly = null, path = '/lmu/#planning'} = {}
) {
  const store: any = {drafts: [], published: [], events, saved: null, channel: null, streamers, errors: []};
  page.on('pageerror', (error: any) => store.errors.push(error.message));
  await page.clock.setFixedTime(NOW);
  const at = start => Date.parse(`${start.date}T${start.time || '12:00'}:00+01:00`);
  await page.route('**/api/**', route => {
    const request = route.request(),
      {pathname} = new URL(request.url()),
      method = request.method();
    let data: any = {ok: true};
    if (pathname === '/api/session')
      data = {
        user: {id: '111111111111111111', name: 'Max', communityIntroSeen: true},
        access: 'member',
        permissions: ['access', 'admin', 'create_race', 'manage_races', 'endurance', 'solo_open'],
        soloRaces: true,
        eventTdz: true,
        eventTypes: ['OPEN', 'SAFE', 'BOULOULES', 'TONDEUZ TRAINING'],
        lmuWeeklySolo: true,
        communityStreamUrl: 'https://www.twitch.tv/max',
        community: {id: 'tdz', slug: 'tdz', name: 'TDZ', appearance: {}},
        communities: [],
        ...session
      };
    else if (['/api/events', '/api/races'].includes(pathname) && method === 'GET') data = {events: store.events};
    else if (pathname === '/api/lmu/weekly-solo') data = weekly || {weeks: [], season: {}};
    else if (pathname === '/api/planning/publish') {
      const {events, at: when} = (store.sent = request.postDataJSON()),
        ids = events.map(event => event.id);
      if (store.conflict) {
        store.conflict = false;
        return route.fulfill({status: 409, json: {error: 'Le planning a changé. Actualise avant de réessayer.'}});
      }
      if (when === 'now') {
        store.published.push(...ids);
        store.drafts = store.drafts.filter(draft => !ids.includes(draft.id));
      } else for (const draft of store.drafts) if (ids.includes(draft.id)) draft.publishAt = when;
    } else if (pathname === '/api/planning/streamer') {
      store.channel = request.postDataJSON();
      store.streamers = [...store.streamers.filter(item => !item.mine), {...store.channel, id: ME, mine: true}];
    } else if (pathname.startsWith('/api/planning')) {
      const id = pathname.split('/')[3];
      if (method === 'GET') data = {drafts: store.drafts, models, streamers: store.streamers};
      else if (method === 'DELETE') store.drafts = store.drafts.filter(draft => draft.id !== id);
      else {
        const {event, streamerId} = (store.saved = request.postDataJSON()),
          old = store.drafts.find(draft => draft.id === id);
        const draft = {
          id: id || `draft-${store.drafts.length + 1}`,
          version: (old?.version || 0) + 1,
          publishAt: old?.publishAt || null,
          official: false,
          mine: (streamerId || old?.streamer.id || ME) === ME,
          createdByMe: old?.createdByMe ?? true,
          creator: old?.creator || 'Max',
          streamer:
            old && !streamerId
              ? old.streamer
              : {id: streamerId || ME, name: store.streamers.find(item => item.id === streamerId)?.name || 'Max'},
          missing:
            event.sim !== 'stream' && event.format === 'solo' && event.rounds.some(round => !round.circuit) ? 'Circuit à choisir' : '',
          event: {...event, departures: event.departures.map((start, index) => ({...start, id: `start-${index}`, startsAt: at(start)}))}
        };
        store.drafts = [...store.drafts.filter(item => item !== old), draft];
        data = {id: draft.id};
      }
    } else if (pathname === '/api/participants') data = {participants: []};
    else if (pathname.includes('notifications')) data = {notifications: [], unread: 0};
    return route.fulfill({json: data});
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
  box: form.locator('[data-clock]').filter({has: form.page().locator(`[name="${name}"]`)}),
  async set(value) {
    await this.box.locator('[data-clock-hour]').selectOption(value.slice(0, 2));
    await this.box.locator('[data-clock-minute]').selectOption(value.slice(3));
  }
});
