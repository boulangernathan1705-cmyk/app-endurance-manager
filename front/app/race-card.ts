// The calendar card of an LMU race that is not an event of the site (Daily, Hebdo, championship round): used by Courses
// Solo and by the calendar when the streamer races one with the community.
import type {Row} from '../types.ts';
import {badge, esc} from './core.ts';
import {enduranceArtwork, endurancePreviewClass} from '../endurance-card.ts';

export const RANK_TOKEN: Record<string, string> = {
  bronze: 'var(--em-rank-bronze)',
  silver: 'var(--em-rank-silver)',
  gold: 'var(--em-rank-gold)',
  platinum: 'var(--em-rank-platinum)',
  weekly: 'var(--em-accent)'
};
export const RANK_LABEL: Record<string, string> = {bronze: 'SR Bronze', silver: 'SR Argent', gold: 'SR Or', platinum: 'SR Platine'};
export const rankStyle = (rank: string) => `style="--solo-rank:${RANK_TOKEN[rank] || RANK_TOKEN.weekly}"`;

// Race and championship cards use the calendar card (Nathan 21/12): photo cut on a diagonal, LMU identity,
// length or round in the pill, rules on one line; the outline takes the colour of the SR needed to race.
export function calCard({
  item,
  attrs,
  rank,
  kind,
  extra = '',
  sr,
  pill,
  name,
  track,
  list,
  meta,
  when,
  after = '',
  stream = false,
  flag = '',
  map = ''
}: Row) {
  const cats = (list || []).map((c: string) => badge(c, 'lmu', {compact: true})).join('');
  return `<button type="button" class="week-block calendar-universal-card is-endurance is-lmu solo-card${extra}${endurancePreviewClass(item || {}, 'lmu')}" ${rankStyle(rank)} ${attrs}>
    ${enduranceArtwork(item || {}, 'lmu')}
    <span class="week-block-body">
      <span class="calendar-card-top"><span class="calendar-card-identity"><span class="calendar-card-type"><span class="endurance-card-identity"><b>LMU</b> <span>${esc(kind)}</span></span></span>${sr ? `<span class="solo-card-sr">${esc(sr)}</span>` : ''}</span>${pill ? `<b class="endurance-card-duration endurance-card-duration-pill">${esc(pill)}</b>` : ''}</span>
      <span class="calendar-card-main"><span class="week-block-title"><span class="week-block-name" translate="no">${esc(name)}</span><span class="week-block-circuit" translate="no">${flag}${esc(track)}</span></span>
      ${cats ? `<span class="calendar-card-detail"><span class="calendar-card-categories">${cats}</span></span>` : ''}${meta.length ? `<span class="calendar-list-meta solo-card-facts">${meta.map((t: Row) => `<span>${esc(t)}</span>`).join('')}</span>` : ''}</span>
      <span class="week-endurance-schedule"><span class="week-block-plan ${stream ? 'has-stream' : 'solo-card-cadence'}">${when}</span>${map}</span>
      ${after ? `<span class="week-block-facts"><span class="calendar-card-count solo-card-next">${after}</span></span>` : ''}
    </span></button>`;
}
