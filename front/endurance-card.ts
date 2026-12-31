import type {RaceEvent, Row} from './types.ts';
import {durationLabel} from '../shared/duration.ts';
import {gameForEvent, catalogForGame, simForEvent} from '../shared/catalog.ts';

const storedDuration = (event: RaceEvent) => Number(event?.durationMinutes) || Number(event?.durationHours) * 60;

// Use the stored race duration, not the schedule (which includes practice/qualifying).
// Hide it only when the title actually contains the same duration.
export function enduranceDuration(event: RaceEvent, always = false) {
  const minutes = storedDuration(event);
  if (!Number.isFinite(minutes) || minutes <= 0) return '';
  const title = String(event?.name || '')
    .normalize('NFKC')
    .toLowerCase();
  const hours = /(?:^|[^\p{L}\p{N}])(\d{1,3})\s*(?:heures?|hours?|hrs?|h)(?:\s*(\d{1,2})(?:\s*(?:minutes?|mins?|m))?)?(?![\p{L}\p{N}])/gu;
  const mins = /(?:^|[^\p{L}\p{N}])(\d{1,4})\s*(?:minutes?|mins?|m)(?![\p{L}\p{N}])/gu;
  const shown =
    [...title.matchAll(hours)].some(m => Number(m[1]) * 60 + Number(m[2] || 0) === minutes) ||
    (minutes < 60 && [...title.matchAll(mins)].some(m => Number(m[1]) === minutes));
  return shown && !always ? '' : durationLabel(minutes).toUpperCase().replace(/\s+/g, '');
}

export const enduranceSim = (event: RaceEvent, game = event?.otherGame || gameForEvent(event)) => (game === 'iracing' ? 'iracing' : 'lmu');
const LMU_ARTWORK = new Map(
  catalogForGame('lmu')
    .circuits.filter(circuit => !circuit.random)
    .map(circuit => [circuit.id, circuit.assetId || circuit.id])
);
// Only add local iRacing assets with documented permission (see docs/IRACING_ARTWORK.md).
// The keys are complete iRacing circuit IDs; values identify the permission record.
export const IRACING_ARTWORK = Object.freeze({
  'iracing-spa': 'Wikimedia Commons — ContextCreator, CC0 1.0',
  'iracing-bathurst': 'Wikimedia Commons — Mountain Ash, CC BY-SA 3.0',
  'iracing-laguna-seca': 'Wikimedia Commons — 菅野崇, CC BY-SA 3.0',
  'iracing-adelaide': 'Wikimedia Commons — John Dalton, CC BY-SA 3.0',
  'iracing-portimao': 'Wikimedia Commons — Pascal Richier pascoual, CC0 1.0',
  'iracing-mexico': 'Wikimedia Commons — ProtoplasmaKid, CC BY-SA 4.0',
  'iracing-interlagos': 'Wikimedia Commons — Morio, CC BY-SA 3.0',
  'iracing-imola': 'Wikimedia Commons — Monia Mascagni, CC BY-SA 4.0',
  'iracing-monza': 'Wikimedia Commons — Sitomon, CC BY-SA 2.0',
  'iracing-mugello': 'Wikimedia Commons — Anna.Massini, CC BY-SA 4.0',
  'iracing-barcelona': 'Wikimedia Commons — Tony Hisgett from Birmingham, UK, CC BY 2.0',
  'iracing-magny-cours': 'Wikimedia Commons — Cjp24, CC BY-SA 3.0',
  'iracing-misano': 'Wikimedia Commons — Enrico Siboni, CC BY-SA 3.0',
  'iracing-le-mans': 'Wikimedia Commons — OldLion, CC BY-SA 4.0',
  'iracing-cota': 'Wikimedia Commons — Uppsalo, CC BY-SA 3.0',
  'iracing-daytona': 'Wikimedia Commons — ImperialAssassin, Public domain',
  'iracing-fuji': 'Wikimedia Commons — United Autosports/James Roberts, CC BY-SA 2.0',
  'iracing-hockenheim': 'Wikimedia Commons — Matti Blume, CC BY-SA 4.0',
  'iracing-indianapolis': 'Wikimedia Commons — Not specified (public domain), Public domain',
  'iracing-road-atlanta': 'Wikimedia Commons — Paradigm Shift Driver Development, CC BY-SA 4.0',
  'iracing-nurburgring-gp':
    'Wikimedia Commons — No machine-readable author provided. AndyMcG assumed (based on copyright claims)., CC BY-SA 3.0',
  'iracing-nordschleife': 'Wikimedia Commons — VLN-Fanclub.de, CC BY-SA 4.0',
  'iracing-red-bull-ring': 'Wikimedia Commons — Vanessa Machelett, CC BY-SA 4.0',
  'iracing-road-america': 'Wikimedia Commons — Royal Broil, CC BY-SA 2.0',
  'iracing-sebring': 'Wikimedia Commons — United Autosports, CC BY-SA 2.0',
  'iracing-silverstone': 'Wikimedia Commons — Harvey Milligan, CC BY-SA 4.0',
  'iracing-sonoma': 'Wikimedia Commons — Kkern19, CC BY-SA 4.0',
  'iracing-suzuka': 'Wikimedia Commons — Tokumeigakarinoaoshima, CC BY-SA 4.0',
  'iracing-thruxton': 'Wikimedia Commons — Barrie Cann, CC BY-SA 2.0',
  'iracing-vir': 'Wikimedia Commons — Freewheeling Daredevil, CC BY 2.0',
  'iracing-watkins-glen': 'Wikimedia Commons — United Autosports, CC BY-SA 2.0',
  'iracing-zandvoort': 'Wikimedia Commons — dronepicr, CC BY 2.0',
  'iracing-brands-hatch': 'Wikimedia Commons — Whiters, Public domain',
  'iracing-charlotte': 'Wikimedia Commons — Nascar1996, CC BY-SA 3.0',
  'iracing-montreal': 'Wikimedia Commons — Jmex, CC BY-SA 4.0',
  'iracing-navarra': 'Wikimedia Commons — Juanje 2712, CC BY-SA 3.0',
  'iracing-zolder': 'Wikimedia Commons — Paul Hermans, CC BY-SA 3.0',
  'iracing-long-beach': 'Wikimedia Commons — formulanone from Huntsville, United States, CC BY-SA 2.0',
  'iracing-motegi': 'Wikimedia Commons — ranpie, CC BY-SA 2.0',
  'iracing-oschersleben': 'Wikimedia Commons — Carsten Steger, CC BY-SA 4.0',
  'iracing-oulton-park': 'Wikimedia Commons — Oulton Park race track by TCExplorer, CC BY-SA 2.0',
  'iracing-snetterton': 'Wikimedia Commons — Bentley Straight, Snetterton by TCExplorer, CC BY-SA 2.0',
  'iracing-summit-point': 'Wikimedia Commons — SmackJam, CC BY-SA 4.0',
  'iracing-the-bend': 'Wikimedia Commons — SchueyFan, CC BY-SA 4.0',
  'iracing-aragon': 'Wikimedia Commons — auteur non indiqué, CC BY-SA 3.0',
  'iracing-barber': 'Wikimedia Commons — formulanone from Huntsville, United States, CC BY-SA 2.0',
  'iracing-cadwell': 'Wikimedia Commons — WoldEditor, CC BY 3.0',
  'iracing-chicago': 'Wikimedia Commons — Weizhen Huang, CC0 1.0',
  'iracing-detroit': 'Wikimedia Commons — Michael Barera, CC BY-SA 4.0',
  'iracing-donington': 'Wikimedia Commons — Officially_Mr_X, CC BY-SA 4.0',
  'iracing-hungaroring': 'Wikimedia Commons — Kleszczu, CC BY-SA 4.0',
  'iracing-jerez': 'Wikimedia Commons — Daniel Sancho from Málaga, Spain, CC BY 2.0',
  'iracing-knockhill': 'Wikimedia Commons — bjmullan, CC BY-SA 3.0',
  'iracing-ledenon': 'Wikimedia Commons — Baptiste Vialatte, CC BY-SA 3.0',
  'iracing-lime-rock': 'Wikimedia Commons — Jules9687, CC BY-SA 3.0',
  'iracing-miami': 'Wikimedia Commons — Bassfish22, CC BY-SA 4.0',
  'iracing-mid-ohio': 'Wikimedia Commons — Rick Dikeman, CC BY-SA 3.0',
  'iracing-mosport': 'Wikimedia Commons — TorontoGuy79, CC BY-SA 3.0',
  'iracing-okayama': 'Wikimedia Commons — Morio, CC BY-SA 3.0',
  'iracing-oran-park': 'Wikimedia Commons — Plasticyabby3, CC BY-SA 4.0',
  'iracing-paul-ricard': 'Wikimedia Commons — Aurélien Vialatte, CC BY-SA 3.0',
  'iracing-phillip-island': 'Wikimedia Commons — Tom Reynolds from Melbourne, Australia, CC BY 2.0',
  'iracing-phoenix': 'Wikimedia Commons — Marine 69-71, CC BY-SA 4.0',
  'iracing-new-hampshire': 'Wikimedia Commons — grassrootsgroundswell, CC BY 2.0',
  'iracing-portland': 'Wikimedia Commons — USGS, Public domain',
  'iracing-rudskogen': 'Wikimedia Commons — Micke Fransson, Teambild, CC BY 3.0',
  'iracing-sachsenring': 'Wikimedia Commons — Carsten Steger, CC BY-SA 4.0',
  'iracing-sandown': 'Wikimedia Commons — Kytabu, CC BY-SA 4.0',
  'iracing-st-petersburg': "Wikimedia Commons — John O'Neill, CC BY-SA 3.0",
  'iracing-tsukuba': 'Wikimedia Commons — なおっつ, CC BY-SA 4.0',
  'iracing-willow-springs': 'Wikimedia Commons — Smsteve, CC BY-SA 3.0',
  'iracing-winton': 'Wikimedia Commons — Kytabu, CC BY-SA 4.0',
  'iracing-coronado': 'Wikimedia Commons — US Navy, Public domain'
});
const ARTWORK_ALIASES: Record<string, string> = Object.freeze({
  'mount-panorama': 'bathurst',
  bahrein: 'bahrain',
  'gilles-villeneuve': 'montreal',
  hockenheimring: 'hockenheim',
  nuerburgring: 'nurburgring-gp',
  nurburgring: 'nurburgring-gp',
  catalunya: 'barcelona',
  sarthe: 'le-mans',
  'hermanos-rodriguez': 'mexico',
  algarve: 'portimao',
  americas: 'cota',
  virginia: 'vir'
});
const buildArtworkLookup = (entries: [string, string][]) => {
  const byKey = new Map<string, string>(entries);
  for (const [alias, target] of Object.entries(ARTWORK_ALIASES)) {
    const asset = byKey.get(target);
    if (asset && !byKey.has(alias)) byKey.set(alias, asset);
  }
  return [...byKey.entries()].sort((a, b) => b[0].length - a[0].length);
};
const IRACING_ARTWORK_LOOKUP = buildArtworkLookup(Object.keys(IRACING_ARTWORK).map(id => [id.replace(/^iracing-/, ''), id]));
const LMU_ARTWORK_LOOKUP = buildArtworkLookup([...new Set(LMU_ARTWORK.values())].map(id => [id, id]));
function matchFreeTextArtwork(raw: string, lookup: [string, string][]) {
  const slug = raw
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!slug || slug === 'random') return '';
  const words = `-${slug}-`;
  return lookup.find(([key]) => words.includes(`-${key}-`))?.[1] || '';
}
export function artworkTrack(event: RaceEvent, game?: string, {allowFreeText = false} = {}) {
  const id = event?.circuit;
  if (typeof id !== 'string' || !id.trim()) return '';
  if (enduranceSim(event, game) === 'iracing') {
    if (/^iracing-[a-z0-9-]+$/.test(id) && Object.hasOwn(IRACING_ARTWORK, id)) return id;
    return allowFreeText ? matchFreeTextArtwork(id, IRACING_ARTWORK_LOOKUP) : '';
  }
  return LMU_ARTWORK.get(id) || (allowFreeText ? matchFreeTextArtwork(id, LMU_ARTWORK_LOOKUP) : '');
}
const EVENT_TRACK_BACKDROPS: Record<string, string> = Object.freeze({
  lmu: '/images/event-track/lmu.webp',
  iracing: '/images/event-track/iracing.webp',
  ams2: '/images/event-track/ams2.webp',
  ace: '/images/event-track/ace.webp',
  acrally: '/images/event-track/acrally.webp',
  ac: '/images/event-track/ac.webp',
  acc: '/images/event-track/acc.webp'
});
// Behind the logo of an event: the photo of its circuit, else the track-only backdrop of its simulator (no Time Attack text).
export function eventBackdrop(event: RaceEvent) {
  const sim = simForEvent(event),
    circuit = String(event.rounds?.[0]?.circuit || event.circuit || ''),
    track = sim === 'lmu' || sim === 'iracing' ? artworkTrack({...event, circuit}, sim, {allowFreeText: true}) : '',
    fallback = EVENT_TRACK_BACKDROPS[sim] || '';
  return {
    night: !track,
    photo: track ? `/images/endurance/${sim}/${track}.webp` : fallback,
    panorama: track ? `/images/endurance/${sim}-pano/${track}.webp` : fallback
  };
}
export function enduranceArtworkClass(event: RaceEvent, game?: string) {
  const track = artworkTrack(event, game);
  return track ? ' endurance-track-' + track : '';
}
// Known artwork only; no arbitrary class names from event input.
export function endurancePanoramaClass(event: RaceEvent, game?: string) {
  const track = enduranceArtworkClass(event, game);
  return track ? ' endurance-pano' + track : '';
}
// The compact cards share one interaction; the detail page retains its own hero.
export function endurancePreviewClass(event: RaceEvent, game?: string) {
  const sim = enduranceSim(event, game);
  // Keep simulator artwork isolated, even when the real-world track is shared.
  const track = artworkTrack(event, sim);
  return ' endurance-preview' + (track ? ' endurance-preview-track-' + track : '') + ' endurance-preview-' + sim;
}
// Background images do not support loading="lazy". Defer only compact cards;
// full-size race detail heroes and unsupported browsers keep eager loading.
const lazyPhotoSelector = '.endurance-card-head.endurance-photo-pending';
const compactPhotoSelector = '.week-block.is-endurance, button.race-card.is-endurance, .cal-side .cal-ev.is-endurance';
let lazyPhotosEnabled = false;
export function watchEndurancePhotos(doc: Document, Intersection: typeof IntersectionObserver, Mutation: typeof MutationObserver) {
  if (!doc?.body || typeof Intersection !== 'function' || typeof Mutation !== 'function') return false;
  const observer = new Intersection(
    (entries: Row[]) => {
      for (const entry of entries)
        if (entry.isIntersecting) {
          entry.target.classList.remove('endurance-photo-pending');
          observer.unobserve(entry.target);
        }
    },
    {rootMargin: '600px 0px'}
  );
  const forPhotos = (root: any, visit: (photo: Element) => void) => {
    if (root.matches?.(lazyPhotoSelector)) visit(root);
    root.querySelectorAll?.(lazyPhotoSelector).forEach(visit);
  };
  const register = (photo: Element) => {
    if (photo.closest(compactPhotoSelector)) observer.observe(photo);
    else photo.classList.remove('endurance-photo-pending');
  };
  const mutations = new Mutation(records => {
    // Remove stale observations before registering replacements in rerendered lists.
    for (const record of records) for (const node of record.removedNodes) forPhotos(node, photo => observer.unobserve(photo));
    for (const record of records) for (const node of record.addedNodes) forPhotos(node, register);
  });
  mutations.observe(doc.body, {childList: true, subtree: true});
  forPhotos(doc.body, register);
  return true;
}
if (typeof document !== 'undefined' && typeof IntersectionObserver === 'function' && typeof MutationObserver === 'function') {
  const start = () => {
    lazyPhotosEnabled = watchEndurancePhotos(document, IntersectionObserver, MutationObserver);
  };
  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start, {once: true});
}

export function enduranceArtwork(event: RaceEvent, game?: string, caption = '') {
  const sim = enduranceSim(event, game);
  return `<span class="endurance-card-head endurance-sim-${sim}${enduranceArtworkClass(event, game)}${lazyPhotosEnabled ? ' endurance-photo-pending' : ''}">${caption}</span>`;
}

export function enduranceCardIdentity(event: RaceEvent, game?: string) {
  const label = enduranceSim(event, game) === 'iracing' ? 'iRacing' : 'LMU';
  const kind = event?.official && event?.format === 'solo' ? 'Solo' : 'Endurance';
  return `<span class="endurance-card-identity"><b>${label}</b> <span>${kind}</span></span>`;
}

export function enduranceCardDuration(event: RaceEvent) {
  const minutes = storedDuration(event);
  return Number.isFinite(minutes) && minutes > 0
    ? `<b class="endurance-card-duration endurance-card-duration-pill">${durationLabel(minutes)}</b>`
    : '';
}

export const enduranceStartIcon =
  '<svg class="endurance-start-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';

export function enduranceHeader(event: RaceEvent, game?: string) {
  const label = enduranceSim(event, game) === 'iracing' ? 'iRacing' : 'LMU';
  const kind = event?.official && event?.format === 'solo' ? 'Solo' : 'Endurance';
  const duration = enduranceDuration(event);
  const caption = `<span class="endurance-card-caption"><span class="endurance-card-label"><span class="endurance-card-kind">${kind}</span><span class="endurance-card-brand">${label}</span></span>${duration ? `<span class="endurance-card-duration">${duration}</span>` : ''}</span>`;
  return enduranceArtwork(event, game, caption);
}
