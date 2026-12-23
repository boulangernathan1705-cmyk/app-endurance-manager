// Shared, escaped social summary markup for cards, the detail and the activity feed.
import type {Row} from '../types.ts';
import {esc} from './core.ts';
export const discussionIcon =
  '<svg class="review-social-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5 9 9 0 0 1-3.5-.7L3 21l1.7-5.8a9 9 0 0 1-.7-3.7A8.5 8.5 0 0 1 12.5 3 8.5 8.5 0 0 1 21 11.5Z"/></svg>';
export const chevronIcon =
  '<svg class="review-social-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';
export const starIcon = '<span class="review-social-star" aria-hidden="true">★</span>';
export const shortRating = (value: unknown) => Number(value).toFixed(1).replace('.', ',');
export function reviewMetrics(item: Row, {compact = false} = {}) {
  const count = Number(item.count) || 0,
    comments = Number(item.comments) || 0;
  const parts = [];
  if (item.average != null)
    parts.push(
      '<span class="review-social-score" aria-label="Note ' +
        esc(shortRating(item.average)) +
        ' sur 5, ' +
        count +
        ' notes">' +
        starIcon +
        ' <strong>' +
        esc(shortRating(item.average)) +
        '</strong>' +
        (compact ? '' : '<span class="review-social-count"> (' + count + ')</span>') +
        '</span>'
    );
  if (!item.archived)
    parts.push(
      '<span class="review-social-comments" aria-label="' +
        comments +
        ' commentaires et réponses">' +
        discussionIcon +
        ' <span>' +
        comments +
        '</span></span>'
    );
  return parts.join('');
}
export function reviewCardLine(item: Row, {compact = false} = {}) {
  const metrics = reviewMetrics(item, {compact});
  const label = item.archived
    ? 'Avis archivés'
    : item.pending
      ? 'Donner une note'
      : item.replyClosed
        ? 'Consulter'
        : !item.count && !item.comments
          ? 'Discuter'
          : 'Discussion';
  if (item.archived && !item.count) return '';
  return (
    '<span class="review-social-metrics">' +
    metrics +
    '</span><span class="review-social-cta' +
    (item.pending ? ' is-pending' : '') +
    '">' +
    esc(label) +
    chevronIcon +
    '</span>'
  );
}
