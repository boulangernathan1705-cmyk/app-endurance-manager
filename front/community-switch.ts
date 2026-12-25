// « FMT · TDZ »: which community a page of organisers is about, for those who have it in several communities.
import type {Community, Row} from './types.ts';
const esc = (value: unknown) =>
  String(value ?? '').replace(/[&<>"']/g, char => (({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}) as Row)[char]);

export type CommunityPage = 'createRaces' | 'manageCrews' | 'administer' | 'combos' | 'timeAttack';
const address = (item: Community) => (/^https?:\/\//.test(item.url || '') ? item.url!.replace(/\/$/, '') : '');

// Where this page is, for a pilot who does not have it in the community shown.
export const elsewhere = (communities: Community[] | undefined, page: CommunityPage) =>
  address((communities || []).find(item => item[page] === true && !item.current && address(item)) || ({} as Community));

export function communitySwitch(communities: Community[] | undefined, page: CommunityPage, path: string) {
  const list = (communities || []).filter(item => item[page] === true && (item.current || address(item)));
  if (list.length < 2) return '';
  return `<nav class="race-filter-chips community-switch" aria-label="Communauté">${list
    .map(item => {
      const content = `${item.logoUrl ? `<img src="${esc(item.logoUrl)}" alt="">` : ''}<span translate="no">${esc(item.shortName || item.name)}</span>`;
      return item.current
        ? `<span class="race-filter-chip active" aria-current="true">${content}</span>`
        : `<a class="race-filter-chip" href="${esc(address(item) + path)}">${content}</a>`;
    })
    .join('')}</nav>`;
}
