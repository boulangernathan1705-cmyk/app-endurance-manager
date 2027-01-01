import type {Registration} from '../types.ts';
import {state, esc, logo, communityTag, pilotNameTip} from './core.ts';
import {carModelName} from '../../shared/car-brands.ts';
import {lmp2Car} from '../../shared/catalog.ts';
import {initials, reviewAvatarUrl, roleTextStyle} from '../discord-display-identity.ts';

// How a pilot is shown on a race and on « Équipages » (Nathan 2026-12-22): his Discord photo (else his initials),
// his name in the colour of his Discord role, then his categories. `tag`: his community's logo, only where several
// communities show together (event.mixedCommunities).
export function pilotName(reg: Registration, {tag = false, link = false} = {}) {
  const photo = reviewAvatarUrl(reg, state.user!);
  const canLink = link && reg.discordLinked && Boolean(reg.participantId);
  const nameMarkup = canLink
    ? `<a class="pilot-id-name" href="/#profil=${encodeURIComponent(reg.participantId!)}" data-action="open-pilot" data-pilot="${esc(reg.participantId!)}" translate="no" ${pilotNameTip(reg)}${roleTextStyle(reg)}>${esc(reg.name)}</a>`
    : `<strong class="pilot-id-name" translate="no" ${pilotNameTip(reg)}${roleTextStyle(reg)}>${esc(reg.name)}</strong>`;
  return `<span class="pilot-id"><span class="pilot-avatar" aria-hidden="true">${esc(initials(reg.name))}${photo ? `<img src="${esc(photo)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ''}</span>${tag ? communityTag(reg) : ''}${nameMarkup}</span>`;
}

// The entries of a list pilot by pilot: one in several categories shows once.
export function byPilot(regs: Registration[]): Registration[][] {
  const pilots = new Map<string, Registration[]>();
  for (const reg of regs) {
    const key = reg.participantId || `name:${String(reg.name).toLowerCase()}`;
    pilots.set(key, [...(pilots.get(key) || []), reg]);
  }
  return [...pilots.values()];
}

export const wishedCars = (reg: Registration): string[] =>
  reg.carAny || lmp2Car(reg.category) ? [] : reg.cars?.length ? reg.cars : reg.car ? [reg.car] : [];
// What a pilot can drive, on one line under his name: each category, then in small the cars he would like there.
// The pilot comes first, his cars are a detail (Nathan 2026-12-23): no brand logo, and nothing when any car suits him
// or when the category has a single one (LMP2).
export function pilotCars(regs: Registration[], game?: 'lmu' | 'iracing') {
  return `<div class="pilot-cars">${regs
    .map(reg => {
      const cars = wishedCars(reg);
      return `<span class="pilot-cars-category" data-tip="${esc([reg.category, ...cars].join(' · '))}">${logo(reg.category, game, reg.category)}${cars.length ? `<span class="pilot-cars-list">${esc(cars.map(carModelName).join(', '))}</span>` : ''}</span>`;
    })
    .join('')}</div>`;
}

// Wished teammate and comment, in small. The same words on several categories are written once.
export function pilotNote(regs: Registration[]) {
  const once = (values: (string | undefined)[]) => [...new Set(values.filter(Boolean))];
  const parts = [
    ...once(regs.map(reg => reg.preferredPilot)).map(name => `Avec ${name}`),
    ...once(regs.map(reg => reg.comment)).map(comment => `«\u00a0${comment}\u00a0»`)
  ];
  return parts.length ? `<p class="pilot-note">${esc(parts.join(' · '))}</p>` : '';
}

// A photo that no longer exists on Discord: his initials stay.
if (typeof document !== 'undefined')
  document.addEventListener(
    'error',
    event => {
      if (event.target?.matches?.('.pilot-avatar img')) event.target.remove();
    },
    true
  );
