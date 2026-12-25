// The installed app holds one address: the phone opens any other one in a small browser over it. There, the page of
// another of his communities therefore stays on the app's address and every request names the community instead
// (X-EM-Community, server/community.ts): only the reader's own rights in it count. In a browser, each community keeps
// its address and nothing here changes anything.
import type {Community} from './types.ts';

// Also read by front/game-context.ts, before the modules. Lasts as long as the app stays open.
const CHOSEN = 'em_site',
  SITES = 'em_sites';

function stored(key: string) {
  try {
    return sessionStorage.getItem(key) || '';
  } catch {
    return '';
  }
}
const installedApp = () =>
  typeof window !== 'undefined' &&
  ((navigator as Navigator & {standalone?: boolean}).standalone === true ||
    window.matchMedia?.('(display-mode: standalone)').matches === true);

export const chosenSite = () => (installedApp() ? stored(CHOSEN) : '');
export const siteHeaders = (): Record<string, string> => {
  const slug = chosenSite();
  return slug ? {'X-EM-Community': slug} : {};
};

// The addresses of his communities: {origin: slug}.
function sites(): Record<string, string> {
  try {
    return JSON.parse(stored(SITES) || '{}');
  } catch {
    return {};
  }
}
export function rememberSites(communities: Partial<Community>[]) {
  if (!installedApp()) return;
  const known = sites();
  for (const {url, slug} of communities) if (slug && /^https?:\/\//.test(url || '')) known[new URL(url!).origin] = slug;
  try {
    sessionStorage.setItem(SITES, JSON.stringify(known));
  } catch {}
}

// A picture cannot send the header: its address names the community.
export function sitePicture(url: string) {
  const slug = chosenSite();
  if (!slug || !url.startsWith('/api/') || /[?&]community=/.test(url)) return url;
  return `${url}${url.includes('?') ? '&' : '?'}community=${slug}`;
}

// The address to share: the community's own, whatever the app's.
export function siteAddress() {
  const slug = chosenSite();
  return (slug && Object.entries(sites()).find(([, item]) => item === slug)?.[0]) || location.origin;
}

// Opens an address of the site; in the installed app, another community's opens in place.
export function openSite(href: string, {replace = false} = {}) {
  const url = new URL(href, location.href),
    slug = installedApp() ? sites()[url.origin] : '';
  if (!slug) {
    if (replace) location.replace(href);
    else location.assign(href);
    return;
  }
  sessionStorage.setItem(CHOSEN, slug);
  const path = url.pathname + url.search + url.hash,
    samePage = url.pathname + url.search === location.pathname + location.search;
  if (replace || samePage) location.replace(path);
  else location.assign(path);
  // The same page with another « # » would not load again: its community has changed.
  if (samePage) location.reload();
}

function followSite(event: MouseEvent) {
  const link = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
  if (!link || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || link.hasAttribute('download')) return;
  // A relative link stays in the community shown.
  if (!/^https?:\/\//.test(link.getAttribute('href') || '') || !sites()[new URL(link.href).origin]) return;
  event.preventDefault();
  event.stopPropagation();
  openSite(link.href);
}

if (installedApp()) {
  document.addEventListener('click', followSite, true);
  // Every page reads the API with its own fetch: the community is named once, here.
  const send = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init: RequestInit = {}) => {
    if (typeof input !== 'string' || !input.startsWith('/api/') || !chosenSite()) return send(input, init);
    const headers = new Headers(init.headers);
    headers.set('X-EM-Community', chosenSite());
    return send(input, {...init, headers});
  };
}
