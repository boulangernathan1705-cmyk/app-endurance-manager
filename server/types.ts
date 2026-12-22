// Ce que Cloudflare fournit au serveur, décrit une seule fois : réglages, base, fichiers, salon du direct.
// Fichier de description seulement : rien n'en reste dans le code publié.

// Une ligne de la base. Ses colonnes dépendent de la requête SQL, que TypeScript ne lit pas : elles restent libres.
export type Row = Record<string, any>;

export interface Statement {
  bind(...values: unknown[]): Statement;
  first(): Promise<Row | null>;
  first(column: string): Promise<any>;
  all(): Promise<StatementResult>;
  run(): Promise<StatementResult>;
}
export interface StatementResult {
  results: Row[];
  success: boolean;
  meta: {changes: number; last_row_id: number; duration?: number; rows_read?: number; rows_written?: number};
}
export interface Database {
  prepare(sql: string): Statement;
  batch(statements: Statement[]): Promise<StatementResult[]>;
}

// Le salon d'une communauté (server/live.ts) vu du dehors, puis ce qu'il reçoit pour lui-même.
export interface RoomNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): {fetch(url: string, init?: RequestInit): Promise<Response>};
}
export interface RoomSocket {
  readyState?: number;
  send(message: string): void;
  close(code?: number, reason?: string): void;
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): any;
}
export interface RoomState {
  storage: {
    list<Value>(options: {prefix: string}): Promise<Map<string, Value>>;
    put(entries: Record<string, unknown>): Promise<void>;
    delete(keys: string[]): Promise<number>;
  };
  acceptWebSocket(socket: RoomSocket, tags: string[]): void;
  getWebSockets(tag?: string): RoomSocket[];
}

// Réglages du Worker (wrangler.*.jsonc et secrets Cloudflare, voir DEPLOYMENT.md).
export interface Env {
  DB: Database;
  ASSETS: {fetch(request: Request | URL | string): Promise<Response>};
  LIVE?: RoomNamespace;
  ABUSE_PREFILTER?: {limit(options: {key: string}): Promise<{success: boolean}>};
  // Communauté de l'adresse demandée, ajoutée par le serveur à chaque demande.
  COMMUNITY?: Row | null;
  APP_ORIGIN: string;
  BASE_DOMAIN?: string;
  SITE_ENV?: string;
  ADMIN_DISCORD_IDS?: string;
  DEV_PRIVATE?: string;
  DEV_ALLOWED_DISCORD_IDS?: string;
  DEV_TESTER_DISCORD_IDS?: string;
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
  DISCORD_BOT_TOKEN?: string;
  DISCORD_PUBLIC_KEY?: string;
  DISCORD_TEST_WEBHOOK?: string;
  PLATFORM_DISCORD_URL?: string;
  COMMUNITY_REQUESTS_WEBHOOK_URL?: string;
  CF_ACCOUNT_ID?: string;
  BROWSER_RENDERING_TOKEN?: string;
  IRACING_IMPORT?: string;
  IRACING_SECONDARY_SOURCES?: string;
  LMU_SYNC?: string;
  LIVE_GUARDS?: string;
  RELAY_SECRET?: string;
  RELAY_URL?: string;
  REQUEST_METRICS?: string;
  TEST_BANNER?: string;
}

// Ce que Cloudflare donne en plus de la demande : un travail à finir après la réponse.
export interface Waiter {
  waitUntil(work: Promise<unknown> | null | undefined): void;
}

// Une communauté, lue en base (server/community.ts).
export interface Community {
  id: string;
  slug: string;
  name: string;
  shortName: string;
  discordGuildId: string | null;
  appearance: Record<string, any>;
  modules: Record<string, any>;
  discordInviteUrl: string | null;
  eventTdz: boolean;
}

// Le joueur qui fait la demande, avec ses droits dans la communauté (server/access.ts).
export interface Actor {
  user: {id: string; name: string; role?: string; communityIntroSeen?: boolean; homeCommunityId?: string} | null;
  permissions?: Set<string>;
  manager?: boolean;
}

// Une demande à l'API, telle que server/worker.ts la confie à chaque module.
export interface ApiCall {
  path: string;
  method: string;
  request: Request;
  env: Env;
  actor: Actor;
  community: Community;
  // Adresse principale du site, et vitrine ouverte à tous.
  mainAddress?: boolean;
  openSite?: boolean;
}

// Un formulaire reçu : chaque champ est vérifié par le serveur avant d'être utilisé.
export type Form = Record<string, any>;

// Ce que les modules Discord se passent entre eux.
// Emojis de l'application, par nom (« em_… » : identifiant Discord). null : pas encore lus.
export type Emojis = Record<string, string> | null;
// Demandes à Discord encore permises pendant ce passage.
export interface Budget {left: number; [key: string]: any}
// Une demande à Discord, déjà liée au bot.
export type AskDiscord = (method: string, path: string, body?: object | null) => Promise<any>;
// Réponses des administrateurs au réglage « Discord » (server/discord-layout.ts explique chaque champ).
export interface Layout {
  v: number;
  mode: 'events' | 'general';
  sims: 'all' | 'lmu' | 'iracing';
  split: boolean;
  voices: boolean;
  reminders: boolean;
  showWeek?: boolean;
  showEvents?: boolean;
  week?: Record<string, string>;
  events?: string;
  pit?: 'bot' | 'existing';
  pitAt?: string;
  pitCopy?: boolean;
  under?: string;
  copy?: boolean;
  announce?: string;
  announceAt?: number;
  stream?: string;
  streamName?: string;
  requests?: string;
  calendarPing?: {day: number; time: string; from?: number};
}
// Un message Discord. Les cartes et boutons gardent la forme demandée par Discord.
export interface Message {
  content?: string;
  embeds?: Row[];
  components?: Row[];
  allowed_mentions?: {parse: string[]};
  [key: string]: any;
}
// L'adresse et l'image d'une communauté, telles que les messages les montrent.
export interface Site {
  url?: string;
  name?: string;
  logoUrl?: string;
  bannerUrl?: string;
  streamUrl?: string;
  streamName?: string;
  streams?: {item: string; time: string}[];
}
