// Mur des stands: the team's live room. The SimHub plugin of the pilot at the wheel opens a WebSocket with his own key
// (GET /api/combos/plugin/live) and sends a snapshot about once a second; the teammates' pages open one too (GET
// /api/combos/live, signed in, « combos » permission) and receive each car's feed as it comes. One room per community
// (a Durable Object, binding LIVE): every car of the team and every viewer meet there, and a single object stays
// within the free plan however many drivers are on track. The room keeps each car's history (laps, stops, stints,
// laps per driver) and writes it aside every 30 s, so a restart of the object loses at most that much.
//
// As little as possible goes over the network: plugin 1.6 sends only what changed (shared/live.ts mergeSnapshot), the
// pages get a complete feed once then only what changed (diff), the cars' positions only while they show the map, and
// nothing while hidden. The room tells the plugins whether anyone watches ({type:'mode', watch, map}): with nobody,
// they send only what the history needs. Plugin 1.5 and earlier never hear from the room (they would close on it).
//
// Rights are checked when a socket opens and again by making it reconnect after RECHECK. The object is never
// reachable from outside: only these two routes forward to it, with who is connecting in X-Live-* headers.
import type {Feed, LiveFeed, Num, Path, PublicFeed, Raw, Trail} from '../shared/live.ts';
import type {Env} from './types.ts';
import {fail} from './fail.ts';
import {
  cleanFrames,
  cleanPositions,
  cleanSnapshot,
  diff,
  ingest,
  mergeSnapshot,
  positionsOf,
  prune,
  publicFeed,
  raceGaps,
  DELTA_VERSION,
  LIVE_FOR
} from '../shared/live.ts';

const MESSAGE_LIMIT = 256_000;
// A per-connection budget, with a generous burst; never silently drop a delta.
// Exported for deterministic tests; no database or storage writes on the hot path.
interface Budget {
  tokens: number;
  at: number;
  blocked: boolean;
}
export function liveBudget(previous: Budget | null | undefined, role: string, at: number): Budget {
  const rate = role === 'driver' ? 60 : 10;
  const burst = role === 'driver' ? 120 : 40;
  if (previous?.blocked) return previous;
  const tokens = Math.min(burst, (previous?.tokens ?? burst) + (Math.max(0, at - (previous?.at ?? at)) * rate) / 1000);
  return tokens >= 1 ? {tokens: tokens - 1, at, blocked: false} : {tokens, at, blocked: true};
}
type Role = 'driver' | 'viewer';
// What the room knows of a connection (kept with its socket).
interface Connection {
  role: Role;
  user: string;
  guarded: boolean;
  name: string;
  color: string | null;
  until: number;
  conn: string;
  watch?: boolean;
  map?: boolean;
  delta?: boolean;
  mode?: string;
}
const infoOf = (socket: WebSocket): Connection => socket.deserializeAttachment() || {};
const LIVE_CONNECTION_LIMIT = {driver: 12, viewer: 32};
const RECHECK = 4 * 3600_000;
const SAVE_EVERY = 30_000;
// On opening, the page gets the feeds sent to in the last half hour (the latest state of a car parked in the garage).
const SHOWN_FOR = 30 * 60_000;

const wantsSocket = (request: Request): boolean => (request.headers.get('Upgrade') || '').toLowerCase() === 'websocket';

// Forwards a WebSocket opening to the community's room, saying who connects. The 101 answer goes back as it is.
export async function openLive(request: Request, env: Env, communityId: string, who: Record<string, string>): Promise<Response> {
  if (request.method !== 'GET' || !wantsSocket(request)) fail(426, 'Connexion en direct attendue (WebSocket).');
  if (!env.LIVE) return fail(503, 'Le direct n’est pas encore configuré sur ce site.');
  const headers = new Headers({Upgrade: 'websocket'});
  for (const [name, value] of Object.entries(who)) headers.set(`X-Live-${name}`, encodeURIComponent(String(value ?? '')));
  // The relay also serves production. Enable new guards only in development rooms,
  // or through an explicit deployment setting after validation.
  const guarded = env.LIVE_GUARDS === 'on' || env.SITE_ENV === 'development' || String(communityId).startsWith('dev:');
  headers.set('X-Live-Guard', guarded ? '1' : '0');
  const room = env.LIVE.get(env.LIVE.idFromName(communityId));
  return room.fetch('https://live.invalid/socket', {headers});
}

// Who is driving right now, for the plugin's page « Mon équipe » (0.5.5): a plain request, no socket, so nobody's plugin
// is told to send more. The one asking is left out.
export async function drivingNow(env: Env, communityId: string, user: string): Promise<Response> {
  if (!env.LIVE) return fail(503, 'Le direct n’est pas encore configuré sur ce site.');
  const room = env.LIVE.get(env.LIVE.idFromName(communityId));
  return room.fetch('https://live.invalid/drivers', {headers: {'X-Live-User': encodeURIComponent(user)}});
}

export class LiveRoom {
  declare state: DurableObjectState;
  declare env: Pick<Env, 'LIVE_GUARDS' | 'SITE_ENV'>;
  declare feeds: Record<string, Feed> | null;
  declare paths: Record<string, Path> | null;
  declare stored: Set<string>;
  declare savedAt: number;
  declare dirty: Set<string>;
  declare sent: Map<string, PublicFeed>;
  declare trails: Map<string, Map<number, Trail> & {since?: number}>;
  declare bases: Map<string, Raw>;
  declare keys: Map<string, string>;
  declare budgets: WeakMap<WebSocket, Budget>;

  constructor(state: DurableObjectState, env: LiveRoom['env']) {
    this.state = state;
    this.env = env;
    this.feeds = null;
    // The field's path per track, kept from one session to the next (storage path:<track>).
    this.paths = null;
    this.stored = new Set();
    this.savedAt = Date.now();
    this.dirty = new Set();
    // Per feed, what the watching pages last got (their copy, which the next patch builds on), and each car's distance
    // trail for the gaps. Per plugin connection, the last snapshot its changes build on. Lost when the object sleeps:
    // the pages then get a complete feed, the plugin is asked for a complete snapshot.
    this.sent = new Map();
    this.trails = new Map();
    this.bases = new Map();
    // Per plugin connection, the feed its quick messages belong to (known from its first snapshot).
    this.keys = new Map();
    // In-memory only: a sleeping room has no message flood to carry over.
    this.budgets = new WeakMap();
  }

  async load(): Promise<Record<string, Feed>> {
    if (this.feeds) return this.feeds;
    const [stored, paths] = await Promise.all([
      this.state.storage.list<Feed>({prefix: 'feed:'}),
      this.state.storage.list<Path>({prefix: 'path:'})
    ]);
    this.feeds = {};
    for (const feed of stored.values()) if (feed?.key) this.feeds[feed.key] = feed;
    this.stored = new Set(Object.keys(this.feeds));
    this.paths = Object.fromEntries([...paths].map(([key, path]) => [key.slice(5), path]));
    return this.feeds;
  }

  async fetch(request: Request): Promise<Response> {
    const read = (name: string): string => decodeURIComponent(request.headers.get(`X-Live-${name}`) || '');
    if (new URL(request.url).pathname === '/drivers') return this.drivers(read('User'));
    if (!wantsSocket(request)) return new Response('WebSocket attendu.', {status: 426});
    const role: Role = read('Role') === 'driver' ? 'driver' : 'viewer';
    const user = read('User'),
      guarded = request.headers.get('X-Live-Guard') === '1';
    if (guarded && user) {
      const at = Date.now();
      const active = this.state.getWebSockets(role).filter(socket => {
        const info = infoOf(socket);
        return info.user === user && info.until >= at && (socket.readyState === undefined || socket.readyState === 1);
      });
      if (active.length >= LIVE_CONNECTION_LIMIT[role]) {
        return new Response('Trop de connexions simultanées.', {status: 429, headers: {'Retry-After': '10'}});
      }
    }
    const [client, server] = Object.values(new WebSocketPair());
    this.state.acceptWebSocket(server, [role]);
    server.serializeAttachment({
      role,
      user,
      guarded,
      name: read('Name'),
      color: read('Color') || null,
      until: Date.now() + RECHECK,
      conn: crypto.randomUUID(),
      ...(role === 'viewer' ? {watch: true, map: false} : {})
    });
    if (role === 'viewer') {
      await this.hello(server);
      await this.tellDrivers();
    }
    return new Response(null, {status: 101, webSocket: client} as ResponseInit);
  }

  // One line per car sending now: who drives, where, in what.
  async drivers(asking: string): Promise<Response> {
    const at = Date.now();
    const drivers = Object.values(await this.load())
      .filter((feed): feed is LiveFeed => Boolean(feed.snap) && at - feed.updated < LIVE_FOR)
      .filter(feed => feed.pilot?.id !== asking)
      .sort((a, b) => b.updated - a.updated)
      .map(feed => ({name: feed.pilot?.name || '', track: feed.snap.track, car: feed.snap.me.car || ''}))
      .filter(driver => driver.name);
    return Response.json({drivers}, {headers: {'Cache-Control': 'no-store'}});
  }

  // A page opening (or shown again): every car's complete feed, and where the cars are.
  async hello(socket: WebSocket): Promise<void> {
    const feeds = await this.load(),
      at = Date.now();
    const recent = Object.values(feeds).filter((feed): feed is LiveFeed => Boolean(feed.snap) && at - feed.updated < SHOWN_FOR);
    const out = recent.map(feed => {
      if (!this.sent.has(feed.key)) this.sent.set(feed.key, this.publish(feed));
      return this.sent.get(feed.key);
    });
    socket.send(
      JSON.stringify({
        type: 'hello',
        now: at,
        live: LIVE_FOR,
        feeds: out,
        pos: Object.fromEntries(recent.map(feed => [feed.key, positionsOf(feed)]))
      })
    );
  }

  // The feed as the pages get it, as JSON gives it back to them (so the next patch is worked out on the same copy).
  publish(feed: LiveFeed): PublicFeed {
    let trails = this.trails.get(feed.key);
    if (!trails || trails.since !== feed.since) this.trails.set(feed.key, (trails = Object.assign(new Map(), {since: feed.since})));
    return JSON.parse(JSON.stringify(publicFeed(feed, raceGaps(feed, trails))));
  }

  // Pages still allowed (the others are made to reconnect), and among them those shown on screen.
  viewers(at = Date.now(), leaving: WebSocket | null = null): {socket: WebSocket; info: Connection}[] {
    const list = [];
    for (const socket of this.state.getWebSockets('viewer')) {
      if (socket === leaving) continue;
      const info = infoOf(socket);
      if (at > info.until) {
        try {
          socket.close(4001, 'Reconnexion');
        } catch {}
        continue;
      }
      list.push({socket, info});
    }
    return list;
  }

  // Each plugin told whether a page is shown, and whether one shows the map (only when it changes).
  async tellDrivers(leaving: WebSocket | null = null): Promise<void> {
    const watching = this.viewers(Date.now(), leaving).filter(item => item.info.watch !== false);
    const mode = {type: 'mode', watch: watching.length > 0, map: watching.some(item => item.info.map)},
      text = JSON.stringify(mode);
    for (const socket of this.state.getWebSockets('driver')) {
      const info = infoOf(socket);
      if (!info.delta || info.mode === text) continue;
      try {
        socket.send(text);
        socket.serializeAttachment({...info, mode: text});
      } catch {}
    }
  }

  async webSocketMessage(socket: WebSocket, message: unknown): Promise<void> {
    const info = infoOf(socket);
    if (Date.now() > info.until) {
      socket.close(4001, 'Reconnexion');
      return;
    }
    if (info.guarded || this.env.LIVE_GUARDS === 'on' || this.env.SITE_ENV === 'development') {
      const previous = this.budgets.get(socket);
      if (previous?.blocked) return;
      const budget = liveBudget(previous, info.role, Date.now());
      this.budgets.set(socket, budget);
      if (budget.blocked) {
        try {
          socket.close(1013, 'Réessaie dans un instant');
        } catch {}
        return;
      }
    }
    if (typeof message !== 'string' || message.length > MESSAGE_LIMIT) return;
    if (info.role === 'viewer') return this.viewerMessage(socket, info, message);
    if (info.role !== 'driver') return;
    let input;
    try {
      input = JSON.parse(message);
    } catch {
      return;
    }
    // Plugin 2.4: a quick message between two snapshots (our car's last frames, the cars on the map), only passed on.
    if (input?.f === 1) return this.fast(info, input);
    // Plugin 2.0: the last second of our car, passed on as it is and never merged into the snapshot.
    const frames = cleanFrames(input?.tm);
    if (input && typeof input === 'object') delete input.tm;
    // Plugin 1.6: its changes onto the last snapshot of this connection; without it, a complete one is asked for.
    if (input?.v === DELTA_VERSION) {
      const merged = mergeSnapshot(this.bases.get(info.conn), input);
      if (!merged) {
        this.bases.delete(info.conn);
        try {
          socket.send(JSON.stringify({type: 'full'}));
        } catch {}
        return;
      }
      this.bases.set(info.conn, merged);
      input = {...merged};
      delete merged.map;
      if (!info.delta) {
        socket.serializeAttachment({...info, delta: true});
        await this.tellDrivers();
      }
    }
    let snap;
    try {
      snap = cleanSnapshot(input);
    } catch {
      return;
    }
    const feeds = await this.load(),
      at = Date.now();
    const feed = ingest(feeds, snap, at, {id: info.user, name: info.name, color: info.color}, this.paths);
    this.keys.set(info.conn, feed.key);
    this.dirty.add(feed.key);
    this.broadcast(feed, at, frames);
    if (at - this.savedAt > SAVE_EVERY) await this.save(at);
  }

  // To every page shown: what changed in this car's feed (all of it when the room has no copy), with the positions for
  // those showing the map, and the last second of our car (frames). Nobody watching: nothing, and the copy is dropped
  // (the next page gets it complete).
  broadcast(feed: LiveFeed, at: number, frames: Num[][] = []): void {
    const watching = this.viewers(at).filter(item => item.info.watch !== false);
    const before = this.sent.get(feed.key);
    if (!watching.length) {
      this.sent.delete(feed.key);
      return;
    }
    const after = this.publish(feed);
    this.sent.set(feed.key, after);
    const out: Raw = before
      ? {type: 'patch', now: at, key: feed.key, patch: diff(before, after) ?? {}}
      : {type: 'feed', now: at, feed: after};
    if (frames.length) out.tm = frames;
    const plain = JSON.stringify(out);
    let withMap = null;
    for (const {socket, info} of watching) {
      try {
        socket.send(info.map ? (withMap ??= JSON.stringify({...out, pos: positionsOf(feed)})) : plain);
      } catch {}
    }
  }

  // Plugin 2.4's quick message, nine times a second while a page watches: the frames go to every page shown, the
  // positions to those showing the map (and onto the car's last snapshot, for a page opening). Nothing is computed.
  fast(info: Connection, input: Raw): void {
    const feed = this.feeds?.[this.keys.get(info.conn) as string];
    if (!feed?.snap) return;
    const at = Date.now(),
      frames = cleanFrames(input.tm),
      pos = cleanPositions(input.pos),
      et = Number(input.et);
    if (pos) {
      const where = new Map(pos.map(([id, x, z]) => [id, [x, z]] as const));
      for (const car of feed.snap.field) if (where.has(car.id)) [car.x, car.z] = where.get(car.id)!;
    }
    if (!frames.length && !pos) return;
    const out: Raw = {type: 'fast', now: at, key: feed.key, ...(Number.isFinite(et) ? {et} : {})};
    if (frames.length) out.tm = frames;
    let plain = null,
      withMap = null;
    for (const {socket, info: page} of this.viewers(at)) {
      if (page.watch === false) continue;
      const text = page.map && pos ? (withMap ??= JSON.stringify({...out, pos})) : frames.length ? (plain ??= JSON.stringify(out)) : null;
      if (text)
        try {
          socket.send(text);
        } catch {}
    }
  }

  // A page says whether it is shown and on which tab: {type:'view', watch, map}; again: its copy was lost, all again.
  async viewerMessage(socket: WebSocket, info: Connection, message: string): Promise<void> {
    let input;
    try {
      input = JSON.parse(message);
    } catch {
      return;
    }
    if (input?.type !== 'view') return;
    const watch = input.watch !== false,
      map = Boolean(input.map) && watch;
    socket.serializeAttachment({...info, watch, map});
    if (watch && (info.watch === false || input.again)) await this.hello(socket);
    await this.tellDrivers();
  }

  async save(at = Date.now()): Promise<void> {
    this.savedAt = at;
    const feeds = await this.load();
    prune(feeds, at);
    // Gone: too old, or an earlier session of a car now in a new one.
    const gone = [...this.stored].filter(key => !feeds[key]).map(key => `feed:${key}`);
    const changed: Record<string, Feed | Path> = Object.fromEntries(
      [...this.dirty].filter(key => feeds[key]).map(key => [`feed:${key}`, feeds[key]])
    );
    for (const key of this.dirty) {
      const feed = feeds[key];
      if (feed?.path && this.paths![feed.track] === feed.path) changed[`path:${feed.track}`] = feed.path;
    }
    this.dirty.clear();
    this.stored = new Set(Object.keys(feeds));
    for (const key of [...this.sent.keys(), ...this.trails.keys()])
      if (!feeds[key]) {
        this.sent.delete(key);
        this.trails.delete(key);
      }
    if (gone.length) await this.state.storage.delete(gone);
    if (Object.keys(changed).length) await this.state.storage.put(changed);
  }

  async webSocketClose(socket: WebSocket, code: number): Promise<void> {
    try {
      socket.close(code === 1005 || code === 1006 ? 1000 : code, 'Fermé');
    } catch {}
    const info = infoOf(socket);
    if (info.role === 'viewer') {
      await this.tellDrivers(socket);
      return;
    }
    this.bases.delete(info.conn);
    this.keys.delete(info.conn);
    // The last pilot gone: his history is written now rather than lost if the room is put to sleep.
    if (this.dirty.size && !this.state.getWebSockets('driver').filter(item => item !== socket).length) await this.save();
  }

  async webSocketError(socket: WebSocket): Promise<void> {
    try {
      socket.close(1011, 'Erreur');
    } catch {}
  }
}
