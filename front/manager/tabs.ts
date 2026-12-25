// The tabs of the manager's space: its own pages, then a tab per community, which opens its administration as its
// administrators see it (gestionnaire.html?commu=tdz). Each community is a page of its own: nothing of one is left in another.
import {managedSite} from '../app-site.ts';
import type {Row} from '../types.ts';
import {esc} from '../space-ui.ts';
import {state} from './state.ts';

export const PAGES: [string, string][] = [
  ['verifier', 'À vérifier'],
  ['communautes', 'Communautés'],
  ['calendriers', 'Calendriers'],
  ['modules', 'Modules']
];
interface Tabs {
  waiting: Record<string, number>;
  communities: {slug: string; name: string; shortName: string; accent: string; warn: boolean}[];
}
// By name; the community of the main address (its url has no name of its own) last.
export const ordered = (list: Row[]): Row[] =>
  [...list].sort((a, b) => Number(a.main === true) - Number(b.main === true) || String(a.shortName).localeCompare(String(b.shortName)));

// Kept while the browser tab is open: from one community to the next, the row is there at once.
const KEPT = 'em-manager-tabs';
export function keepTabs() {
  const of = (type: string) => state.todo.filter(item => item.type === type);
  const tabs: Tabs = {
    waiting: {verifier: state.todo.length, communautes: of('request').length, calendriers: of('conflict').length},
    communities: ordered(state.platform.communities).map(({slug, name, shortName, accent}) => ({
      slug,
      name,
      shortName,
      accent: accent || '',
      warn: of('bot').some(item => item.slug === slug)
    }))
  };
  try {
    sessionStorage.setItem(KEPT, JSON.stringify(tabs));
  } catch {}
  return tabs;
}
export function keptTabs(): Tabs | null {
  try {
    return JSON.parse(sessionStorage.getItem(KEPT) || 'null');
  } catch {
    return null;
  }
}

export function drawTabs(place: HTMLElement, tabs: Tabs, page: string) {
  const slug = managedSite(),
    here = (on: boolean) => (on ? ' aria-current="page"' : '');
  // The same page of the next community (its modules after these modules).
  const inside = slug ? location.hash : '';
  const label = (item: Tabs['communities'][number]) =>
    `<i aria-hidden="true"></i><span translate="no">${esc(item.shortName)}</span>${item.warn ? '<b class="sp-warn" title="Le bot a un problème">!</b>' : ''}`;
  place.innerHTML = `<div>${PAGES.map(
    ([key, title]) =>
      `<a href="${location.pathname}#${key}"${here(!slug && key === page)}>${title}${tabs.waiting[key] ? `<b class="sp-warn">${tabs.waiting[key]}</b>` : ''}</a>`
  ).join('')}</div><div>${tabs.communities
    .map(
      item =>
        `<a href="${location.pathname}?commu=${esc(item.slug)}${esc(inside)}" title="${esc(item.name)}"${here(item.slug === slug)}${item.accent ? ` style="--sp-color:${esc(item.accent)}"` : ''}>${label(item)}</a>`
    )
    .join('')}</div>`;
  for (const row of place.children as Iterable<HTMLElement>) {
    const current = row.querySelector('[aria-current]') as HTMLElement | null;
    if (current) row.scrollLeft = current.offsetLeft - (row.clientWidth - current.offsetWidth) / 2;
  }
}
