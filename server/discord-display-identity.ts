// Presentation only; never used for authorization.
import type {Row} from './types.ts';
export function discordRoleColor(roles: Row[] | null | undefined, memberRoles: string[] | null | undefined): string {
  const ids = new Set(memberRoles || []);
  const colored = (roles || []).filter(
    (r: Row) => ids.has(r.id) && /^\d+$/.test(r.id) && Number.isInteger(r.color) && r.color > 0 && r.color <= 0xffffff
  );
  colored.sort((a, b) => b.position - a.position || (BigInt(a.id) < BigInt(b.id) ? -1 : BigInt(a.id) > BigInt(b.id) ? 1 : 0));
  return colored.length ? '#' + colored[0].color.toString(16).padStart(6, '0') : '';
}
export const discordAvatarHash = (value: unknown) => (typeof value === 'string' && /^(?:a_)?[a-f0-9]{32}$/i.test(value) ? value : '');
export function publicIdentity(row: Row) {
  const hash = discordAvatarHash(row.discord_avatar),
    id = String(row.user_id || '');
  const roleColor = /^#[0-9a-f]{6}$/i.test(row.discord_role_color || '') ? row.discord_role_color : '';
  return {
    ...(hash && /^\d{15,22}$/.test(id) ? {avatarUrl: 'https://cdn.discordapp.com/avatars/' + id + '/' + hash + '.png?size=128'} : {}),
    ...(roleColor ? {roleColor} : {})
  };
}
