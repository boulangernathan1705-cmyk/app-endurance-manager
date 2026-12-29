// The community of a request: every piece of data belongs to exactly one community, and every query is
// scoped to the community resolved here (the single entry point of the separation).
//
// On the platform (BASE_DOMAIN), the address says it: <slug>.endurance-manager.app. Elsewhere (main
// address, local preview, tests): the COMMUNITY variable (slug, "commu-dev" by default).
import type {Community, Env, Row} from './types.ts';
import {fail, communityLabel, baseDomain, origin} from './core.ts';
import {isDevelopment} from './dev-environment.ts';
import {readLinks, TAGLINE_MAX} from '../shared/community-links.ts';
import {weekStyle} from '../shared/week-style.ts';

export const DEFAULT_COMMUNITY_SLUG = 'commu-dev';

function parseJson(value: string | null) {
  try {
    const parsed = JSON.parse(value || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}
function toCommunity(row: Row): Community {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    shortName: row.short_name,
    discordGuildId: row.discord_guild_id || null,
    appearance: parseJson(row.appearance),
    modules: parseJson(row.modules),
    discordInviteUrl: row.discord_invite_url || null,
    eventTdz: Number(row.event_tdz) === 1
  };
}

// The installed app shows any community of the pilot at its one address (front/app-site.ts): the request names it. Only
// the community changes: the rights are the reader's own in it, like at its address. A picture cannot send a header.
export function namedCommunity(env: Env, request: Request) {
  const url = new URL(request.url);
  if (!baseDomain(env) || !url.pathname.startsWith('/api/')) return '';
  const slug =
    request.headers.get('X-EM-Community') || (url.pathname === '/api/time-attack/photo' && url.searchParams.get('community')) || '';
  return /^[a-z0-9-]{1,40}$/.test(slug) ? slug : '';
}
export function communitySlug(env: Env, request: Request | null) {
  const named = request && namedCommunity(env, request);
  if (named) return named;
  const label = request ? communityLabel(new URL(request.url), env) : '';
  return label || String(env?.COMMUNITY || DEFAULT_COMMUNITY_SLUG).toLowerCase();
}
export async function currentCommunity(env: Env, request: Request | null) {
  const slug = communitySlug(env, request);
  const row = await env.DB.prepare('SELECT * FROM communities WHERE slug=?').bind(slug).first();
  if (!row) fail(404, 'Communauté introuvable.');
  return toCommunity(row);
}

export async function communityById(env: Env, id: string) {
  const row = await env.DB.prepare('SELECT * FROM communities WHERE id=?')
    .bind(String(id || ''))
    .first();
  return row ? toCommunity(row) : null;
}
export const communityFromRow = toCommunity;

export async function allCommunities(env: Env) {
  return ((await env.DB.prepare('SELECT * FROM communities ORDER BY created_at, id').all()).results || []).map(toCommunity);
}

// Address of the site of a community: <slug>.BASE_DOMAIN, or the main address for the community of the main
// address (COMMUNITY) and when there is a single site.
export function communityUrl(env: Env, community: Pick<Community, 'slug'>): string {
  const domain = baseDomain(env);
  if (!domain || community.slug === communitySlug(env, null)) return origin(env);
  return `https://${community.slug}.${domain}`;
}

// Look of a community: its accent color and banner (set by its admins) and the icon of its Discord server
// (kept by the settings page) on Discord's CDN (allowed by the site's CSP).
export function appearanceOf(community: Community) {
  const appearance = community.appearance || {},
    guild = community.discordGuildId;
  // Colours saved by the discarded theme experiment must not change the original site look.
  const accent = !appearance.palette && /^#[0-9a-f]{6}$/i.test(appearance.accent || '') ? appearance.accent : null;
  const logoUrl =
    guild && appearance.discordIcon ? `https://cdn.discordapp.com/icons/${guild}/${appearance.discordIcon}.png?size=256` : null;
  // The banner sent by the admins (Réglages → Apparence); without one, the site's banner.
  const bannerUrl = Number.isInteger(appearance.bannerVersion) ? `/api/community/banner?v=${appearance.bannerVersion}` : null;
  // The part of the banner shown in the site's thin band, from the top (0) to the bottom (100).
  const bannerFocus = Number.isInteger(appearance.bannerFocus) ? Math.min(100, Math.max(0, appearance.bannerFocus)) : 31;
  // The logo of its solo events, public like the banner.
  const eventLogoUrl = Number.isInteger(appearance.eventLogoVersion)
    ? `/api/community/event-logo?community=${community.slug}&v=${appearance.eventLogoVersion}`
    : null;
  const tagline = typeof appearance.tagline === 'string' ? appearance.tagline.slice(0, TAGLINE_MAX) : '';
  return {
    accent,
    logoUrl,
    bannerUrl,
    bannerFocus,
    eventLogoUrl,
    tagline,
    links: readLinks(appearance.links),
    weekStyle: weekStyle(appearance.weekStyle)
  };
}
// The main address keeps the site's own banner; a community elsewhere without a banner gets its band (shared/community-band.ts).
export const hasOwnBand = (env: Env, community: Community) =>
  isDevelopment(env) || (Boolean(baseDomain(env)) && community.slug !== communitySlug(env, null));

// Solo races: a module each community turns on or off (settings of the members page).
export const soloRacesEnabled = (env: Env, community: Community) => community?.modules?.soloRaces === true;
