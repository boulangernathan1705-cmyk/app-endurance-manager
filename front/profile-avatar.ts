// Resolve existing profile/session data only; never fetch Discord profiles.
import type {Row} from './types.ts';
function sessionAvatar(user: Row | null | undefined) {
  const raw = document.cookie
    .split(';')
    .map(item => item.trim())
    .find(item => item.startsWith('em_discord_avatar='));
  if (!raw) return '';
  try {
    const value = decodeURIComponent(raw.slice('em_discord_avatar='.length));
    const separator = value.indexOf(':');
    if (separator < 0) return '';
    const id = value.slice(0, separator);
    const hash = value.slice(separator + 1);
    if (String(user?.id || '') !== id || !/^\d{15,22}$/.test(id) || !/^[A-Za-z0-9_]{1,128}$/.test(hash)) return '';
    return `https://cdn.discordapp.com/avatars/${encodeURIComponent(id)}/${encodeURIComponent(hash)}.png?size=128`;
  } catch {
    return '';
  }
}

export function avatarUrl(user: Row | null | undefined, fallback = true) {
  const direct = user?.avatarUrl || user?.avatar_url;
  if (typeof direct === 'string' && /^https?:\/\//.test(direct)) return direct;
  if (typeof user?.avatar === 'string' && /^https?:\/\//.test(user.avatar)) return user.avatar;
  const id = user?.discordId || user?.discord_id || user?.id;
  const hash =
    user?.discordAvatar || user?.discord_avatar || (typeof user?.avatar === 'string' && !user.avatar.includes('/') ? user.avatar : '');
  if (id && hash) return `https://cdn.discordapp.com/avatars/${encodeURIComponent(id)}/${encodeURIComponent(hash)}.png?size=128`;
  const stored = sessionAvatar(user);
  if (stored) return stored;
  if (fallback && id && /^\d{15,22}$/.test(String(id))) {
    try {
      const index = Number((BigInt(id) >> 22n) % 6n);
      return `https://cdn.discordapp.com/embed/avatars/${index}.png`;
    } catch {}
  }
  return '';
}
