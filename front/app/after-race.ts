import type {Row} from '../types.ts';
import {api} from './api-client.ts';
import {app, state, esc, notifyRender} from './core.ts';
import {commitStaticHtml} from './static-render.ts';
import {eventHref} from '../event-links.ts';
import {initials, roleTextStyle, reviewAvatarUrl} from '../discord-display-identity.ts';
import {SIDE_LINES, sideHead, sideMore} from './my-races.ts';
import {reviewMetrics, reviewCardLine, chevronIcon, shortRating, starIcon} from './review-summary.ts';

// One name everywhere: « Avis ». Every link opens the race's Avis page
// (#event=…&view=reviews); « Tout voir » opens the list page (#avis).
// Page-visit cache only, never persisted, never shared across access scopes.
// Navigation back to the calendar or the list reads again; no polling.
const PAGES = ['home', 'week', 'reviews'];
let current: Row | null = null,
  renderAgain: (() => void) | null = null;
const scope = () =>
  state.access === 'member' && state.eventReviews && state.user
    ? JSON.stringify([
        state.user.id,
        state.community?.id,
        state.permissions,
        state.manager,
        state.soloRaces,
        state.iracingImport,
        state.grindfest
      ])
    : null;
function model() {
  const key = scope();
  if (!key) {
    current = null;
    return null;
  }
  if (current?.key !== key) current = {key, pages: new Map(), summaries: new Map(), requested: new Set(), mode: 'recent'};
  return current;
}
function pageFor(m: Row, mode: string) {
  if (!m.pages.has(mode)) m.pages.set(mode, {items: [], offset: 0, more: true, loaded: false, pending: false, error: false});
  return m.pages.get(mode);
}
const valid = (m: Row) => current === m && scope() === m.key && PAGES.includes(state.page);
async function read(m: Row, mode: string, append = false) {
  const p = pageFor(m, mode);
  if (p.pending || (!append && p.loaded)) return;
  p.pending = true;
  p.error = false;
  try {
    const data = await api('/api/event-reviews/feed?mode=' + mode + '&offset=' + (append ? p.offset : 0));
    if (!valid(m) || m.pages.get(mode) !== p) return;
    p.items = append ? [...new Map([...p.items, ...(data.items || [])].map(item => [item.id, item])).values()] : data.items || [];
    p.offset = data.nextOffset || 0;
    p.more = !!data.more;
    p.loaded = true;
  } catch {
    if (valid(m)) p.error = true;
  } finally {
    p.pending = false;
    if (valid(m)) renderAgain?.();
  }
}
export function loadAfterRace(rerender: () => void) {
  const m = model();
  if (!m) return;
  renderAgain = rerender;
  const p = pageFor(m, 'comments');
  if (!p.loaded && !p.pending && !p.error) void read(m, 'comments');
  void loadCardSummaries(m);
}
if (typeof document !== 'undefined') {
  document.addEventListener(
    'error',
    e => {
      if (e.target!.matches?.('.after-race-preview-avatar img')) e.target!.remove();
    },
    true
  );
  document.addEventListener('endurance:render', e => {
    if (!PAGES.includes(e.detail?.page || '')) {
      current = null;
      renderAgain = null;
    }
  });
  document.addEventListener('click', e => {
    const button = e.target!.closest?.('[data-after-race]');
    if (!button) return;
    const m = model();
    if (!m) return;
    const action = button.dataset.afterRace;
    if (action === 'more') void read(m, m.mode, true);
    else if (['recent', 'mine', 'archived'].includes(action)) {
      m.mode = action;
      renderAgain?.();
      void read(m, action);
    }
  });
}
export const reviewStats = (item: Row) =>
  [item.average != null ? '★ ' + Number(item.average).toFixed(1).replace('.', ',') + '/5' : '', item.count ? item.count + ' avis' : '']
    .filter(Boolean)
    .join(' · ');
const href = (item: Row) =>
  esc(item.topic ? '#discussion=' + encodeURIComponent(item.topic) : eventHref(item.game, item.id, {view: 'reviews'}));
function fillCardSummaries(m: Row) {
  if (!valid(m)) return;
  for (const node of app.querySelectorAll('[data-review-card-id]')) {
    const item = m.summaries.get(node.dataset.reviewCardId);
    const line = item ? reviewCardLine(item, {compact: node.dataset.reviewCompact === 'true'}) : '';
    if (!line) {
      node.hidden = true;
      node.replaceChildren();
      continue;
    }
    const html =
      '<a class="after-race-card-link" href="' +
      href(item) +
      '" aria-label="Commentaires et avis — ' +
      esc(item.name) +
      '">' +
      line +
      '</a>';
    if (node.dataset.reviewMarkup !== html) {
      node.innerHTML = html;
      node.dataset.reviewMarkup = html;
    }
    node.hidden = false;
  }
}
async function loadCardSummaries(m: Row) {
  if (!valid(m)) return;
  fillCardSummaries(m);
  const ids = [...new Set([...app.querySelectorAll('[data-review-card-id]')].map(node => node.dataset.reviewCardId))].filter(
    id => !m.requested.has(id)
  );
  for (let start = 0; start < ids.length; start += 50) {
    if (!valid(m)) return;
    const chunk = ids.slice(start, start + 50);
    chunk.forEach(id => m.requested.add(id));
    try {
      const data = await api('/api/event-reviews/summaries?ids=' + encodeURIComponent(chunk.join(',')));
      if (!valid(m)) return;
      for (const item of data.items || []) if (chunk.includes(item.id)) m.summaries.set(item.id, item);
      fillCardSummaries(m);
    } catch {
      if (valid(m)) chunk.forEach(id => m.requested.delete(id));
      return;
    }
  }
}

const date = (at: number) =>
  new Intl.DateTimeFormat('fr-FR', {day: 'numeric', month: 'short', timeZone: 'Europe/Paris'}).format(new Date(at));
const commentTime = (item: Row) => (item.preview ? (item.commentActivity ?? item.activity ?? 0) : 0);
const recentOrder = (a: Row, b: Row) => Number(b.pending) - Number(a.pending) || (b.activity || 0) - (a.activity || 0);
const recentRows = (p: Row) =>
  p.items
    .slice()
    .filter((item: Row) => item.preview && Date.now() < (item.discussionEndsAt ?? item.opensAt + 90 * 86400000))
    .sort((a: Row, b: Row) => commentTime(b) - commentTime(a));
function row(item: Row) {
  const sim = item.stream
    ? 'stream'
    : ['lmu', 'iracing', 'acrally', 'ams2'].includes(item.sim)
      ? item.sim
      : item.game === 'iracing'
        ? 'iracing'
        : 'lmu';
  const message = item.preview;
  const src = message ? reviewAvatarUrl(message, state.user!) : '';
  const preview =
    message && Date.now() < (item.discussionEndsAt ?? item.opensAt + 90 * 86400000)
      ? '<span class="after-race-preview"><span class="review-avatar after-race-preview-avatar" aria-hidden="true"><span>' +
        esc(initials(message.author)) +
        '</span>' +
        (src ? '<img loading="lazy" decoding="async" src="' + esc(src) + '" alt="" referrerpolicy="no-referrer">' : '') +
        '</span><span class="after-race-preview-text"><span class="review-preview-author"' +
        roleTextStyle(message) +
        '>' +
        esc(message.author) +
        ' : </span>' +
        esc(message.text) +
        '</span></span>'
      : '';
  return (
    '<a class="after-race-row review-sim-' +
    sim +
    '" href="' +
    href(item) +
    '"><span class="review-activity-head"><strong class="review-race-name">' +
    (item.stream ? '📺 ' : '') +
    esc(item.name) +
    '</strong><span class="review-social-metrics">' +
    reviewMetrics(item) +
    '</span></span>' +
    preview +
    '<span class="review-activity-foot"><small>' +
    esc(item.archived ? 'Archivé' : (item.replyClosed ? 'Lecture seule · ' : '') + date(item.activity)) +
    '</small>' +
    '<span class="review-social-cta' +
    (item.pending ? ' is-pending' : '') +
    '">' +
    esc(item.pending ? 'Donner une note' : item.archived ? 'Voir les avis' : 'Voir la discussion') +
    chevronIcon +
    '</span>' +
    '</span></a>'
  );
}
// The calendar's box: one line per race, its latest comment cut short, its mark and date.
function boxRow(item: Row) {
  const message = item.preview;
  const mark =
    item.average != null
      ? `<b aria-label="Note ${esc(shortRating(item.average))} sur 5">${starIcon} ${esc(shortRating(item.average))}</b>`
      : '';
  return `<li><a class="after-race-line" href="${href(item)}"><span><strong translate="no">${item.stream ? '📺 ' : ''}${esc(item.name)}</strong><small><span class="review-preview-author"${roleTextStyle(message)}>${esc(message.author)} : </span>${esc(message.text)}</small></span><span class="after-race-mark">${mark}<small>${esc(date(commentTime(item)))}</small></span></a></li>`;
}
const control = (action: string, label: string, pressed?: boolean) =>
  '<button type="button" class="secondary-button" data-after-race="' +
  action +
  '"' +
  (pressed === undefined ? '' : ' aria-pressed="' + pressed + '"') +
  '>' +
  label +
  '</button>';
// The calendar's box: the 3 events with the latest visible comments.
export function afterRaceBox() {
  const m = model();
  if (!m) return '';
  const recent = pageFor(m, 'comments'),
    items = recentRows(recent).slice(0, SIDE_LINES);
  if (!recent.loaded || !items.length) return '';
  return `<aside id="after-race" class="side-box after-race-box" aria-label="Commentaires et avis">${sideHead('Avis', `<a class="side-box-link" href="#avis">${sideMore(0)}</a>`)}<ul>${items.map(boxRow).join('')}</ul></aside>`;
}
// The list page (#avis): every race with reviews, three filters.
export function renderReviewsPage() {
  state.page = 'reviews';
  state.currentEventId = null;
  const m = model();
  if (!m) {
    app.innerHTML =
      '<div class="page-head"><h1 class="page-title">COMMENTAIRES ET AVIS</h1></div><p class="empty">Les avis ne sont pas disponibles.</p>';
    notifyRender();
    return;
  }
  renderAgain = () => {
    if (state.page === 'reviews') renderReviewsPage();
  };
  const p = pageFor(m, m.mode);
  if (!p.loaded && !p.pending && !p.error) void read(m, m.mode);
  commitStaticHtml(
    app,
    '<div class="page-head reviews-page-head"><div><h1 class="page-title">COMMENTAIRES ET AVIS</h1></div><div class="after-race-filters" role="group" aria-label="Filtrer les avis">' +
      [
        ['recent', 'Récentes'],
        ['mine', 'Mes courses'],
        ['archived', 'Archivées']
      ]
        .map(([key, label]) => control(key, label, m.mode === key))
        .join('') +
      '</div></div>' +
      '<div class="after-race-full-rows">' +
      (m.mode === 'recent' ? p.items.slice().sort(recentOrder) : p.items).map((item: Row) => row(item)).join('') +
      '</div>' +
      (p.loaded && !p.items.length ? '<p class="empty">Aucun avis dans cette vue.</p>' : '') +
      (p.more && p.loaded ? control('more', 'Voir plus') : '') +
      (p.pending && !p.items.length ? '<p role="status">Chargement…</p>' : '') +
      (p.error ? '<p role="status">Impossible de charger les avis.</p>' : ''),
    JSON.stringify([m.key, 'reviews'])
  );
  notifyRender();
}
// Preserve the original interactive card and attach a sibling social strip (never nested links).
export function afterRaceCard(event: Row, markup: string, {compact = false, departures = event.departures || [], now = Date.now()} = {}) {
  // A calendar card may represent only one day of a multi-day event.
  // Its social strip opens with that day's first real start, not the event's first start.
  // The event-wide feedback session and its summary ID remain unchanged.
  const m = model();
  // The discussion itself is open before departure in the event sheet. Keep the
  // calendar's existing per-day social strip rule to avoid duplicating the same
  // discussion across future days of a multi-start event.
  if (
    !m ||
    event.schedulePending ||
    event.officialScheduleStatus ||
    !departures.some((d: Row) => !d.tbd && !d.hideClock && Number(d.startsAt) > 0 && Number(d.startsAt) <= now)
  )
    return markup;
  // Only the active community is queried; the server also enforces event visibility.
  if (event.site?.id && event.site.id !== state.community?.id && event.communityId !== 'official') return markup;
  return (
    '<div class="after-race-card' +
    (compact ? ' review-card-compact' : '') +
    '">' +
    markup +
    '<div class="review-card-social" data-review-card-id="' +
    esc(event.id) +
    '" data-review-compact="' +
    compact +
    '" hidden></div></div>'
  );
}
