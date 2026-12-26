// The installed app holds one address: the phone opens any other one in a small browser over it. There, the page of
// another of his communities therefore stays on the app's address and every request names the community instead
// (X-EM-Community, server/community.ts): only the reader's own rights in it count. In a browser, each community keeps
// its address and nothing here changes anything.
// The manager's space too shows the administration of any community at one address: gestionnaire.html?commu=tdz. The
// community stays the same as long as the page is open, so a setting can never reach another one.
// « Voir comme » (front/view-as.ts) works the same way in every browser, for the time the manager looks at a community.
import type {Community} from './types.ts';
import {viewed, viewHeaders} from './view-as.ts';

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

const named = () => /[?&]commu=([a-z0-9-]{1,40})(?:&|$)/.exec(typeof location === 'undefined' ? '' : location.search || '')?.[1] || '';
export const managedSite = () => (named() && /^\/gestionnaire(?:\.html)?$/.test(location.pathname) ? named() : '');
// The real calendar in the frame of « Apparence » (front/look-preview.ts): the same community as the page around it.
const framedSite = () => (named() && window.parent !== window && /[?&]apercu=/.test(location.search) ? named() : '');

// A notification opens its page at this address, named with its community (sw.ts): the installed app shows it in place,
// a browser goes to its address as soon as the session gives it. front/game-context.ts does the first one earlier.
const ARRIVAL = /[?&]dans=([a-z0-9-]{1,40})(?=&|$)/;
const withoutArrival = () => location.pathname + location.search.replace(ARRIVAL, '').replace(/^&/, '?') + location.hash;
const arrival = () => ARRIVAL.exec(typeof location === 'undefined' ? '' : location.search || '')?.[1] || '';
if (arrival() && installedApp()) {
  sessionStorage.setItem(CHOSEN, arrival());
  history.replaceState(null, '', withoutArrival());
}
function followArrival(communities: Partial<Community>[]) {
  const item = arrival() ? communities.find(({slug}) => slug === arrival()) : undefined;
  if (!item) return;
  if (item.current || !/^https?:\/\//.test(item.url || '')) history.replaceState(null, '', withoutArrival());
  else location.replace(new URL(withoutArrival(), item.url).href);
}

// Another community stays on this address instead of opening its own.
const inPlace = () => installedApp() || Boolean(viewed());
export const chosenSite = () => framedSite() || viewed()?.slug || (installedApp() ? stored(CHOSEN) : '');
export const siteHeaders = (): Record<string, string> => {
  const slug = managedSite() || chosenSite();
  return slug ? {'X-EM-Community': slug, ...viewHeaders()} : {};
};

// The addresses of his communities: {origin: slug}.
function sites(): Record<string, string> {
  const view = viewed();
  if (view) return /^https?:\/\//.test(view.url) ? {[new URL(view.url).origin]: view.slug} : {};
  try {
    return JSON.parse(stored(SITES) || '{}');
  } catch {
    return {};
  }
}
export function rememberSites(communities: Partial<Community>[]) {
  if (viewed()) return;
  if (!installedApp()) return followArrival(communities);
  const known = sites();
  for (const {url, slug} of communities) if (slug && /^https?:\/\//.test(url || '')) known[new URL(url!).origin] = slug;
  try {
    sessionStorage.setItem(SITES, JSON.stringify(known));
  } catch {}
}

// A picture cannot send the header: its address names the community.
export function sitePicture(url: string) {
  const slug = managedSite() || chosenSite();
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
    slug = inPlace() ? sites()[url.origin] : '';
  if (!slug) {
    if (replace) location.replace(href);
    else location.assign(href);
    return;
  }
  if (!viewed()) sessionStorage.setItem(CHOSEN, slug);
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

if (inPlace()) document.addEventListener('click', followSite, true);
if (inPlace() || framedSite()) {
  // Every page reads the API with its own fetch: the community is named once, here.
  const send = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init: RequestInit = {}) => {
    if (typeof input !== 'string' || !input.startsWith('/api/') || !chosenSite()) return send(input, init);
    const headers = new Headers(init.headers);
    // The administration of a community, in the manager's space, already names its own.
    if (!headers.has('X-EM-Community')) headers.set('X-EM-Community', chosenSite());
    for (const [name, value] of Object.entries(viewHeaders())) headers.set(name, value);
    return send(input, {...init, headers});
  };
}

export function clearAppSite() {
  try {
    sessionStorage.removeItem(CHOSEN);
    sessionStorage.removeItem(SITES);
  } catch {}
}
