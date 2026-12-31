// Mur des stands (mur.html), organised like PitData: the team's car live, in full screen, on a phone or a second
// screen, for the pilot who is not driving. Five tabs: Classement (général, relatif, opposants), Chrono, Véhicule &
// énergie, Télémétrie, Carte. The feeds come from the team's room (server/live.ts, through the relay when the site has
// one), the same as the old page front/live-page.ts; plugin 2.0 adds the car ten times a second (tm), its settings and
// every car's tank. Raw numbers only, no advice.
import type {Point} from '../shared/live.ts';
import type {Row} from './types.ts';
import {bindMapMarkers, moveMapMarkers} from './live-map-markers.ts';
import {COLORS} from '../shared/combos.ts';
import {addToPath, isRace, lapsLeft, median, outlineLines, patch, readFeed, stationary, timeAt, LIVE_FOR} from '../shared/live.ts';
import './app-site.ts';
import {installViewBar} from './view-as.ts';

const app = document.getElementById('pw-app');
// Inside the « Plugin SimHub » page (simhub.html, tab « Mur des stands »), or alone in full screen (mur.html).
const embed = app.closest('.sh-wall');
if (!embed) installViewBar();
const shown = () => document.visibilityState !== 'hidden' && !app.closest('[hidden]');
import {esc} from '../shared/html.ts';
const known = (value: any): value is number => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
// One formatter per number of decimals: making one is slow, and a redraw writes hundreds of numbers.
const formats = new Map<any, any>();
function format(digits: number) {
  if (!formats.has(digits))
    formats.set(digits, new Intl.NumberFormat('fr-FR', {minimumFractionDigits: digits, maximumFractionDigits: digits}));
  return formats.get(digits);
}
const fr = (value: any, digits = 1) => (known(value) ? format(digits).format(Number(value)) : '—');
const lapTime = (seconds: number) =>
  known(seconds) && seconds > 0 ? `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(3).padStart(6, '0').replace('.', ',')}` : '—';
const clock = (value: any) => {
  if (!known(value)) return '—';
  const s = Math.max(0, Math.round(value));
  return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};
const signed = (value: any, digits = 1) =>
  known(value) ? `${value > 0 ? '+' : value < 0 ? '−' : '±'}${fr(Math.abs(value), digits)}` : '—';
const WHEELS = ['AVG', 'AVD', 'ARG', 'ARD'];
const TABS = [
  ['board', 'Classement', 'Class.', '🏆'],
  ['chrono', 'Chronométrage', 'Chrono', '⏱️'],
  ['car', 'Véhicule & énergie', 'Voiture', '🏎️'],
  ['tele', 'Télémétrie & graphes', 'Télém.', '📊'],
  ['map', 'Carte en direct', 'Carte', '🗺️']
];
const MODES = [
  ['all', 'Général', '🏆'],
  ['rel', 'Relatif', '⏱️'],
  ['opp', 'Opposants', '⚔️']
];
// The last minute of our car, thirty times a second (plugin 2.4; ten before).
const TELE_KEPT = 1800;

const saved = (() => {
  try {
    return JSON.parse(localStorage.getItem('pw-view') || '{}');
  } catch {
    return {};
  }
})();
const view: Row = {
  raw: new Map(),
  feeds: new Map(),
  key: null,
  tab: TABS.some(([id]) => id === location.hash.slice(1)) ? location.hash.slice(1) : saved.tab || 'board',
  mode: saved.mode || 'all',
  cls: 'all',
  offset: 0,
  connected: false,
  started: false,
  rate: 0
};
const remember = () => {
  try {
    localStorage.setItem('pw-view', JSON.stringify({tab: view.tab, mode: view.mode}));
  } catch {}
};

async function call(path: string) {
  let response;
  try {
    response = await fetch(path, {credentials: 'same-origin', cache: 'no-store', headers: {Accept: 'application/json'}});
  } catch {
    throw Object.assign(Error('Connexion au site impossible. Vérifie ta connexion puis réessaie.'), {status: 0});
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(Error(result.error || `Action impossible (${response.status}).`), {status: response.status});
  return result;
}

function renderError(error: any) {
  const action =
    error.status === 401
      ? `<a class="pw-button" href="/api/auth/discord?return=${encodeURIComponent(embed ? '/simhub.html' : '/mur.html')}">Se connecter avec Discord</a>`
      : '<a class="pw-button" href="/lmu/">Retour aux courses</a>';
  app.innerHTML = `<div class="pw-card pw-empty"><h1>Mur des stands</h1><p>${esc(error.message)}</p>${action}</div>`;
}

// ---------- Live connection ----------

let socket: WebSocket | null = null,
  retry = 2000;
// The relay's address with a fresh pass when the site has one, else the site itself.
async function liveUrl() {
  try {
    const response = await fetch('/api/combos/live/pass', {credentials: 'same-origin', cache: 'no-store'});
    if (response.ok) {
      const {url} = await response.json();
      if (url) return url;
    }
  } catch {}
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/combos/live`;
}

async function connect() {
  socket = new WebSocket(await liveUrl());
  socket.addEventListener('open', () => {
    view.connected = true;
    retry = 2000;
    viewSent = null;
    tellView();
    render();
  });
  socket.addEventListener('message', event => {
    let message;
    try {
      message = JSON.parse(event.data);
    } catch {
      return;
    }
    if (known(message.now)) view.offset = Date.now() - message.now;
    if (message.type === 'hello') {
      view.raw.clear();
      for (const feed of message.feeds || []) keep(feed, message.pos?.[feed.key]);
    }
    if (message.type === 'feed' && message.feed?.key) keep(message.feed, message.pos);
    if (message.type === 'patch' && message.key) {
      const before = view.raw.get(message.key);
      if (before) keep(patch(before, message.patch), message.pos);
      else tellView(true);
    }
    const key = message.key || message.feed?.key;
    if (key && Array.isArray(message.tm)) addFrames(key, message.tm);
    // Plugin 2.4's quick messages, nine a second between two complete ones: only the curves, the speed and the map move.
    if (message.type === 'fast') {
      const feed = view.feeds.get(key);
      if (feed && Array.isArray(message.pos) && known(message.et)) moveCars(feed, message.et, message.pos);
      if (feed && feed.key === view.key) renderQuick(feed);
      return;
    }
    pick();
    render();
  });
  socket.addEventListener('close', () => {
    view.connected = false;
    render();
    setTimeout(connect, retry);
    retry = Math.min(retry * 2, 30000);
  });
}

// The room sends only to a page on screen, and the cars' positions only while the map is shown.
let viewSent: any = null;
function tellView(again = false) {
  const state: Row = {type: 'view', watch: shown(), map: view.tab === 'map'};
  const text = JSON.stringify(state);
  if (!socket || socket.readyState !== WebSocket.OPEN || (text === viewSent && !again)) return;
  socket.send(JSON.stringify(again ? {...state, again: true} : state));
  viewSent = text;
}
document.addEventListener('visibilitychange', () => {
  tellView();
  syncGlide();
  if (shown() && view.started && current()) render();
});
// The page's tabs (front/simhub-page.ts): hidden, the wall stops watching; shown again, it catches up.
document.addEventListener('sh-panel', () => {
  tellView();
  syncGlide();
  if (shown() && view.started) render();
});

// Only the session under way: a car's feed in a new session replaces its earlier ones.
function keep(input: any, pos: number[][] | null = null) {
  view.raw.set(input.key, input);
  const feed = readFeed(input, view.feeds.get(input.key));
  // The positions come with each message while the map is shown; without, the last ones stay.
  const at = Array.isArray(pos)
    ? new Map<number, (number | null)[]>(pos.map(([id, x, z]) => [id, [x, z]]))
    : new Map<number, (number | null)[]>((view.feeds.get(input.key)?.snap.field || []).map((car: any) => [car.id, [car.x, car.z]]));
  for (const car of feed.snap.field) [car.x, car.z] = at.get(car.id) || [null, null];
  for (const [key, other] of view.feeds) {
    if (key === feed.key || other.snap.me.vehicle !== feed.snap.me.vehicle) continue;
    if (other.pilot?.id && feed.pilot?.id && other.pilot.id !== feed.pilot.id && Math.abs(other.updated - feed.updated) < LIVE_FOR)
      continue;
    if (other.updated > feed.updated) return;
    view.feeds.delete(key);
    view.raw.delete(key);
    motions.delete(key);
    teles.delete(key);
    if (view.key === key) view.key = feed.key;
  }
  view.feeds.set(feed.key, feed);
  record(feed);
  loadLap(feed.snap.track);
}

const age = (feed: Row) => Math.max(0, (Date.now() - view.offset - feed.updated) / 1000);
const isLive = (feed: Row) => age(feed) * 1000 < LIVE_FOR;
const feedName = (feed: Row) => feed.pilot?.name || feed.snap.me.driver || 'Pilote';
const feedList = () =>
  [...view.feeds.values()].sort(
    (a, b) => Number(isLive(b)) - Number(isLive(a)) || feedName(a).localeCompare(feedName(b)) || a.key.localeCompare(b.key)
  );
function pick() {
  if (view.key && view.feeds.has(view.key)) return;
  const list = feedList();
  view.key = (list.find(feed => isLive(feed) && isRace(feed.snap.session)) || list[0])?.key || null;
}
const current = () => view.feeds.get(view.key) || null;

// ---------- Our car ten times a second (plugin 2.0), thirty from 2.4 ----------

// Per feed: [{t (page seconds), d, v, throttle, brake, steer, gear}], the frames of each second spread over it.
const teles = new Map<any, any>();
// The frames of a message cover the time since the previous one: 0.1 s apart from plugin 2.0, 0.033 s from 2.4.
const frameGaps = new Map<any, any>();
function addFrames(key: string, frames: any[]) {
  const list = teles.get(key) || [],
    now = performance.now() / 1000,
    since = frameGaps.get(key);
  const step = since && now - since < 2 ? Math.min(0.1, Math.max(0.025, (now - since) / frames.length)) : 0.1;
  frameGaps.set(key, now);
  frames.forEach(([d, v, throttle, brake, steer, gear], index: number) =>
    list.push({t: now - (frames.length - 1 - index) * step, d, v, throttle, brake, steer, gear})
  );
  if (list.length > TELE_KEPT) list.splice(0, list.length - TELE_KEPT);
  teles.set(key, list);
  // The rate the car comes at: frames in the last 5 s.
  view.rate = list.filter((item: Row) => item.t > now - 5).length / 5;
}

// ---------- The figures ----------

function classColor(name: string) {
  const value = String(name || '').toLowerCase();
  if (/hyper|lmh|lmdh/.test(value)) return 'var(--pw-hyper)';
  if (/p2|lmp/.test(value)) return 'var(--pw-lmp2)';
  if (/gt3|gte|gt/.test(value)) return 'var(--pw-gt3)';
  return 'var(--pw-other)';
}
const nameColor = (name: string) => COLORS[[...String(name || '')].reduce((sum, char) => sum + char.charCodeAt(0), 0) % COLORS.length];
const feedColor = (feed: Row) => feed.pilot?.color || nameColor(feedName(feed));
const model = (car: any) =>
  String(car.vehicle || '')
    .replace(/\s*#\s*\d+\b/, '')
    .trim() || car.vehicle;
const meOf = (feed: Row) => feed.snap.field.find((car: any) => car.id === feed.snap.me.id);
const ourPace = (feed: Row) => feed.ours.avg5 || feed.cars[feed.snap.me.id]?.avg5 || meOf(feed)?.best || meOf(feed)?.last || null;
// The standings: by place in a race, by best lap otherwise. Sorted once per message (each one makes a new feed).
const orders = new WeakMap();
function order(feed: Row) {
  if (!orders.has(feed)) {
    const field = [...feed.snap.field];
    orders.set(
      feed,
      isRace(feed.snap.session)
        ? field.sort((a, b) => (a.place || 999) - (b.place || 999))
        : field.sort((a, b) => (a.best > 0 ? a.best : 1e9) - (b.best > 0 ? b.best : 1e9))
    );
  }
  return orders.get(feed);
}
// The place shown everywhere: the race's order in a race, the best laps' otherwise (the game's own differs in practice).
const placeOf = (feed: Row, car: any) => (isRace(feed.snap.session) && car.place) || order(feed).indexOf(car) + 1;
// LMU's class names, as read: LMP2_ELMS → LMP2 ELMS.
const clsName = (cls: string) =>
  String(cls || '')
    .replace(/_/g, ' ')
    .toUpperCase();
const sessionName = (session: any) =>
  isRace(session) ? 'Course' : session >= 5 && session <= 8 ? 'Qualifications' : session === 9 ? 'Warm-up' : 'Essais';
// Seconds left on the session's clock, moved on with the page's own since the last message.
const timeLeft = (feed: Row) => (feed.snap.end ? feed.snap.end - feed.snap.et - (isLive(feed) ? age(feed) : 0) : null);

// Energy (or fuel for a car without virtual energy): what we have, what a lap costs, and what the flag asks for.
function energyOf(feed: Row) {
  const me = feed.snap.me,
    ours = feed.ours,
    model = me.energyModel?.version === 1 ? me.energyModel : null,
    ve: boolean = model ? model.hasVe : known(me.ve);
  const have: number | null = ve ? me.ve : me.fuel,
    perLap: number | null = ve ? ours.ve5 : ours.fuel5,
    last: number | null = ve ? ours.lastVe : ours.lastFuel;
  const room: number | null = ve
    ? known(me.ve)
      ? 100 - me.ve
      : null
    : known(me.capacity) && known(me.fuel)
      ? me.capacity - me.fuel
      : null;
  const left: number | null = lapsLeft(feed.snap, ourPace(feed));
  const need: number | null = model ? (ve ? model.veNeeded : model.fuelNeeded) : known(left) && known(perLap) ? left * perLap : null;
  // What is missing to reach the flag, and how many full refills that takes (a stop refills one tank at most).
  const missing: number | null = known(need) && known(have) ? Math.max(0, need - have) : null,
    full: number | null = ve ? 100 : me.capacity;
  const stops: number | null = model
    ? model.remainingStops
    : known(missing) && full !== null && full > 0
      ? Math.ceil(missing / full - 1e-9)
      : null;
  const laps: number | null = model
    ? ve
      ? model.veLaps
      : model.fuelLaps
    : known(have) && perLap !== null && perLap > 0
      ? have / perLap
      : null;
  return {
    ve,
    unit: ve ? '%' : 'L',
    have,
    perLap,
    last,
    room,
    left,
    need,
    missing,
    stops,
    laps,
    safeLaps: model ? model.safeLaps : null,
    source: model ? (ve ? model.veLapsSource : model.fuelLapsSource) : null
  };
}

// ---------- Drawing ----------
// PitData's look: dark framed cards, one title bar each, bright colours for what counts (cyan: us and the live lap,
// purple: the class's best, green: our best and what is fine, yellow: car numbers and fuel, red: what is wrong).

const card = (title: string, body: string, extra = '', cls = '') =>
  `<div class="pw-card${cls ? ` ${cls}` : ''}"><div class="pw-card-head"><h2>${title}</h2>${extra}</div>${body}</div>`;
const box = (label: string, value: any, sub = '', cls = '') =>
  `<div class="pw-box${cls ? ` ${cls}` : ''}"><span>${label}</span><b>${value}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
const chip = (text: any, cls = '') => `<span class="pw-chip${cls ? ` ${cls}` : ''}">${text}</span>`;
const lastFrame = (feed: Row) => {
  const list = teles.get(feed.key) || [],
    last = list.at(-1);
  return last && performance.now() / 1000 - last.t < 3 ? last : null;
};
const gearText = (gear: any) => (gear === 0 ? 'N' : gear < 0 ? 'R' : gear);
const speedo = (now: any, cls = '') =>
  `<div class="${cls}pw-speedo"><b class="pw-gear">${now ? gearText(now.gear) : '–'}</b><div><b class="pw-speed">${now ? fr(now.v, 0) : '—'}</b><span>km/h</span></div></div>`;

function header(feed: Row | null) {
  const link = !view.connected
    ? `<span class="pw-pill late"><i></i>Reconnexion…</span>`
    : !feed
      ? `<span class="pw-pill off"><i></i>En attente pilote</span>`
      : isLive(feed)
        ? `<span class="pw-pill on"><i></i>Pilote en direct</span>`
        : `<span class="pw-pill late"><i></i>Il y a ${clock(age(feed))}</span>`;
  const rate = feed && isLive(feed) && view.rate >= 2 ? `<span class="pw-hz">⚡ ${fr(view.rate, 0)} Hz</span>` : '';
  const full = document.fullscreenEnabled
    ? `<button class="pw-icon" type="button" data-full aria-label="${document.fullscreenElement ? 'Quitter le plein écran' : 'Plein écran'}">${document.fullscreenElement ? '🗗' : '⛶'}</button>`
    : '';
  const session = feed
    ? `<div class="pw-session"><span>${esc(sessionName(feed.snap.session))}</span><b>${clock(timeLeft(feed))}</b></div>`
    : '';
  return `<div class="pw-top pw-card">
    ${
      embed
        ? '<a class="pw-brand" href="/mur.html" target="_blank" rel="noopener" title="Ouvrir le mur seul, pour un second écran"><b>Second écran ↗</b></a>'
        : '<a class="pw-brand" href="/simhub.html#mur" aria-label="Retour au module Plugin SimHub"><img src="/images/endurance-manager-logo.webp" alt="" width="30" height="30"><b>Mur des stands</b></a>'
    }
    ${session}<div class="pw-status">${link}${rate}${full}</div></div>`;
}

function driverCard(feed: Row) {
  const snap = feed.snap,
    me = meOf(feed),
    sorted = order(feed),
    classPlace = sorted.filter((car: any) => car.cls === me.cls).indexOf(me) + 1;
  return `<div class="pw-driver pw-card">
    <div class="pw-carnum">#${esc(me.num || '--')}</div>
    <div class="pw-who"><b translate="no">${esc(snap.me.driver || feedName(feed))}</b><span translate="no">${esc(snap.me.car || model(me))}</span></div>
    <div class="pw-facts">
      <div><span>Position</span><b>P${placeOf(feed, me)}</b></div>
      <div><span>${esc(clsName(me.cls) || 'Catégorie')}</span><b style="color:${classColor(me.cls)}">P${classPlace}</b></div>
      <div><span>Tour</span><b>${(me.laps || 0) + 1}</b></div>
    </div>
    <div class="pw-track" translate="no">📍 ${esc(snap.track)}</div></div>`;
}

function carsStrip() {
  const list = feedList();
  if (list.length < 2) return '';
  return `<div class="pw-cars" role="group" aria-label="Voiture suivie">${list
    .map(
      feed => `<button type="button" data-feed="${esc(feed.key)}" aria-pressed="${feed.key === view.key}">
    <i style="background:${esc(feedColor(feed))}"></i>${esc(feedName(feed))}<small>${esc(feed.snap.me.vehicle)}${isLive(feed) ? '' : ' · hors ligne'}</small></button>`
    )
    .join('')}</div>`;
}

const tabs = () =>
  `<nav class="pw-tabs pw-card" role="tablist">${TABS.map(
    ([id, label, short, icon], index) => `<button type="button" role="tab" data-tab="${id}" aria-selected="${view.tab === id}">
  <span class="pw-tab-icon" aria-hidden="true">${icon}</span><span class="pw-long">${label}</span><span class="pw-short">${short}</span><kbd>${index + 1}</kbd></button>`
  ).join('')}</nav>`;

// A gap as PitData shows it: seconds, or laps once a lap down.
const gapText = (seconds: number, laps: any) => (known(laps) && laps > 0 ? `+${laps} T` : known(seconds) ? `+${fr(seconds, 3)}s` : '—');
// The game counts stops only in some sessions (0 in practice): our own are the ones the plugin measured.
const stopsOf = (feed: Row, car: any) =>
  car.id === feed.snap.me.id ? Math.max(car.stops || 0, (feed.ours.stops || []).length) : (car.stops ?? 0);
const lastStopOf = (feed: Row, car: any) =>
  car.id === feed.snap.me.id ? (feed.ours.stops?.at(-1)?.lane ?? feed.cars[car.id]?.stop) : feed.cars[car.id]?.stop;
function pitCell(feed: Row, car: any) {
  if (car.pit === 2) return chip('GARAGE', 'warn');
  if (car.pit) return chip('PIT IN', 'warn');
  const last = lastStopOf(feed, car);
  return `<b>${stopsOf(feed, car)}</b>${known(last) ? chip(`${fr(last, 1)}s`, 'stop') : ''}`;
}
const clsPill = (cls: string) => `<span class="pw-cls" style="--cls:${classColor(cls)}">${esc(clsName(cls) || '—')}</span>`;
// The game gives each car's tank in %: of its virtual energy for a Hypercar or a GT3, of its fuel for the other
// classes, shown in litres when the tank is known: ours for our class, the Oreca 07's (75 L) for the LMP2.
const LMP2_TANK = 75;
const onEnergy = (cls: string) => /hyper|lmh|lmdh|gt3/i.test(cls || '');
function litresPer(feed: Row, car: any) {
  const me = feed.snap.me,
    cls = car.cls || '';
  if (onEnergy(cls)) return null;
  const hasVe: boolean = me.energyModel?.version === 1 ? me.energyModel.hasVe : known(me.ve);
  if (cls === me.cls && !hasVe && me.capacity > 0) return me.capacity / 100;
  return /p2/i.test(cls) ? LMP2_TANK / 100 : null;
}
// The game gives 0 for a car whose tank it does not share (other players online): shown as unknown.
function tankCell(car: any, perCent: number | null = null) {
  if (!(known(car.tank) && car.tank > 0)) return '<span class="pw-dim">—</span>';
  const level = Math.max(0, Math.min(100, car.tank)),
    color = level < 15 ? 'var(--pw-red)' : level < 35 ? 'var(--pw-yellow)' : 'var(--pw-green)';
  return `<span class="pw-tank" style="--tank:${level}%;--bar:${color}"><b>${perCent ? `${fr(level * perCent, 1)} L` : `${fr(level, 0)}%`}</b><i></i></span>`;
}
const numCell = (car: any) => `<td class="pw-num">#${esc(car.num || '')}</td>`;
const nameCell = (car: any) => `<td class="pw-name"><b>${esc(car.driver)}</b></td>`;

function board(feed: Row) {
  const snap = feed.snap,
    race = isRace(snap.session);
  const classes = [...new Set<string>(snap.field.map((car: any) => car.cls).filter(Boolean))];
  if (view.cls !== 'all' && !classes.includes(view.cls)) view.cls = 'all';
  const modes = `<div class="pw-seg" role="group" aria-label="Vue">${MODES.map(([id, label, icon]) => `<button type="button" data-mode="${id}" aria-pressed="${view.mode === id}">${icon} ${label}</button>`).join('')}</div>`;
  const chips =
    view.mode === 'all' && classes.length > 1
      ? `<div class="pw-filters" role="group" aria-label="Catégorie"><button type="button" data-cls="all" aria-pressed="${view.cls === 'all'}">Toutes les classes</button>${classes.map(cls => `<button type="button" data-cls="${esc(cls)}" aria-pressed="${view.cls === cls}" style="--cls:${classColor(cls)}">${esc(clsName(cls))}</button>`).join('')}</div>`
      : '';
  const body = view.mode === 'rel' ? relative(feed) : view.mode === 'opp' ? opponents(feed) : general(feed, race);
  const title =
    view.mode === 'rel' ? 'Relatif sur la piste' : view.mode === 'opp' ? `Opposants ${esc(meOf(feed)?.cls || '')}` : 'Classement en direct';
  return card(`🏆 ${title} <small>${snap.field.length} concurrents</small>`, `${chips}${body}`, modes);
}

function general(feed: Row, race: boolean) {
  const snap = feed.snap,
    sorted = order(feed).filter((car: any) => view.cls === 'all' || car.cls === view.cls);
  const bestOf = new Map();
  for (const car of snap.field) if (car.best > 0 && (!bestOf.has(car.cls) || car.best < bestOf.get(car.cls))) bestOf.set(car.cls, car.best);
  const classPlaces = new Map();
  const rows = sorted
    .map((car: any) => {
      const place = (classPlaces.get(car.cls) || 0) + 1;
      classPlaces.set(car.cls, place);
      const info = feed.cars[car.id] || {},
        ours = car.id === snap.me.id;
      const gap = race
        ? place === 1
          ? '<span class="pw-green">LEADER</span>'
          : gapText(info.lead, info.leadLaps)
        : car.best > 0 && bestOf.get(car.cls)
          ? place === 1
            ? '<span class="pw-green">MEILLEUR</span>'
            : `+${fr(car.best - bestOf.get(car.cls), 3)}s`
          : '—';
      const best =
        car.best > 0 ? `<span class="${car.best === bestOf.get(car.cls) ? 'pw-purple' : 'pw-green'}">${lapTime(car.best)}</span>` : '—';
      return `<tr class="${ours ? 'us' : ''}">
      <td class="pw-pos">P${placeOf(feed, car)}</td>${numCell(car)}<td class="pw-opt">${clsPill(car.cls)}</td>
      ${nameCell(car)}<td class="pw-team pw-opt2">${esc(model(car))}</td>
      <td class="pw-n">${gap}</td><td class="pw-n pw-opt">${car.laps ?? '—'}</td><td class="pw-n pw-opt">${lapTime(car.last)}</td>
      <td class="pw-n">${best}</td><td class="pw-n pw-opt">${tankCell(car, litresPer(feed, car))}</td><td class="pw-n pw-stand">${pitCell(feed, car)}</td></tr>`;
    })
    .join('');
  return `<div class="pw-table"><table><thead><tr><th>Pos</th><th class="pw-yellow">#</th><th class="pw-opt">Cat</th><th>Pilote / équipe</th><th class="pw-opt2">Équipe</th><th class="pw-n">${race ? 'Écart leader' : 'Écart'}</th>
    <th class="pw-n pw-opt">Tours</th><th class="pw-n pw-opt">Dernier tour</th><th class="pw-n">Meilleur tour</th><th class="pw-n pw-opt" title="Énergie virtuelle restante (Hypercar, GT3) ou carburant (autres catégories)">Énergie / carb.</th><th class="pw-n">Stands / arrêt</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

// Every car around us on track, seconds ahead or behind at our pace, whatever its class: who we are about to catch,
// who is coming. Blue: a lap or more behind us (we lap him), orange: ahead of us by a lap or more.
function relative(feed: Row) {
  const snap = feed.snap,
    me = meOf(feed),
    lap = ourPace(feed),
    length = snap.length;
  if (!me || !lap || !length) return '<p class="pw-note">Le relatif s’affiche dès que la voiture a fait un tour.</p>';
  const at = (car: any) => timeAt(snap.me.profile, ((car.dist || 0) / length + 1) % 1, lap);
  const run = (car: any) => (car.laps || 0) + Math.max(0, car.dist || 0) / length;
  const list = snap.field
    .filter((car: any) => car.pit !== 2)
    .map((car: any) => {
      let gap = at(car) - at(me);
      gap = (((gap % lap) + lap * 1.5) % lap) - lap / 2;
      return {car, gap, laps: Math.round(run(car) - run(me) - gap / lap)};
    })
    .sort((a: any, b: any) => b.gap - a.gap);
  const index = list.findIndex((item: Row) => item.car.id === me.id);
  const shown = list.slice(Math.max(0, index - 6), index + 7);
  const rows = shown
    .map(
      ({car, gap, laps}: Row) => `<tr class="${car.id === me.id ? 'us' : laps < 0 ? 'down' : laps > 0 ? 'up' : ''}">
    <td class="pw-pos">P${placeOf(feed, car)}</td>${numCell(car)}<td class="pw-opt">${clsPill(car.cls)}</td>${nameCell(car)}
    <td class="pw-n pw-big">${car.id === me.id ? '' : `${signed(gap, 1)}s`}</td><td class="pw-n pw-opt">${laps ? `${laps > 0 ? '+' : '−'}${Math.abs(laps)} T` : ''}</td>
    <td class="pw-n">${lapTime(car.last)}</td><td class="pw-n pw-stand">${car.pit ? chip(car.pit === 2 ? 'GARAGE' : 'PIT IN', 'warn') : ''}</td></tr>`
    )
    .join('');
  return `<div class="pw-table"><table><thead><tr><th>Pos</th><th class="pw-yellow">#</th><th class="pw-opt">Cat</th><th>Pilote / équipe</th><th class="pw-n">Sur nous</th><th class="pw-n pw-opt">Tours</th><th class="pw-n">Dernier tour</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="pw-note">Secondes sur la piste à notre rythme : + devant nous, − derrière. <span class="pw-blue">Bleu</span> : on lui prend un tour, <span class="pw-orange">orange</span> : il nous prend un tour.</p>`;
}

// Our class only, to read each car's strategy: its gap to us, its pace over 5 laps, the tyres it has on, its damage, what
// is left in its tank, what a lap uses (5-lap average) and how many laps that lasts. Raw figures, no advice.
const COMPOUNDS: [RegExp, string][] = [
  [/wet|rain|pluie/i, 'W'],
  [/soft|tendre/i, 'S'],
  [/hard|dur/i, 'H'],
  [/med/i, 'M']
];
function tyreCell(name: string) {
  if (!name) return '<span class="pw-dim">—</span>';
  const letter = COMPOUNDS.find(([test]) => test.test(name))?.[1] || name[0].toUpperCase();
  return `<span class="pw-compound ${letter}" title="${esc(name)}">${esc(letter)}</span>`;
}
function damageCell(value: any) {
  if (!known(value)) return '<span class="pw-dim">—</span>';
  return value <= 0
    ? chip('AUCUN', 'good')
    : value < 30
      ? chip('LÉGERS', 'warn')
      : value < 65
        ? chip('MOYENS', 'bad')
        : chip('GRAVES', 'bad');
}
function opponents(feed: Row) {
  const snap = feed.snap,
    me = meOf(feed),
    race = isRace(snap.session);
  if (!me) return '';
  const mine = order(feed).filter((car: any) => car.cls === me.cls),
    our = feed.cars[me.id] || {};
  const lead = (car: any) =>
    car === mine[0] ? {s: 0, laps: 0} : {s: feed.cars[car.id]?.lead ?? null, laps: feed.cars[car.id]?.leadLaps ?? 0};
  const us = lead(me);
  const rows = mine
    .map((car: any, index: number) => {
      const info = feed.cars[car.id] || {},
        them = lead(car),
        ours = car === me;
      // In a race + ahead of us; in practice, the best lap's difference (+ slower than ours).
      const laps = us.laps - them.laps;
      const value = ours
        ? null
        : race && (them.laps || us.laps)
          ? laps
            ? `${laps > 0 ? '+' : '−'}${Math.abs(laps)} T`
            : '—'
          : race && known(them.s) && known(us.s)
            ? `${signed(us.s - them.s, 1)}s`
            : car.best > 0 && me.best > 0
              ? `${signed(car.best - me.best, 3)}s`
              : '—';
      const gap =
        value === null ? '' : `<span class="${/^\+/.test(value) ? 'pw-red' : /^−/.test(value) ? 'pw-green' : ''}">${value}</span>`;
      const diff = known(info.avg5) && known(our.avg5) && !ours ? info.avg5 - our.avg5 : null;
      const pace = known(diff) ? ` <small class="${diff < 0 ? 'pw-red' : 'pw-green'}">${signed(diff, 2)}</small>` : '';
      // Our own car: what our plugin reads of it when the field's row has nothing.
      const compound = car.cmp || (ours ? snap.me.compound : null),
        damage = car.dmg ?? (ours ? snap.me.damage : null);
      const use = info.use5,
        perCent = litresPer(feed, car),
        left = known(use) && use > 0 && known(car.tank) && car.tank > 0 ? car.tank / use : null;
      const leftTone = !known(left) ? '' : left < 4 ? 'pw-red' : left < 8 ? 'pw-yellow' : 'pw-green';
      return `<tr class="${ours ? 'us' : ''}"><td class="pw-pos">P${index + 1}</td>${numCell(car)}${nameCell(car)}<td class="pw-n pw-big">${gap}</td>
      <td class="pw-n">${lapTime(info.avg5)}${pace}</td><td>${tyreCell(compound)}</td><td class="pw-opt">${damageCell(damage)}</td>
      <td class="pw-n">${tankCell(car, perCent)}</td><td class="pw-n pw-opt">${known(use) ? (perCent ? `${fr(use * perCent, 2)} L` : `${fr(use, 1)} %`) : '—'}</td><td class="pw-n"><b class="${leftTone}">${known(left) ? `${fr(left, 1)} t` : '—'}</b></td>
      <td class="pw-n pw-opt">${known(info.sinceStop) ? info.sinceStop : '—'}</td><td class="pw-n pw-stand">${pitCell(feed, car)}</td></tr>`;
    })
    .join('');
  return `<div class="pw-table"><table><thead><tr><th>Pos</th><th class="pw-yellow">#</th><th>Pilote / équipe</th><th class="pw-n">${race ? 'Sur nous' : 'Meilleur / nous'}</th><th class="pw-n">Moy. 5 tours</th>
    <th>Pneus</th><th class="pw-opt">Dégâts</th><th class="pw-n">${onEnergy(snap.me.cls) ? 'Énergie virt.' : 'Carburant'}</th><th class="pw-n pw-opt">Conso / tour</th><th class="pw-n" title="Réserve ÷ conso moyenne sur 5 tours">Tours restants</th>
    <th class="pw-n pw-opt" title="Tours depuis son dernier arrêt">Relais</th><th class="pw-n">Stands / arrêt</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="pw-note">${race ? 'Écart en course : + devant nous, − derrière.' : 'Meilleur tour comparé au nôtre : + plus lent.'} Rythme sur 5 tours : <span class="pw-red">rouge</span> plus rapide que nous. Tours restants : énergie ÷ conso moyenne sur 5 tours.</p>`;
}

function chrono(feed: Row) {
  const snap = feed.snap,
    me = meOf(feed),
    ours = feed.ours,
    info = feed.cars[me.id] || {};
  const running = known(snap.me.cur) ? snap.me.cur + (isLive(feed) && !snap.me.pit ? age(feed) : 0) : null;
  const delta = snap.me.pit ? null : snap.me.delta;
  const lastS = info.lastSectors || [null, null, null],
    bestS = ours.bestSectors || [null, null, null],
    avgS = ours.sectors5 || [null, null, null];
  // The class's best sectors: the best each car of our class did.
  const classS = [0, 1, 2].map(index => {
    const values = snap.field
      .filter((car: any) => car.cls === me.cls)
      .map((car: any) => feed.cars[car.id]?.best?.[index])
      .filter((value: any) => known(value) && value > 0);
    return values.length ? Math.min(...values) : null;
  });
  const sum = (list: any[]) => (list.every(known) ? list.reduce((a: any, b: any) => a + b, 0) : null);
  const sec = (value: any) => (known(value) ? fr(value, 3) : '--.---');
  const colour = (value: any, index: number) =>
    !known(value)
      ? ''
      : known(classS[index]) && value <= classS[index] + 0.001
        ? 'pw-purple'
        : known(bestS[index]) && value <= bestS[index] + 0.001
          ? 'pw-green'
          : '';
  const sectors = [0, 1, 2]
    .map(
      index => `<div class="pw-sector"><span class="pw-sec">S${index + 1}</span>
    <b class="${colour(lastS[index], index)}">${sec(lastS[index])}</b><b>${sec(avgS[index])}</b><b class="pw-green">${sec(bestS[index])}</b><b class="pw-purple">${sec(classS[index])}</b></div>`
    )
    .join('');
  const classBest = Math.min(...snap.field.filter((car: any) => car.cls === me.cls && car.best > 0).map((car: any) => car.best));
  const record = me.best > 0 && me.best <= classBest + 0.001;
  const laps = [...(ours.laps || [])].reverse();
  const timed = laps.filter(lap => lap.t > 0 && !lap.pit).map(lap => lap.t),
    best = timed.length ? Math.min(...timed) : null;
  const history = laps.length
    ? laps
        .map(
          lap => `<tr><td class="pw-pos">T${lap.n}</td><td class="pw-n${lap.t && lap.t === best ? ' pw-green' : ''}">${lapTime(lap.t)}</td>
    <td class="pw-n">${lap.t && lap.t === best ? chip('RECORD', 'good') : known(best) && lap.t > 0 ? `+${fr(lap.t - best, 3)}s` : '—'}</td>
    ${[0, 1, 2].map(index => `<td class="pw-n pw-opt">${known(lap.s?.[index]) ? fr(lap.s[index], 3) : '—'}</td>`).join('')}
    <td class="pw-n pw-yellow">${known(lap.fuel) ? `${fr(lap.fuel, 2)} L` : '—'}</td><td class="pw-n pw-cyan">${known(lap.ve) ? `${fr(lap.ve, 2)} %` : '—'}</td>
    <td class="pw-name pw-opt">${esc(lap.driver || '')}</td><td class="pw-stand">${lap.pit ? chip('STAND', 'warn') : ''}</td></tr>`
        )
        .join('')
    : '<tr><td colspan="10" class="pw-note">Les tours s’ajoutent ici à chaque passage sur la ligne.</td></tr>';
  const limits = known(snap.me.limits) ? snap.me.limits : 0,
    pen = me.pen ?? 0,
    clean = !limits && !pen;
  return `<div class="pw-grid pw-chrono-grid">
    ${card(
      '⏱️ Chronométrage',
      `<div class="pw-session-pill">Temps restant <b>${clock(timeLeft(feed))}</b></div>
      <div class="pw-hero"><div class="pw-box pw-lapno"><span>Tour actuel</span><b>T ${(me.laps || 0) + 1}</b></div>
        <div class="pw-box pw-live"><span>Temps au tour en direct</span><b>${lapTime(running)}</b></div></div>
      <div class="pw-row3">
        ${box('Delta meilleur', known(delta) ? `${signed(delta, 3)}s` : '—', known(delta) ? (delta < 0 ? 'plus rapide que notre meilleur' : 'plus lent que notre meilleur') : '', known(delta) ? (delta < 0 ? 'good' : 'bad') : '')}
        ${box('Dernier tour', lapTime(me.last), 'tour précédent')}
        ${box('Meilleur tour', lapTime(me.best), record ? 'meilleur de la catégorie' : 'record perso de séance', record ? 'purple' : 'good')}
      </div>`
    )}
    ${card(
      '🚩 Secteurs du tour',
      `<div class="pw-sector pw-sector-head"><span></span><span>Dernier</span><span>Moy. 5</span><span>Perso</span><span>Catégorie</span></div>${sectors}
      <div class="pw-sector pw-sector-foot"><span class="pw-sec">Σ</span><b>${lapTime(me.last)}</b><b>${lapTime(ours.avg5)}</b><b class="pw-green">${lapTime(sum(bestS))}</b><b class="pw-purple">${lapTime(sum(classS))}</b></div>`
    )}
    ${card(
      '🚫 Limites de piste',
      `<div class="pw-row2">${box('Points', fr(limits, limits % 1 ? 1 : 0), 'cette séance', limits ? 'warn' : 'good')}${box('Pénalités', pen, '', pen ? 'bad' : 'good')}</div>`,
      chip(clean ? 'CONFORME' : 'ATTENTION', clean ? 'good' : 'warn')
    )}
  </div>
  ${card(
    `📜 Historique des tours <small>${laps.length} tours</small>`,
    `<div class="pw-table"><table><thead><tr><th>Tour</th><th class="pw-n">Temps</th><th class="pw-n">Écart</th><th class="pw-n pw-opt">S1</th><th class="pw-n pw-opt">S2</th><th class="pw-n pw-opt">S3</th>
    <th class="pw-n">Carburant</th><th class="pw-n">Énergie</th><th class="pw-opt">Pilote</th><th></th></tr></thead><tbody>${history}</tbody></table></div>`
  )}`;
}

// Colours of temperatures: blue cold, green in its window, yellow then red too hot.
const tyreColor = (value: any) =>
  !known(value)
    ? 'var(--pw-muted)'
    : value < 60
      ? 'var(--pw-blue)'
      : value < 75
        ? 'var(--pw-cyan)'
        : value <= 100
          ? 'var(--pw-green)'
          : value <= 110
            ? 'var(--pw-yellow)'
            : 'var(--pw-red)';
const brakeColor = (value: any) =>
  !known(value)
    ? 'var(--pw-muted)'
    : value < 250
      ? 'var(--pw-blue)'
      : value <= 650
        ? 'var(--pw-green)'
        : value <= 850
          ? 'var(--pw-orange)'
          : 'var(--pw-red)';

function car(feed: Row) {
  const snap = feed.snap,
    me = snap.me,
    control = me.control || {},
    energy = energyOf(feed),
    pace = ourPace(feed),
    now = lastFrame(feed);
  const service = me.service,
    model = me.energyModel?.version === 1 ? me.energyModel : null,
    stops = feed.ours.stops || [];
  const stopFor = (kind: string) =>
    stationary(kind, {service, energy: energy.ve && known(me.ve) ? me.ve : null, fuel: me.fuel, capacity: me.capacity, stops});
  const gauge = (icon: string, label: string, value: any, max: number) =>
    `<div class="pw-gauge"><span>${icon} ${label}</span><i style="--level:${known(value) ? Math.max(0, Math.min(100, (value / max) * 100)) : 0}%"></i><b>${known(value) ? `${fr(value, 0)}°C` : '—'}</b></div>`;
  const setting = (label: string, value: any, tone: string, text = value) =>
    known(value) ? `<div class="pw-set ${tone}"><span>${label}</span><b>${text}</b></div>` : '';
  const settings = [
    setting('ABS', control.abs, 'red'),
    setting('Répartition', control.bias, 'red', `${fr(control.bias, 1)}%`),
    setting('TC', control.tc, 'blue'),
    setting('TC Cut', control.cut, 'blue'),
    setting('TC Slip', control.slip, 'blue'),
    setting('Carto moteur', control.map, 'yellow'),
    setting('Migration', control.mig, 'yellow'),
    setting('Barre AV', control.arbF, 'grey'),
    setting('Barre AR', control.arbR, 'grey')
  ].join('');
  const cockpit = card(
    '🎛️ Poste de pilotage',
    `<div class="pw-cockpit">
      <div class="pw-gauges">${gauge('💧', 'Eau', me.water, 130)}${gauge('🛢️', 'Huile', me.oil, 150)}</div>
      ${speedo(now)}
      <div class="pw-pitstate">${box('Stands', me.pit === 2 ? 'GARAGE' : me.pit ? 'PIT LANE' : 'PISTE', '', me.pit ? 'warn' : 'good')}${box('Météo', known(snap.rain) ? `${fr(snap.rain * 100, 0)}% pluie` : '—', known(snap.trackTemp) ? `piste ${fr(snap.trackTemp, 0)}°C · air ${fr(snap.air, 0)}°C` : '')}</div>
    </div>${settings ? `<div class="pw-settings">${settings}</div>` : ''}`
  );
  const damage = known(me.damage) ? me.damage : null;
  // The car from above (front up) in the game's eight dent zones, and the rear wing (the only part that comes off in LMU).
  const dents = me.dents,
    zone = (level: any) => ['var(--pw-text2)', 'var(--pw-yellow)', 'var(--pw-red)'][level] || 'var(--pw-muted)';
  // The outline in the game's eight zones (0 front, then round by the left), each stroke coloured by its dents.
  const outline = [
    'M52 16H88',
    'M52 16Q32 18 30 42V64',
    'M30 64Q34 117 30 170',
    'M30 170V194Q30 212 48 214',
    'M48 214H92',
    'M92 214Q110 212 110 194V170',
    'M110 170Q106 117 110 64',
    'M110 64V42Q108 18 88 16'
  ];
  const hub = (x: any, y: any) => `<rect x="${x}" y="${y}" width="14" height="30" rx="4" class="pw-dent-wheel"/>`;
  const drawing = dents
    ? `<svg class="pw-car-dents" viewBox="0 0 140 240" role="img" aria-label="Dégâts par zone">
      <g class="pw-dent-arms"><path d="M26 51L52 38L52 64ZM26 183L52 170L52 196ZM114 51L88 38L88 64ZM114 183L88 170L88 196Z"/></g>
      ${hub(12, 36)}${hub(114, 36)}${hub(12, 168)}${hub(114, 168)}
      <rect x="50" y="78" width="40" height="70" rx="16" class="pw-dent-cockpit"/>
      ${outline.map((d, index) => `<path d="${d}" stroke="${zone(dents[index])}" class="pw-dent-zone"/>`).join('')}
      <path d="M56 214V222M84 214V222" class="pw-dent-pillar"/>
      <rect x="34" y="222" width="72" height="9" rx="2" class="pw-dent-wing${me.detached ? ' off' : ''}"/>
    </svg>`
    : '';
  const damageCard = card(
    '🛠️ Dégâts',
    `<div class="pw-damage${dents ? ' with-car' : ''}" style="--level:${damage || 0}%;--bar:${!damage ? 'var(--pw-green)' : damage < 30 ? 'var(--pw-yellow)' : damage < 65 ? 'var(--pw-orange)' : 'var(--pw-red)'}">
      ${drawing}<div class="pw-damage-sum"><b>${known(damage) ? `${fr(damage, 0)}%` : '—'}</b><i></i>
      ${dents ? `<div class="pw-wing ${me.detached ? 'bad' : 'good'}"><span>Aileron arrière</span><b>${me.detached ? 'ARRACHÉ' : 'En place'}</b></div>` : ''}</div></div>`,
    known(damage)
      ? chip(
          !damage ? 'AUCUN DÉGÂT' : damage < 30 ? 'DÉGÂTS MINEURS' : damage < 65 ? 'DÉGÂTS MOYENS' : 'DÉGÂTS GRAVES',
          !damage ? 'good' : damage < 65 ? 'warn' : 'bad'
        )
      : '',
    'pw-damage-card'
  );
  // Fuel and virtual energy side by side, each with what it lasts at the 5-lap average (or plugin's energyModel).
  const tank = (
    title: string,
    icon: string,
    value: number | null,
    unit: string,
    full: number | null,
    last: number | null,
    perLap: number | null,
    cls: string,
    modelLaps: number | null = null,
    source: string | null = null
  ) => {
    const laps = model ? modelLaps : known(value) && perLap && perLap > 0 ? value / perLap : null;
    const lapsText = known(laps) ? `${model && source !== 'HUD' ? '≈ ' : ''}${fr(laps, 1)} t` : '—';
    const tankPace: number | null = model?.paceStrategic ?? pace;
    return `<div class="pw-tank-card ${cls}"><div class="pw-tank-head"><span>${icon} ${title}</span><b>${known(value) ? `${fr(value, 1)} ${unit}` : '—'}</b></div>
      <i class="pw-level" style="--level:${known(value) && full && full > 0 ? Math.max(0, Math.min(100, (value / full) * 100)) : 0}%"></i>
      <div class="pw-row2">${box('Dernier tour', known(last) ? `${fr(last, 2)} ${unit}` : '—')}${box('Moyenne 5 tours', known(perLap) ? `${fr(perLap, 2)} ${unit}/t` : '—')}
        ${box('Tours estimés', lapsText)}${box('Temps restant', known(laps) && tankPace ? clock(laps * tankPace) : '—')}</div></div>`;
  };
  const ours = feed.ours,
    ve = energy.ve;
  // From our own stops: the pit lane without the time stopped, and what a stop costs on top of the same stretch at racing
  // speed (drive, measured by the plugin) once the car is filled up and on 4 new tyres. The deadline is the last lap the
  // tank still covers at our 5-lap average (or the plugin's safeLaps).
  const recent = stops.slice(-5),
    traverse = recent.length ? median(recent.map((stop: Row) => stop.lane - stop.stopped)) : null;
  const drives = recent.map((stop: Row) => stop.drive).filter(known),
    lost = drives.length && known(stopFor('tyres')) ? median(drives)! + stopFor('tyres')! : null;
  const pitLaps = model ? energy.safeLaps : energy.laps,
    before = known(pitLaps) ? Math.floor(pitLaps) : null,
    finish = model ? energy.stops === 0 : known(energy.missing) && energy.missing <= 0;
  const energyCard = card(
    '⚡ Énergie et consommation',
    `<div class="pw-row2 pw-tanks${ve ? '' : ' single'}">
      ${tank('Carburant', '⛽', me.fuel, 'L', me.capacity, ours.lastFuel, ours.fuel5, 'fuel', model?.fuelLaps ?? null, model?.fuelLapsSource ?? null)}
      ${ve ? tank('Énergie virtuelle', '⚡', me.ve, '%', 100, ours.lastVe, ours.ve5, 've', model?.veLaps ?? null, model?.veLapsSource ?? null) : ''}
    </div>
    <h3>🧮 Ravitaillement</h3>
    <div class="pw-row3">
      ${box('Pour finir', known(energy.need) ? `${fr(energy.need, 1)} ${energy.unit}` : '—', known(energy.left) ? `${fr(energy.left, 1)} tours${known(energy.stops) ? ` · ${energy.stops} arrêt${energy.stops > 1 ? 's' : ''}` : ' à notre moyenne'}` : 'à notre moyenne')}
      ${box('Arrêt plein', known(stopFor('energy')) ? `${fr(stopFor('energy'), 1)} s` : '—', 'immobile')}
      ${box('Plein + 4 pneus', known(stopFor('tyres')) ? `${fr(stopFor('tyres'), 1)} s` : '—', 'immobile')}
      ${box('Traversée des stands', known(traverse) ? `${fr(traverse, 1)} s` : '—', known(traverse) ? 'voie des stands, sans l’arrêt' : 'après notre 1er arrêt')}
      ${box('Temps perdu par arrêt', known(lost) ? `${fr(lost, 1)} s` : '—', known(lost) ? 'plein + 4 pneus, contre un tour normal' : 'après notre 1er arrêt')}
      ${box('Rentrer au plus tard', finish ? 'Pas besoin' : known(before) ? `T ${(meOf(feed)?.laps || 0) + before}` : '—', finish ? 'assez pour finir' : known(before) ? (before === 0 ? 'ce tour' : `dans ${before} tour${before > 1 ? 's' : ''}`) : 'à notre moyenne', finish ? 'good' : known(before) && before <= 2 ? 'warn' : '')}
    </div>`
  );
  // The tread's three temperatures as the game shows them (plugin 2.4), laid out as on the car (outer side out), their
  // mean in big; older plugins give only the carcass.
  const tyreTemps = (w: any, index: number) => {
    if (!w.tread)
      return `<div class="pw-tyre" style="--temp:${tyreColor(w.carcass)}"><b>${known(w.carcass) ? `${fr(w.carcass, 0)}°C` : '—'}</b><small>carcasse</small></div>`;
    const [inner, middle, outer] = w.tread,
      mean = (inner + middle + outer) / 3,
      row = index % 2 ? [inner, middle, outer] : [outer, middle, inner];
    return `<div class="pw-tyre" style="--temp:${tyreColor(mean)}"><b>${fr(mean, 0)}°C</b><span class="pw-tread">${row.map(value => `<i style="--temp:${tyreColor(value)}">${fr(value, 0)}</i>`).join('')}</span></div>`;
  };
  // Laid out as on the car, left wheels mirrored by right ones: wear gauge and pressure on the outer side, the last
  // lap's wear on the inner side, by the brake. Wear is what the tyre has lost (100 − what the game says is left).
  const wheel = (w: any, index: number) => {
    const wear5 = ours.wear5?.[index],
      lastWear = ours.laps?.at(-1)?.wear?.[index],
      worn = known(w.left) ? 100 - w.left : null;
    const color = !known(worn) ? 'var(--pw-muted)' : worn < 40 ? 'var(--pw-green)' : worn < 65 ? 'var(--pw-yellow)' : 'var(--pw-red)';
    const gauge = `<div class="pw-wear" style="--wear:${known(worn) ? Math.max(0, Math.min(100, worn)) : 0}%;--bar:${color}"><b>${known(worn) ? `${fr(worn, 1)}%` : '—'}</b><i></i><small>usure</small></div>`;
    const boxes = [
      box('Pression', known(w.kpa) ? `<span class="pw-cyan">${fr(w.kpa, 0)}</span> kPa` : '—'),
      box('Moyenne', known(wear5) ? `${fr(wear5, 2)}%/t` : '—'),
      box('Dernier tour', known(lastWear) ? `${fr(lastWear, 2)}%` : '—')
    ];
    return `<div class="pw-wheel"><div class="pw-wheel-head${index % 2 ? ' right' : ''}"><b>${WHEELS[index]}</b>${me.compound ? chip(esc(me.compound.toUpperCase()), 'compound') : ''}</div>
      <div class="pw-wheel-body${index % 2 ? ' right' : ''}">
        ${gauge}${tyreTemps(w, index)}
        <div class="pw-brake" style="--temp:${brakeColor(w.brake)}"><i></i><b>${known(w.brake) ? `${fr(w.brake, 0)}°C` : '—'}</b><small>frein</small></div>
      </div>
      <div class="pw-row3">${(index % 2 ? boxes.reverse() : boxes).join('')}</div></div>`;
  };
  const tyres = card('🛞 Pneus et freins', `<div class="pw-wheels">${me.wheels.map(wheel).join('')}</div>`);
  return `<div class="pw-grid pw-car-top">${cockpit}${damageCard}</div><div class="pw-grid pw-car-bottom">${energyCard}${tyres}</div>`;
}

// The last minute of our car as curves (drawn into the canvases after each redraw), and our laps as graphs.
const CURVES: [id: string, legend: string[][], values: (now: any) => string][] = [
  [
    'pedals',
    [
      ['Accélérateur', 'green'],
      ['Frein', 'red']
    ],
    (now: any) => (now ? `Accél. <b class="pw-green">${fr(now.throttle, 0)}%</b> Frein <b class="pw-red">${fr(now.brake, 0)}%</b>` : '')
  ],
  [
    'v',
    [
      ['Vitesse (km/h)', 'cyan'],
      ['Rapport', 'purple']
    ],
    (now: any) => (now ? `Vitesse <b class="pw-cyan">${fr(now.v, 0)} km/h</b> Rapport <b class="pw-purple">${gearText(now.gear)}</b>` : '')
  ],
  ['steer', [['Volant (%)', 'yellow']], (now: any) => (now ? `Volant <b class="pw-yellow">${signed(now.steer, 0)}%</b>` : '')]
];
function teleLive(now: any) {
  const pedal = (label: string, value: any, cls: string) =>
    `<div class="pw-pedal ${cls}"><i style="--level:${known(value) ? Math.max(0, Math.min(100, value)) : 0}%"></i><b>${known(value) ? `${fr(value, 0)}%` : '—'}</b><span>${label}</span></div>`;
  const steer = known(now?.steer) ? Math.max(-100, Math.min(100, now.steer)) : 0;
  return `<div class="pw-tele-live">
      <div class="pw-panel pw-pedals">${pedal('Frein', now?.brake, 'brake')}${pedal('Accél.', now?.throttle, 'gas')}</div>
      <div class="pw-panel pw-wheelbar"><span>Direction (volant) <b>${now ? `${signed(now.steer, 0)}%` : '—'}</b></span><div class="pw-steer"><i style="left:${50 + steer / 2}%"></i></div></div>
      ${speedo(now, 'pw-panel small ')}
    </div>`;
}
const curveNow = (id: any, values: (now: any) => string, now: any) => `<span class="pw-curve-now" data-now="${id}">${values(now)}</span>`;
function tele(feed: Row) {
  const list = teles.get(feed.key) || [],
    now = lastFrame(feed),
    live = card('🕹️ Pédales et volant', teleLive(now));
  const status = `<div class="pw-acq pw-card"><span class="pw-pill ${now ? 'on' : 'off'}"><i></i>${now ? 'Acquisition en direct' : 'En attente des données'}</span><small>Fenêtre glissante : 60 secondes</small></div>`;
  const curves = list.length
    ? CURVES.map(
        ([id, legend, values]) =>
          `<div class="pw-card pw-curve"><div class="pw-card-head">${legend.map(([label, tone]) => chip(label.toUpperCase(), `line ${tone}`)).join('')}${curveNow(id, values, now)}</div><canvas data-curve="${id}" height="150"></canvas></div>`
      ).join('')
    : '<p class="pw-note">Les courbes arrivent quand le pilote roule avec le plugin 2.0 et que cette page est ouverte.</p>';
  return `${live}${status}${curves}${card('📊 Nos tours', lapGraphs(feed))}`;
}

// One bar per lap: its time (pit laps faded) and what it used.
function lapGraphs(feed: Row) {
  const laps = (feed.ours.laps || []).slice(-40);
  const timed = laps.filter((lap: any) => lap.t > 0 && !lap.pit).map((lap: any) => lap.t);
  if (timed.length < 2) return '<p class="pw-note">Les graphes s’affichent après deux tours chronométrés.</p>';
  const graph = (title: string, pick: any, digits: number | 'lap', unit: string, tone: string) => {
    const values = laps.map(pick),
      shown = values.filter(known);
    if (shown.length < 2) return '';
    const sorted = [...shown].sort((a, b) => a - b),
      low = sorted[0],
      high = sorted[Math.floor(sorted.length * 0.9)] || sorted.at(-1);
    const span = Math.max(high - low, 1e-6),
      width = 100 / laps.length;
    const bars = laps
      .map((lap: any, index: number) => {
        const value = values[index];
        if (!known(value)) return '';
        const h = 12 + Math.min(1, (value - low) / span) * 88;
        return `<rect x="${(index * width + width * 0.12).toFixed(2)}" y="${(100 - h).toFixed(2)}" width="${(width * 0.76).toFixed(2)}" height="${h.toFixed(2)}"${lap.pit ? ' class="pit"' : value === low ? ' class="low"' : ''}><title>Tour ${lap.n} : ${digits === 'lap' ? lapTime(value) : `${fr(value, digits)} ${unit}`}</title></rect>`;
      })
      .join('');
    return `<figure class="pw-graph ${tone}"><figcaption>${chip(title.toUpperCase(), `line ${tone}`)} <small>tours ${laps[0].n} à ${laps.at(-1).n} · ${digits === 'lap' ? `${lapTime(low)} à ${lapTime(high)}` : `${fr(low, digits)} à ${fr(high, digits)} ${unit}`}</small></figcaption>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="${title} par tour">${bars}</svg></figure>`;
  };
  const ve = laps.some((lap: any) => known(lap.ve));
  return `${graph('Temps au tour', (lap: any) => (lap.t > 0 ? lap.t : null), 'lap', '', 'cyan')}${graph(ve ? 'Énergie par tour' : 'Carburant par tour', (lap: any) => (ve ? lap.ve : lap.fuel), 2, ve ? '%' : 'L', ve ? 'cyan' : 'yellow')}`;
}

function drawCurves(feed: Row) {
  if (document.hidden || !shown()) return;
  const list = teles.get(feed?.key) || [];
  if (!list.length) return;
  const end = performance.now() / 1000,
    start = end - 60,
    style = getComputedStyle(app);
  for (const canvas of app.querySelectorAll('canvas[data-curve]')) {
    const ratio = window.devicePixelRatio || 1,
      width = canvas.clientWidth,
      height = canvas.clientHeight;
    if (!width) continue;
    const targetWidth = Math.round(width * ratio),
      targetHeight = Math.round(height * ratio);
    const ctx = canvas.getContext('2d');
    if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    } else {
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);
    }
    ctx.strokeStyle = style.getPropertyValue('--pw-grid');
    ctx.lineWidth = 1;
    for (const y of [0.25, 0.5, 0.75]) {
      ctx.beginPath();
      ctx.moveTo(0, y * height);
      ctx.lineTo(width, y * height);
      ctx.stroke();
    }
    for (const x of [0.25, 0.5, 0.75]) {
      ctx.beginPath();
      ctx.moveTo(x * width, 0);
      ctx.lineTo(x * width, height);
      ctx.stroke();
    }
    const line = (pick: any, color: string, min: number, max: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.shadowColor = color;
      ctx.shadowBlur = 6;
      ctx.beginPath();
      let open = false,
        before = null;
      for (const item of list) {
        const value = pick(item);
        if (item.t < start || !known(value) || (before && item.t - before.t > 1)) {
          open = false;
          before = item;
          if (!known(value)) continue;
        }
        const x = ((item.t - start) / 60) * width,
          y = height - 4 - ((Math.max(min, Math.min(max, value)) - min) / (max - min)) * (height - 8);
        if (open) ctx.lineTo(x, y);
        else {
          ctx.moveTo(x, y);
          open = true;
        }
        before = item;
      }
      ctx.stroke();
      ctx.shadowBlur = 0;
    };
    const kind = canvas.dataset.curve,
      color = (name: string) => style.getPropertyValue(`--pw-${name}`);
    if (kind === 'v') {
      line((item: Row) => item.v, color('cyan'), 0, Math.max(100, ...list.map((item: Row) => item.v || 0)));
      line((item: Row) => item.gear, color('purple'), 0, Math.max(6, ...list.map((item: Row) => item.gear || 0)));
    }
    if (kind === 'pedals') {
      line((item: Row) => item.throttle, color('green'), 0, 100);
      line((item: Row) => item.brake, color('red'), 0, 100);
    }
    if (kind === 'steer') line((item: Row) => item.steer, color('yellow'), -100, 100);
  }
}

// ---------- Map (the cars glide between two messages) ----------

// The cars are shown a little in the past, so there is always a next position to glide to: 1.8 s with one position a
// second, 0.3 s with plugin 2.4's ten (KEPT: positions kept per car, a few seconds' worth either way).
const PLAYBACK_DELAY = 1.8,
  QUICK_DELAY = 0.3,
  JUMP = 400,
  KEPT = 30;
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const motions = new Map<any, any>();
let frame: any = null;
function record(feed: Row) {
  let motion = motions.get(feed.key);
  const snap = feed.snap,
    seen = performance.now() / 1000;
  if (motion && (motion.since !== feed.since || snap.et < motion.et - 5)) {
    motions.delete(feed.key);
    motion = null;
  }
  if (!motion) motions.set(feed.key, (motion = {since: feed.since, cars: new Map(), offset: null, et: -Infinity, path: null, box: null}));
  motion.path = addToPath(motion.path, snap);
  if (snap.et <= motion.et) return;
  motion.et = snap.et;
  const offset = snap.et - seen;
  motion.offset = motion.offset === null || Math.abs(offset - motion.offset) > 3 ? offset : motion.offset + (offset - motion.offset) * 0.1;
  for (const car of snap.field) {
    if (!known(car.x) || !known(car.z)) continue;
    if (car.pit !== 2) {
      const box = (motion.box ||= [car.x, car.x, car.z, car.z]);
      box[0] = Math.min(box[0], car.x);
      box[1] = Math.max(box[1], car.x);
      box[2] = Math.min(box[2], car.z);
      box[3] = Math.max(box[3], car.z);
    }
    const list = motion.cars.get(car.id) || [];
    list.push({et: snap.et, x: car.x, z: car.z, pit: car.pit});
    if (list.length > KEPT) list.shift();
    motion.cars.set(car.id, list);
  }
}
// Plugin 2.4: the cars' positions between two snapshots, at the game's clock (et).
function moveCars(feed: Row, et: number, pos: number[][]) {
  const motion = motions.get(feed.key);
  if (!motion || et <= motion.et) return;
  const at = new Map<number, (number | null)[]>(pos.map(([id, x, z]) => [id, [x, z]]));
  motion.et = et;
  motion.quickAt = performance.now();
  if (motion.offset !== null) motion.offset += (et - motion.quickAt / 1000 - motion.offset) * 0.1;
  for (const car of feed.snap.field) {
    const where = at.get(car.id);
    if (!where) continue;
    [car.x, car.z] = where;
    const list = motion.cars.get(car.id) || [];
    list.push({et, x: car.x, z: car.z, pit: car.pit});
    if (list.length > KEPT) list.shift();
    motion.cars.set(car.id, list);
  }
}
function placed(feed: Row, car: any, now = performance.now()) {
  const motion = motions.get(feed.key),
    list = motion?.cars.get(car.id);
  if (!list?.length || still) return [car.x, car.z];
  const quick = motion.quickAt && now - motion.quickAt < 3000;
  const at = now / 1000 + motion.offset - (quick ? QUICK_DELAY : PLAYBACK_DELAY);
  const next = list.findIndex((item: Row) => item.et > at);
  if (next === -1) return [list.at(-1).x, list.at(-1).z];
  if (next === 0) return [list[0].x, list[0].z];
  const a = list[next - 1],
    b = list[next];
  if (Math.hypot(b.x - a.x, b.z - a.z) > JUMP || Boolean(a.pit) !== Boolean(b.pit)) return [a.x, a.z];
  const f = (at - a.et) / (b.et - a.et);
  return [a.x + (b.x - a.x) * f, a.z + (b.z - a.z) * f];
}
const trackLaps = new Map<any, any>();
async function loadLap(track: string) {
  if (!track || trackLaps.has(track)) return;
  trackLaps.set(track, null);
  try {
    const result = await call(`/api/combos/outline?${new URLSearchParams({track})}`);
    if (Array.isArray(result.points) && result.points.length > 20) {
      trackLaps.set(track, result.points);
      render();
    }
  } catch {
    trackLaps.delete(track);
  }
}
function outlineFor(feed: Row) {
  const lap = trackLaps.get(feed.snap.track);
  if (lap) return outlineLines(lap);
  if (feed.mapFromGame) return outlineLines(feed.outline);
  const room = feed.outline || [],
    mine = motions.get(feed.key)?.path || [];
  const merged = mine.length === room.length || !room.length ? mine.map((point: any, index: number) => room[index] || point) : room;
  return outlineLines(merged, feed.snap.length);
}

function map(feed: Row) {
  const snap = feed.snap,
    lines = outlineFor(feed),
    outline = lines.flatMap(line => line.points);
  const cars = snap.field.filter((car: any) => known(car.x) && known(car.z) && car.pit !== 2);
  const whole = feed.mapFromGame || trackLaps.get(snap.track),
    box = whole ? null : motions.get(feed.key)?.box;
  const points = [
    ...outline,
    ...(box
      ? [
          [box[0], box[2]],
          [box[1], box[3]]
        ]
      : whole
        ? []
        : cars.map((car: any) => [car.x, car.z]))
  ];
  const classes = [...new Set<string>(snap.field.map((car: any) => car.cls).filter(Boolean))];
  const head = `${chip(esc(snap.track.toUpperCase()), 'line cyan')}${known(snap.length) ? chip(`${fr(snap.length / 1000, 2)} km`) : ''}${chip(`${cars.length} voitures`)}
    <div class="pw-legend">${classes.map(name => `<span><i style="background:${classColor(name)}"></i>${esc(clsName(name))}</span>`).join('')}<span><i class="us"></i>NOUS</span></div>`;
  if (!points.length) {
    frame = null;
    return card('🗺️ Carte du circuit en direct', '<p class="pw-note">Les positions arrivent dès que la voiture roule.</p>', head);
  }
  const xs = points.map(p => p[0]),
    zs = points.map(p => p[1]);
  const minX = Math.min(...xs),
    maxX = Math.max(...xs),
    minZ = Math.min(...zs),
    maxZ = Math.max(...zs);
  const k = 940 / (Math.max(maxX - minX, maxZ - minZ) || 1);
  frame = {feed, minX, maxZ, k};
  const width = (maxX - minX) * k + 60,
    height = (maxZ - minZ) * k + 60;
  const px = (v: any) => (30 + (v - minX) * k).toFixed(1),
    pz = (v: any) => (30 + (maxZ - v) * k).toFixed(1);
  const path = lines
    .map(line => `M${(line.points as Point[]).map(([x, z]) => `${px(x)},${pz(z)}`).join('L')}${line.closed ? 'Z' : ''}`)
    .join('');
  const dot = (car: any, fill: any, r: any, ours = false) => {
    const [x, z] = placed(feed, car);
    return `<g data-car="${car.id}"${ours ? ' class="us"' : ''} transform="translate(${px(x)},${pz(z)})"><circle r="${r}" fill="${fill}"/><text dy="0.36em">${placeOf(feed, car)}</text></g>`;
  };
  const others = cars
    .filter((car: any) => car.id !== snap.me.id)
    .map((car: any) => dot(car, classColor(car.cls), 11))
    .join('');
  const me = cars.find((car: any) => car.id === snap.me.id);
  return card(
    '🗺️ Carte du circuit en direct',
    `<div class="pw-map-box"><svg class="pw-map" viewBox="0 0 ${width.toFixed(0)} ${height.toFixed(0)}" role="img" aria-label="Position des voitures sur le circuit">
    ${path ? `<path class="road" d="${path}"/><path class="line" d="${path}"/>` : ''}${others}${me ? dot(me, 'var(--pw-cyan)', 15, true) : ''}</svg></div>`,
    head,
    'pw-map-card'
  );
}

let glideId: number | null = null;
const canGlide = () => !still && !document.hidden && shown() && view.tab === 'map' && Boolean(frame?.svg);
function syncGlide() {
  if (canGlide()) {
    if (glideId === null) glideId = requestAnimationFrame(glide);
  } else if (glideId !== null) {
    cancelAnimationFrame(glideId);
    glideId = null;
  }
}
function glide() {
  glideId = null;
  if (!canGlide()) return;
  moveMapMarkers(frame, placed, performance.now());
  glideId = requestAnimationFrame(glide);
}

// ---------- The page ----------

const PANELS: Record<string, (feed: Row) => string> = {board, chrono, car, tele, map};
let previousSections: any = null;

// Keep unchanged sections mounted, including buttons a pilot may be using.
function renderSections(sections: any[]) {
  if (!previousSections) {
    app.innerHTML = sections.map((section: any) => section.html).join('');
  } else {
    for (const [index, {selector, html}] of sections.entries()) {
      if (html === previousSections[index].html) continue;
      const element = app.querySelector(`:scope > ${selector}`);
      if (!html) element.remove();
      else if (element) element.outerHTML = html;
      else app.querySelector(`:scope > ${sections[index + 1].selector}`).insertAdjacentHTML('beforebegin', html);
    }
  }
  previousSections = sections;
}
function render() {
  if (!view.started) return;
  frame = null;
  const feed = current();
  if (!feed) {
    previousSections = null;
    app.innerHTML = `${header(null)}<div class="pw-card pw-empty"><h1>Personne ne roule en ce moment</h1>
      <p>Le mur s’allume dès qu’un pilote de l’équipe roule avec le plugin SimHub, « Partager ma voiture en direct » coché. Cette page se met à jour toute seule.</p></div>`;
    syncGlide();
    return;
  }
  const scroll = window.scrollY;
  renderSections([
    {selector: '.pw-top', html: header(feed)},
    {selector: '.pw-driver', html: driverCard(feed)},
    {selector: '.pw-cars', html: carsStrip()},
    {selector: '.pw-tabs', html: tabs()},
    {selector: '.pw-panel-wrap', html: `<div class="pw-panel-wrap pw-${view.tab}" role="tabpanel">${PANELS[view.tab](feed)}</div>`}
  ]);
  if (frame) bindMapMarkers(frame, app.querySelector('.pw-map'));
  syncGlide();
  if (scroll) window.scrollTo(0, scroll);
  if (view.tab === 'tele') drawCurves(feed);
  if (view.tab === 'map') fitMap();
}

// Between two complete messages (nine times a second), only what those quick messages move is redrawn: the speed and the
// gear, the pedals, the wheel and the curves. The rest of the tab stays as it is until the next complete message.
function renderQuick(feed: Row) {
  if (!view.started || document.hidden || !shown() || (view.tab !== 'car' && view.tab !== 'tele')) return;
  const now = lastFrame(feed),
    panel = app.querySelector('.pw-panel-wrap');
  const parts =
    view.tab === 'car'
      ? [['.pw-speedo', speedo(now)]]
      : [['.pw-tele-live', teleLive(now)], ...CURVES.map(([id, , values]) => [`[data-now="${id}"]`, curveNow(id, values, now)])];
  const places = parts.map(([selector]) => panel?.querySelector(selector));
  // The first frames, or none for 3 s: the tab itself changes.
  if (!now || !previousSections || places.includes(null) || places.includes(undefined)) {
    render();
    return;
  }
  parts.forEach(([, html], index) => {
    places[index].outerHTML = html;
  });
  // The page no longer matches the last complete drawing: the next one replaces the tab.
  previousSections.at(-1).html = null;
  if (view.tab === 'tele') drawCurves(feed);
}

// The map fills what is left of the window under the header and tabs, never more: no scrolling to see the track.
function fitMap() {
  const svg = app.querySelector('.pw-map');
  if (!svg) return;
  const top = svg.getBoundingClientRect().top + window.scrollY;
  svg.style.setProperty('--fit', `${Math.max(240, window.innerHeight - top - 52)}px`);
}
window.addEventListener('resize', () => {
  if (view.tab === 'map') fitMap();
});

function showTab(tab: string) {
  view.tab = tab;
  history.replaceState(null, '', `#${view.tab}`);
  remember();
  tellView();
  if (!embed) window.scrollTo(0, 0);
  render();
}
app.addEventListener('click', (event: any) => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.dataset.tab) return showTab(button.dataset.tab);
  if (button.dataset.mode) {
    view.mode = button.dataset.mode;
    remember();
  } else if (button.dataset.cls) view.cls = button.dataset.cls;
  else if (button.dataset.feed) view.key = button.dataset.feed;
  else if ('full' in button.dataset) {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else (embed || document.documentElement).requestFullscreen().catch(() => {});
    return;
  } else return;
  render();
});
// Keys 1 to 5 open the tabs, as on PitData.
document.addEventListener('keydown', (event: any) => {
  if (!shown() || event.ctrlKey || event.metaKey || event.altKey || /input|textarea|select/i.test(event.target.tagName)) return;
  const tab = TABS[Number(event.key) - 1];
  if (tab) showTab(tab[0]);
});
document.addEventListener('fullscreenchange', render);

async function start() {
  try {
    await call('/api/combos');
  } catch (error: any) {
    renderError(error);
    return;
  }
  view.started = true;
  render();
  connect();
  // Only a selected feed has clocks, ages and curves to refresh.
  setInterval(() => {
    if (current() && shown()) render();
  }, 1000);
  syncGlide();
}
start();
