// What a community says of itself (Administration → Apparence): a sentence for its visitors and three links at most.
export const TAGLINE_MAX = 100;
export const LINKS_MAX = 3;
export const LINK_LABEL_MAX = 24;
export interface CommunityLink {
  label: string;
  url: string;
}
export function isLinkUrl(value: unknown): value is string {
  const url = String(value ?? '');
  return url.length <= 300 && URL.canParse(url) && new URL(url).protocol === 'https:' && !new URL(url).username;
}
// Read back from the database or from a draft: anything else than a whole https link is left out.
export const readLinks = (value: unknown): CommunityLink[] =>
  (Array.isArray(value) ? value : [])
    .filter(link => link && typeof link.label === 'string' && link.label.trim() && isLinkUrl(link.url))
    .slice(0, LINKS_MAX)
    .map(({label, url}) => ({label: label.trim().slice(0, LINK_LABEL_MAX), url}));
