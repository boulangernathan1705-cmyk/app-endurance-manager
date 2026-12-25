// The look of a community on a page: its colour, its banner and the card its logo opens. The page of a community's site
// already comes with it (server/community-look.ts); here for the installed app, which shows any community at one address, and the preview of « Apparence ».
import {sitePicture} from './app-site.ts';
import type {Row} from './types.ts';
import {accentVariables} from '../shared/accent.ts';
import {communityBand} from '../shared/community-band.ts';
import {readLinks} from '../shared/community-links.ts';

const SITE_BANNER = '/images/endurance-manager-banner.webp?v=39-optimized';
const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);

export function applyAccent(accent: string | null | undefined) {
  const root = document.documentElement;
  for (const name of ['--community-accent', '--community-fill', '--community-on-fill']) root.style.removeProperty(name);
  if (accent) {
    for (const [name, value] of Object.entries(accentVariables(accent))) root.style.setProperty(name, value);
    root.dataset.communityAccent = 'true';
  } else delete root.dataset.communityAccent;
}

// look: {name, logoUrl, bannerUrl, bannerFocus, ownBand}. Its own image, else its band; the site's banner without either (main address).
export function applyBanner(look: Row) {
  const root = document.documentElement,
    own = sitePicture(look.bannerUrl || ''),
    kind = own ? 'own' : look.ownBand ? 'drawn' : '';
  if (kind) root.dataset.communityBanner = kind;
  else delete root.dataset.communityBanner;
  if (own) {
    root.style.setProperty('--community-banner', `url(${own})`);
    root.style.setProperty('--banner-focus', `${look.bannerFocus ?? 31}%`);
  } else for (const name of ['--community-banner', '--banner-focus']) root.style.removeProperty(name);
  for (const band of document.querySelectorAll('.site-hero .hero-picture')) {
    if (kind === 'drawn') {
      const markup = communityBand(look.name, look.logoUrl);
      if (band.outerHTML !== markup) band.outerHTML = markup;
      continue;
    }
    const image = band.querySelector('.hero-banner');
    if (!image)
      band.outerHTML = `<picture class="hero-picture" aria-hidden="true"><img class="hero-banner" src="${esc(own || SITE_BANNER)}" width="2048" height="512" alt="" decoding="async" draggable="false"></picture>`;
    else if (own && image.getAttribute('src') !== own) {
      band.querySelector('source[data-em-mobile-banner]')?.remove();
      image.removeAttribute('srcset');
      image.src = own;
    }
  }
}

export const communityLinks = (links: unknown, css: string) =>
  readLinks(links)
    .map(
      ({label, url}) =>
        `<a class="${css}" href="${esc(url)}" target="_blank" rel="noopener noreferrer"><span>${esc(label)}</span><span class="community-link-out" aria-hidden="true">↗</span></a>`
    )
    .join('');

// The logo and short name of this address's community, in the menu. With a sentence or links, it opens their card.
export function showBadge(place: Element, community: Row) {
  place.querySelector('.community-badge')?.closest('.community-badge-place')?.remove();
  const look = community.appearance || {},
    links = communityLinks(look.links, 'community-card-link'),
    logo = look.logoUrl ? `<img src="${esc(look.logoUrl)}" alt="">` : '',
    label = `Communauté ${community.name}`,
    inside = `${logo}<strong translate="no">${esc(community.shortName || community.name)}</strong>`,
    box = document.createElement('span');
  box.className = 'community-badge-place';
  box.innerHTML =
    look.tagline || links
      ? `<button type="button" class="community-badge" aria-label="${esc(label)}" aria-expanded="false">${inside}</button><div class="community-card" hidden><div class="community-card-head">${logo}<span><strong translate="no">${esc(community.name)}</strong>${look.tagline ? `<small>${esc(look.tagline)}</small>` : ''}</span></div>${links}</div>`
      : `<span class="community-badge" data-tip="${esc(label)}" aria-label="${esc(label)}">${inside}</span>`;
  place.append(box);
}
function closeCard(focus = false) {
  const button = document.querySelector('.community-badge[aria-expanded="true"]');
  if (!button) return;
  button.setAttribute('aria-expanded', 'false');
  button.nextElementSibling!.hidden = true;
  if (focus) button.focus();
}
export function installCommunityCard() {
  document.addEventListener('click', event => {
    const target = event.target as Element,
      button = target.closest('button.community-badge');
    if (!button) {
      if (!target.closest('.community-card')) closeCard();
      return;
    }
    const open = button.getAttribute('aria-expanded') !== 'true';
    button.setAttribute('aria-expanded', String(open));
    button.nextElementSibling!.hidden = !open;
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') closeCard(true);
  });
}
