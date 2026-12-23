// Shared Discord permission calculation and explicit channel access policies.
import type {Row} from './types.ts';
export const VIEW = 1n << 10n,
  MANAGE = 1n << 4n,
  SEND = 1n << 11n;
export const HISTORY = 1n << 16n,
  CONNECT = 1n << 20n,
  EMBED = 1n << 14n,
  ADMIN = 1n << 3n;
export const VOICE_ACCESS = VIEW | MANAGE | SEND | HISTORY | CONNECT;
export function guildPermissions(roles: Row[], member: Row, guildId: string): bigint {
  const ids = new Set([String(guildId), ...(member.roles || []).map(String)]);
  return roles
    .filter((role: Row) => ids.has(String(role.id)))
    .reduce((rights: bigint, role: Row) => rights | BigInt(role.permissions || 0), 0n);
}
export function effectivePermissions(roles: Row[], member: Row, guildId: string, channel: Row, clientId: string | undefined): bigint {
  let rights: bigint = guildPermissions(roles, member, guildId);
  if (rights & ADMIN) return ~0n;
  const ids = new Set([String(guildId), ...(member.roles || []).map(String)]);
  const overwrites: Row[] = channel.permission_overwrites || [];
  const apply = (item?: Row): void => {
    if (item) rights = (rights & ~BigInt(item.deny || 0)) | BigInt(item.allow || 0);
  };
  apply(overwrites.find((item: Row) => String(item.id) === String(guildId) && Number(item.type) === 0));
  const rolesHere = overwrites.filter(
    (item: Row) => Number(item.type) === 0 && String(item.id) !== String(guildId) && ids.has(String(item.id))
  );
  rights =
    (rights & ~rolesHere.reduce((bits: bigint, item: Row) => bits | BigInt(item.deny || 0), 0n)) |
    rolesHere.reduce((bits: bigint, item: Row) => bits | BigInt(item.allow || 0), 0n);
  apply(overwrites.find((item: Row) => Number(item.type) === 1 && String(item.id) === String(clientId)));
  return rights;
}
export function missingVoicePermissions(rights: bigint): string[] {
  const needed: [string, bigint][] = [
    ['Voir le salon', VIEW],
    ['Gérer les salons', MANAGE],
    ['Envoyer des messages', SEND],
    ['Voir les anciens messages', HISTORY],
    ['Se connecter', CONNECT]
  ];
  return needed.filter(([, bit]) => !(rights & bit)).map(([label]) => label);
}
// POST Create Guild Channel may only allow permissions already held by the bot in the guild.
// Callers validate the destination first. Existing member restrictions remain byte-for-byte equivalent.
// « Gérer les permissions » (Manage Roles) on a channel may only be set by an administrator: left out of the copy, or
// Discord refuses the whole channel.
const MANAGE_ROLES = 1n << 28n;
export function withBotAccess(overwrites: Row[] | null | undefined, clientId: string | undefined, required: bigint): Row[] {
  const copy: Row[] = (overwrites || []).map((item: Row) => ({
    ...item,
    allow: String(BigInt(item.allow || 0) & ~MANAGE_ROLES),
    deny: String(BigInt(item.deny || 0) & ~MANAGE_ROLES)
  }));
  if (!clientId) throw new Error('Le bot du site n’est pas configuré.');
  let mine = copy.find((item: Row) => String(item.id) === String(clientId) && Number(item.type) === 1);
  if (!mine) {
    mine = {id: String(clientId), type: 1, allow: '0', deny: '0'};
    copy.push(mine);
  }
  mine.allow = String(BigInt(mine.allow || 0) | required);
  mine.deny = String(BigInt(mine.deny || 0) & ~required);
  return copy;
}

// Ordinary member features of a voice channel and its chat. Moderation, mass mentions,
// role/channel management and priority speaker remain governed by the server's roles.
export const SPEAK = 1n << 21n,
  USE_VAD = 1n << 25n;
export const STREAM = 1n << 9n;
const VOICE_FEATURES = STREAM | (1n << 39n) | (1n << 42n) | (1n << 45n) | (1n << 48n);
const VOICE_CHAT =
  SEND |
  HISTORY |
  EMBED |
  (1n << 6n) |
  (1n << 12n) |
  (1n << 15n) |
  (1n << 18n) |
  (1n << 31n) |
  (1n << 37n) |
  (1n << 46n) |
  (1n << 49n) |
  (1n << 50n);
export const PUBLIC_VOICE_ACCESS = VIEW | CONNECT | SPEAK | USE_VAD | VOICE_FEATURES | VOICE_CHAT | (1n << 0n);
// held: what the bot holds where the rules are written (in the category for a channel inside it). Discord refuses the whole
// channel if a rule sets, or removes, a right the bot lacks there (SPM, 2026-11-14: no voice made). before: the channel's
// rules now (none for a new channel): every bit the bot does not hold stays as it is.
export function withPublicVoiceAccess(
  overwrites: Row[] | null | undefined,
  guildId: string,
  clientId: string | undefined,
  held = ~0n,
  before: Row[] | null = []
) {
  const copy = withBotAccess(overwrites, clientId, VOICE_ACCESS);
  for (const rule of copy) rule.deny = String(BigInt(rule.deny || 0) & ~PUBLIC_VOICE_ACCESS);
  let everyone = copy.find(rule => String(rule.id) === String(guildId) && Number(rule.type) === 0);
  if (!everyone) {
    everyone = {id: String(guildId), type: 0, allow: '0', deny: '0'};
    copy.push(everyone);
  }
  everyone.allow = String(BigInt(everyone.allow || 0) | PUBLIC_VOICE_ACCESS);
  return keepUnheld(copy, before, clientId, held);
}
// « Gérer les permissions » on a channel needs an administrator: never counted as held otherwise.
function keepUnheld(wanted: Row[], before: Row[] | null, clientId: string | undefined, held: bigint): Row[] {
  const can = held === ~0n ? held : held & ~MANAGE_ROLES;
  if (can === ~0n) return wanted;
  const key = (rule: Row) => `${Number(rule.type)}:${rule.id}`,
    bot = key({type: 1, id: clientId});
  const old = new Map((before || []).map((rule): [string, Row] => [key(rule), rule]));
  const merge = (now: string, was?: string) => (BigInt(was || 0) & ~can) | (BigInt(now || 0) & can);
  const rules: Row[] = wanted.map(rule => ({
    ...rule,
    emptied: BigInt(rule.allow || 0) || BigInt(rule.deny || 0),
    allow: merge(rule.allow, old.get(key(rule))?.allow),
    deny: merge(rule.deny, old.get(key(rule))?.deny)
  }));
  for (const [id, rule] of old)
    if (!rules.some((item: Row) => key(item) === id))
      rules.push({...rule, emptied: true, allow: BigInt(rule.allow || 0) & ~can, deny: BigInt(rule.deny || 0) & ~can});
  // A rule left empty only by the mask goes (as Discord would keep nothing of it); the others stay as they were asked.
  return rules
    .filter(rule => rule.allow || rule.deny || !rule.emptied || key(rule) === bot)
    .map(({emptied, ...rule}) => ({...rule, allow: String(rule.allow), deny: String(rule.deny)}));
}
