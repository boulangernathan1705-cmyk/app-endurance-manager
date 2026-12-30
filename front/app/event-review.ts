import type {Row} from '../types.ts';
import {api} from './api-client.ts';
import {app, esc, state, notifyRender} from './core.ts';
import {initials, roleTextStyle, reviewAvatarUrl} from '../discord-display-identity.ts';
import {discussionIcon} from './review-summary.ts';
import {alertDialog, confirmDialog} from './confirm-dialog.ts';
function reviewIdentity(row: Row, tag = '') {
  const src = reviewAvatarUrl(row, state.user!);
  return (
    '<span class="review-identity"><span class="review-avatar" aria-hidden="true"><span>' +
    esc(initials(row.author)) +
    '</span>' +
    (src ? '<img loading="lazy" decoding="async" src="' + esc(src) + '" alt="" referrerpolicy="no-referrer">' : '') +
    '</span><strong' +
    roleTextStyle(row) +
    '>' +
    esc(row.author) +
    '</strong>' +
    tag +
    '</span>'
  );
}
document.addEventListener(
  'error',
  event => {
    if (event.target!.matches?.('.review-avatar img')) event.target!.remove();
  },
  true
);

const formatRating = (value: unknown) => Number(value).toLocaleString('fr-FR', {maximumFractionDigits: 1});
const starPath = 'M16 2.5 20 11 29.5 12.4 22.7 19 24.3 28.3 16 24 7.7 28.3 9.3 19 2.5 12.4 12 11Z';
// A star, filled from 0 to 1; `inside` holds what lies over it (the two halves to click).
const starMarkup = (fill: number, inside = '') =>
  `<span class="event-review-star" style="--star-fill:${Math.max(0, Math.min(1, fill)) * 100}%"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="${starPath}"/></svg><span class="event-review-star-fill" aria-hidden="true"><svg viewBox="0 0 32 32"><path d="${starPath}"/></svg></span>${inside}</span>`;

// One render per panel at a time: an older answer arriving late never overwrites a newer one.
const renders = new WeakMap();
// Keep thread pages only for the current race visit. The existing summary read
// still revalidates access on each render, but does not poll the full threads.
let threadCache: {scope: string; path: string; pages: Map<string, any>} | null = null;
const threadScope = (path: string, data: any) =>
  JSON.stringify([
    path,
    state.user?.id,
    state.community?.id,
    state.permissions,
    state.manager,
    data.count,
    data.average,
    data.replyClosed,
    data.discussionEndsAt
  ]);
if (typeof document !== 'undefined')
  document.addEventListener('endurance:render', e => {
    if (inline && !inline.panel.isConnected) inline = null;
    if (e.detail?.page !== 'event' || !threadCache?.path.endsWith('/' + encodeURIComponent(e.detail?.eventId || '') + '/review'))
      threadCache = null;
  });
// Every event (including a standalone stream) uses the same endpoint.
// The discussion at the bottom of the race's page: kept when the page is drawn again, draft included.
let inline: {key: string; panel: HTMLElement; comments?: number} | null = null;
export const unsentMessage = '[data-review-dirty],[data-review-pending]';
const coursePath = (eventId: string) => '/api/events/' + encodeURIComponent(eventId) + '/review';
const readable = (data: any) => !!data?.available;
const pilotTag = (row: Row) => (row.pilot ? ' <span class="review-kind-tag review-kind-course">Pilote</span>' : '');
export async function syncEventReviews(root: HTMLElement, eventId: string) {
  const bar = root.querySelector('[data-review-bar]');
  if (!bar) return;
  const scope = () => JSON.stringify([state.community?.id, state.user?.id, eventId]),
    key = scope();
  // The page was drawn again: the discussion comes back as it was, draft included.
  if (inline && inline.key !== key) inline = null;
  if (inline) {
    bar.hidden = false;
    if (inline.panel.parentElement !== bar) bar.append(inline.panel);
  }
  const data = await api(coursePath(eventId)).catch(() => null);
  if (!bar.isConnected || key !== scope()) return;
  bar.hidden = !readable(data);
  if (!readable(data)) return;
  if (!inline) {
    const panel = document.createElement('div');
    panel.className = 'event-review-panel';
    panel.dataset.topicReview = '';
    inline = {key, panel, comments: data.comments};
    bar.append(panel);
    void mountReviewPage(panel, eventId, {data});
  }
  // Someone wrote since it was drawn: read again, unless he is writing there himself.
  else if (
    inline.comments !== data.comments &&
    !inline.panel.contains(document.activeElement) &&
    !inline.panel.querySelector(unsentMessage)
  ) {
    inline.comments = data.comments;
    void mountReviewPage(inline.panel, eventId, {data});
  }
}

const stars = (value: unknown, inside?: (n: number) => string) =>
  [1, 2, 3, 4, 5].map(n => starMarkup((Number(value) || 0) - n + 1, inside?.(n))).join('');
const halves = (n: number) =>
  [n - 0.5, n]
    .map(
      value =>
        '<button type="button" class="review-rate" data-rate="' + value + '" aria-label="' + esc(formatRating(value)) + ' sur 5"></button>'
    )
    .join('');

export async function mountReviewPage(
  root: HTMLElement,
  eventId: string,
  {focus = false, path = coursePath(eventId), data = null as any} = {}
) {
  const panel = root.matches?.('[data-topic-review]') ? root : root.querySelector('#event-reviews');
  const token = {};
  if (panel) renders.set(panel, token);
  data ??= await api(path).catch(() => null);
  if (!panel?.isConnected || renders.get(panel) !== token) return;
  if (!readable(data)) {
    panel.innerHTML = '<p class="review-empty">Les commentaires et avis ne sont pas disponibles pour cet événement.</p>';
    return;
  }
  // Before the race starts and without any rating yet, hide the empty rating box and tell when ratings open (Nathan 2026-12-24).
  const ratingSoon = !data.canVote && data.average == null && !data.own && !data.archived && data.ratingStatus !== 'closed';
  panel.innerHTML = ratingSoon
    ? ''
    : '<div class="review-rating-card"><div class="review-marks"></div><p class="review-rating-status" role="status"></p></div>';
  if (!ratingSoon) mountRating(panel.querySelector('.review-rating-card'), path, data);
  mountThreads(panel, path, data, {ratingSoon});
  if (focus) {
    panel.tabIndex = -1;
    panel.focus({preventScroll: true});
  }
}

// The community's mark and the member's own: a click on a star saves at once. Only this card is drawn
// again, never the discussion nor a comment being written.
function mountRating(card: HTMLElement, path: string, summary: any) {
  const marks = card.querySelector('.review-marks'),
    status = card.querySelector('[role=status]');
  // A success only needs saying to a screen reader: the stars already show it.
  const say = (text: string, {quiet = false} = {}) => {
    status.textContent = text;
    status.classList.toggle('review-visually-hidden', quiet);
  };
  const label = (value: number | null) => (value == null ? 'Donne ta note' : 'Ta note : ' + formatRating(value));
  function paint(value: number | null) {
    marks.querySelector('[data-own-label]').textContent = label(value);
    marks
      .querySelectorAll('.review-own .event-review-star')
      .forEach((star: HTMLElement, index: number) =>
        star.style.setProperty('--star-fill', Math.max(0, Math.min(1, (value ?? 0) - index)) * 100 + '%')
      );
  }
  function render() {
    const count = Number(summary.count) || 0,
      own = summary.own ? Number(summary.own.rating) : null;
    const focused = marks.contains(document.activeElement) ? document.activeElement!.getAttribute('data-rate') || String(own ?? 0.5) : null;
    marks.innerHTML =
      '<div class="review-mark"><span class="review-rating-label">Note de la communauté</span><div class="review-rating-score">' +
      (summary.average == null
        ? '<small>Pas encore de note</small>'
        : '<strong>' +
          esc(formatRating(summary.average)) +
          '</strong><span>/ 5</span>' +
          (count ? '<small>' + count + ' note' + (count === 1 ? '' : 's') + '</small>' : '')) +
      '</div></div>' +
      (summary.canVote || own != null
        ? '<div class="review-own"><span class="review-rating-label" data-own-label>' +
          esc(label(own)) +
          '</span>' +
          (summary.canVote ? '<div class="event-review-stars" role="group" aria-label="Ta note">' + stars(own, halves) + '</div>' : '') +
          (summary.canVote ? '<small class="review-own-hint">Un clic l’enregistre, tu peux la changer.</small>' : '') +
          (summary.canDelete ? '<button type="button" class="link-button" data-delete-review>Retirer ma note</button>' : '') +
          '</div>'
        : '');
    for (const button of marks.querySelectorAll('[data-rate]')) {
      const value = Number(button.dataset.rate);
      button.setAttribute('aria-pressed', String(value === own));
      button.onclick = () => {
        if (value !== own) void save('PUT', value);
      };
      button.onpointerenter = (event: PointerEvent) => {
        if (event.pointerType === 'mouse' && !card.dataset.reviewPending) paint(value);
      };
    }
    const row = marks.querySelector('.review-own .event-review-stars');
    if (row)
      row.onpointerleave = () => {
        if (!card.dataset.reviewPending) paint(own);
      };
    const remove = marks.querySelector('[data-delete-review]');
    if (remove) remove.onclick = () => void save('DELETE', null);
    if (focused) marks.querySelector('[data-rate="' + focused + '"]')?.focus({preventScroll: true});
  }
  async function save(method: string, value: number | null) {
    if (card.dataset.reviewPending) return;
    card.dataset.reviewPending = 'true';
    say('');
    if (summary.canVote) paint(value);
    try {
      try {
        await api(path, method, method === 'PUT' ? {rating: value, public: true} : undefined);
      } catch (error) {
        if (card.isConnected) {
          render();
          say(error.message);
        }
        return;
      }
      threadCache = null;
      const done = method === 'PUT' ? 'Ta note a été enregistrée.' : 'Ta note a été retirée.';
      const fresh = await api(path).catch(() => null);
      if (!card.isConnected) return;
      // Do not display stale ratings if access or the refresh failed.
      if (!readable(fresh)) {
        marks.replaceChildren();
        say(done + ' Actualise la page pour voir la mise à jour.');
        return;
      }
      summary = fresh;
      render();
      say(done, {quiet: true});
    } finally {
      delete card.dataset.reviewPending;
    }
  }
  render();
  if (summary.archived)
    card.insertAdjacentHTML(
      'beforeend',
      '<p class="review-rating-note">Discussion archivée. Seules les statistiques anonymes sont conservées.</p>'
    );
  else if (!summary.canVote && summary.ratingStatus)
    card.insertAdjacentHTML(
      'beforeend',
      '<p class="review-rating-note">' +
        (summary.ratingStatus === 'pending' ? 'Les notes ouvriront au début de la course ou de la période.' : 'Les notes sont closes.') +
        '</p>'
    );
}

function mountThreads(panel: HTMLElement, path: string, data: any, {ratingSoon = false} = {}) {
  if (!data.canReadThreads) return;
  const scope = threadScope(path, data);
  if (threadCache?.scope !== scope) threadCache = {scope, path, pages: new Map()};
  const cache = threadCache;
  const section = document.createElement('section');
  section.className = 'event-review-threads';
  section.innerHTML =
    '<div class="review-discussion-head"><h3>Discussion</h3><span data-discussion-count></span></div>' +
    (ratingSoon ? '<p class="review-rating-note">Les notes s’ouvrent au départ de la course.</p>' : '') +
    (data.replyClosed ? '<p class="review-closed">Les commentaires sont clos.</p>' : '') +
    '<div class="review-comment-host"></div><div class="event-review-thread-list"></div>';
  panel.append(section);
  const list = section.lastElementChild!,
    composer = section.querySelector('.review-comment-host');
  const date = (value: number) => new Intl.DateTimeFormat('fr-FR', {dateStyle: 'short', timeStyle: 'short'}).format(new Date(value));
  const action = (label: string, run: (event: MouseEvent) => unknown, cls = 'link-button') => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.textContent = label;
    b.onclick = run;
    return b;
  };
  const messageUrl = (row: Row) => path + '/messages/' + encodeURIComponent(row.id || row.key);
  async function mutate(url: string, method: string, input: any, refresh: () => unknown, button: HTMLElement) {
    if (button) {
      button.disabled = true;
      button.dataset.reviewPending = 'true';
    }
    try {
      await api(url, method, input);
      cache.pages.clear();
      await refresh();
    } catch (error) {
      await alertDialog('Impossible d’enregistrer', error.message || 'Une erreur est survenue.');
    } finally {
      if (button) {
        button.disabled = false;
        delete button.dataset.reviewPending;
      }
    }
  }
  // Update just the message controls; never remount a thread or lose a draft.
  function heart(host: any, url: string, item: Row) {
    const wrap = document.createElement('span');
    wrap.className = 'review-heart-controls';
    const toggle = action(
      '',
      async () => {
        toggle.disabled = true;
        toggle.dataset.reviewPending = 'true';
        status.textContent = '';
        try {
          const result = await api(url, item.hearted ? 'DELETE' : 'PUT');
          item.hearted = result.hearted;
          item.heartCount = result.heartCount;
          names.hidden = true;
          names.replaceChildren();
          sync();
        } catch (error) {
          status.textContent = error.message;
        } finally {
          delete toggle.dataset.reviewPending;
          sync();
        }
      },
      'review-heart-toggle'
    );
    toggle.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/></svg><span></span>';
    const names = document.createElement('span');
    names.className = 'review-heart-names';
    names.hidden = true;
    const status = document.createElement('span');
    status.setAttribute('role', 'status');
    let read = 0;
    async function showNames(offset = 0) {
      const token = ++read;
      names.hidden = false;
      names.textContent = 'Chargement…';
      try {
        const result = await api(url + '?offset=' + offset);
        if (token !== read || names.hidden) return;
        names.textContent = result.authors.join(', ') || 'Aucune réaction';
        if (offset) names.append(action('Précédents', () => showNames(Math.max(0, offset - 20))));
        if (result.more) names.append(action('Suivants', () => showNames(offset + 20)));
      } catch (error) {
        if (token === read && !names.hidden) names.textContent = error.message;
      }
    }
    const people = action('Voir qui a réagi', () => {
      if (names.hidden) void showNames();
      else {
        read++;
        names.hidden = true;
      }
    });
    function sync() {
      toggle.setAttribute('aria-pressed', String(!!item.hearted));
      toggle.setAttribute('aria-label', item.hearted ? 'Retirer mon cœur' : 'Ajouter un cœur');
      toggle.title = item.hearted ? 'Retirer mon cœur' : 'Ajouter un cœur';
      toggle.lastElementChild!.textContent = String(item.heartCount || 0);
      toggle.disabled = !!toggle.dataset.reviewPending || (!data.canReact && !item.hearted);
      people.hidden = !item.heartCount;
    }
    sync();
    wrap.append(toggle, people, names, status);
    host.prepend(wrap);
  }
  function editor(
    host: any,
    url: string,
    method: string,
    refresh: () => unknown,
    {comment = '', replyTo}: {comment?: string; replyTo?: string} = {}
  ) {
    host.querySelector('form.event-review-reply-form')?.remove();
    const form = document.createElement('form');
    form.className = 'event-review-reply-form';
    form.innerHTML =
      '<label>Ton message<textarea name="comment" maxlength="1000" rows="3" required></textarea></label><small>Ton pseudo est visible par la communauté.</small><div class="event-review-actions"><button class="primary-button" type="submit">Envoyer</button><button type="button" class="link-button" data-cancel>Annuler</button></div>';
    form.elements.comment.value = comment;
    host.append(form);
    form.addEventListener('input', () => {
      form.dataset.reviewDirty = 'true';
    });
    form.elements.comment.focus();
    form.querySelector('[data-cancel]').onclick = () => form.remove();
    form.onsubmit = e => {
      e.preventDefault();
      void mutate(
        url,
        method,
        {comment: form.elements.comment.value, ...(replyTo ? {replyTo} : {})},
        refresh,
        form.querySelector('[type=submit]')
      );
    };
  }

  function article(row: Row, depth = 0) {
    const element = document.createElement('article');
    element.className = depth ? 'event-review-reply' : 'event-review-thread';
    element.innerHTML =
      '<div class="event-review-thread-head">' +
      (row.deleted ? '<strong>Message supprimé</strong>' : reviewIdentity(row, pilotTag(row))) +
      '<small class="review-message-date">' +
      esc(date(row.createdAt)) +
      '</small></div>' +
      (row.deleted ? '' : '<p>' + esc(row.comment) + '</p>');
    const buttons = document.createElement('div');
    buttons.className = 'event-review-actions';
    element.append(buttons);
    const url = messageUrl(row);
    if (!row.deleted) {
      heart(buttons, url + '/heart', row);
      if (row.mine || row.canModerate) {
        const menu = document.createElement('details');
        menu.className = 'review-message-menu';
        menu.innerHTML = '<summary aria-label="Actions du message">•••</summary><div></div>';
        const choices = menu.lastElementChild!;
        if (row.mine && data.canReply)
          choices.append(
            action('Modifier', () => {
              menu.open = false;
              editor(element, url, 'PUT', () => load(), {comment: row.comment});
            })
          );
        choices.append(
          action('Supprimer', async e => {
            const button = e.currentTarget as HTMLElement;
            if (await confirmDialog('Supprimer ce message ?', 'Les réponses sont conservées.', 'Supprimer'))
              void mutate(url, 'DELETE', undefined, () => load(), button);
          })
        );
        element.querySelector('.event-review-thread-head').append(menu);
      }
    }
    if (row.replyCount || (data.canReply && !row.deleted)) {
      const replies = document.createElement('details');
      replies.className = 'event-review-replies';
      replies.innerHTML =
        '<summary>' +
        discussionIcon +
        ' ' +
        (row.replyCount
          ? row.replyCount + ' réponse' + (row.replyCount === 1 ? '' : 's') + (data.canReply && !row.deleted ? ' · Répondre' : '')
          : 'Répondre') +
        '</summary><div></div>';
      buttons.append(replies);
      replies.addEventListener('toggle', () => {
        if (replies.open) void showReplies(replies.lastElementChild, row, 0, depth + 1);
      });
    }
    return element;
  }
  async function showReplies(host: any, row: Row, offset: number, depth: number) {
    const url = messageUrl(row) + '/replies';
    host.textContent = 'Chargement…';
    try {
      const page = await api(url + '?offset=' + offset);
      if (!host.isConnected) return;
      host.replaceChildren();
      for (const reply of page.replies) host.append(article(reply, depth));
      if (data.canReply && !row.deleted) host.append(action('Répondre', () => editor(host, url, 'POST', () => load()), 'secondary-button'));
      if (!page.replies.length) host.prepend(document.createTextNode('Aucune réponse pour le moment. '));
      if (offset) host.append(action('Précédentes', () => showReplies(host, row, Math.max(0, offset - 20), depth)));
      if (page.more) host.append(action('Suivantes', () => showReplies(host, row, offset + 20, depth)));
    } catch (error) {
      host.textContent = error.message;
    }
  }
  function composerButton() {
    composer.replaceChildren();
    if (!data.canReply) {
      composer.hidden = true;
      return;
    }
    const viewer = state.user || {};
    const form = document.createElement('form');
    form.className = 'event-review-reply-form review-composer-form';
    form.innerHTML =
      reviewIdentity({author: viewer.name || 'Membre', mine: true}) +
      '<label class="review-composer-field"><span class="review-visually-hidden">Ton commentaire</span><textarea name="comment" maxlength="1000" rows="1" required placeholder="Un commentaire pour la communauté…"></textarea></label>' +
      '<button type="submit" class="primary-button" disabled>Publier</button><p class="review-composer-error" role="alert" hidden></p>';
    composer.append(form);
    const input = form.elements.comment,
      button = form.querySelector('button'),
      error = form.querySelector('[role=alert]');
    const sync = () => {
      const hasText = !!input.value.trim();
      if (hasText) form.dataset.reviewDirty = 'true';
      else delete form.dataset.reviewDirty;
      button.disabled = !hasText || !!form.dataset.reviewPending;
    };
    input.addEventListener('input', sync);
    form.onsubmit = async e => {
      e.preventDefault();
      const comment = input.value.trim();
      if (!comment || form.dataset.reviewPending) return;
      form.dataset.reviewPending = 'true';
      input.readOnly = true;
      error.hidden = true;
      sync();
      try {
        await api(path + '/messages', 'POST', {comment});
        input.value = '';
        cache.pages.clear();
        await load();
      } catch (err) {
        error.textContent = err.message;
        error.hidden = false;
      } finally {
        delete form.dataset.reviewPending;
        input.readOnly = false;
        sync();
      }
    };
    sync();
  }
  let offset = 0,
    token = 0;
  async function load(more = false) {
    const read = ++token;
    if (!more) {
      offset = 0;
      list.textContent = 'Chargement…';
    }
    try {
      const page = await api(path + '/threads?offset=' + offset);
      if (read !== token || !list.isConnected) return;
      if (!more) list.replaceChildren();
      else list.querySelector('[data-more]')?.remove();
      for (const row of page.reviews) list.append(article(row));
      offset += page.reviews.length;
      if (!offset) {
        const empty = document.createElement('p');
        empty.className = 'review-empty';
        empty.textContent = 'Aucun commentaire pour le moment.';
        list.append(empty);
      }
      const counter = section.querySelector('[data-discussion-count]');
      if (counter) {
        const total = Number.isFinite(page.total) ? page.total : offset;
        counter.textContent = !total
          ? ''
          : total + (page.total == null && page.more ? '+' : '') + ' commentaire' + (total === 1 ? '' : 's');
      }
      if (page.more) {
        const next = action('Voir plus', () => {
          next.disabled = true;
          void load(true);
        });
        next.dataset.more = '';
        list.append(next);
      }
    } catch (error) {
      if (read === token) list.textContent = error.message;
    }
  }
  composerButton();
  void load();
}

// Use the same rating, thread, reactions and moderation UI for catalogue topics.
export function reviewCommunityLinks(topic = '') {
  // On a wide screen a solo race opens by itself: its topic names it when the address does not yet.
  const soloTarget = state.page === 'lmu-solo' ? state.lmuSoloTarget || topic : '';
  const here = state.community?.id;
  const options = (state.communities || []).filter(c => c.id !== here && c.member !== false && /^https:\/\//.test(c.url || ''));
  return options.length
    ? '<div class="review-community-links"><span>Avis de <strong>' +
        esc(state.community?.name || '') +
        '</strong>. Voir ceux de :</span> ' +
        options
          .map(
            c =>
              '<a class="secondary-button" href="' +
              esc(
                c.url!.replace(/\/$/, '') +
                  location.pathname +
                  (soloTarget
                    ? '#courses-solo=' +
                      (state.lmuSoloTab === 'championships' ? 'championnats' : 'daily') +
                      '&detail=' +
                      encodeURIComponent(soloTarget)
                    : location.hash)
              ) +
              '">' +
              esc(c.shortName || c.name) +
              '</a>'
          )
          .join(' ') +
        '</div>'
    : '';
}
export function topicReviewMarkup(key: string, {eventId = ''} = {}) {
  if (state.access !== 'member' || !state.user || (!key && !eventId)) return '';
  return (
    '<section class="topic-discussion" aria-label="Commentaires et avis">' +
    (eventId || !key.startsWith('["ta"') ? '<div data-topic-community></div>' : '') +
    '<div class="event-review-panel" data-topic-review="' +
    esc(key || '') +
    '" data-topic-event="' +
    esc(eventId) +
    '"><p role="status">Chargement…</p></div></section>'
  );
}
export function mountTopicReviews(root: HTMLElement) {
  for (const panel of root.querySelectorAll('.topic-discussion [data-topic-review]')) {
    const links = panel.parentElement.querySelector('[data-topic-community]');
    if (links)
      queueMicrotask(() => {
        if (links.isConnected) links.innerHTML = reviewCommunityLinks(panel.dataset.topicReview);
      });
    if (panel.dataset.loaded) continue;
    panel.dataset.loaded = '1';
    const eventId = panel.dataset.topicEvent;
    void mountReviewPage(panel, eventId, {
      path: eventId ? coursePath(eventId) : '/api/feedback-topics/' + encodeURIComponent(panel.dataset.topicReview) + '/review'
    });
  }
}

export async function renderTopicDiscussion(key: string) {
  state.page = 'topic-discussion';
  state.topicDiscussion = key;
  state.currentEventId = null;
  const path = '/api/feedback-topics/' + encodeURIComponent(key) + '/review';
  app.innerHTML =
    '<div class="page-head"><h1 class="page-title">Commentaires et avis</h1><a class="secondary-button" href="#avis">Retour aux discussions</a></div><p class="review-event-meta">Discussion privée · ' +
    esc(state.community?.name || 'Communauté actuelle') +
    '</p><p data-topic-title role="status">Chargement…</p><section class="event-review-panel" data-topic-review></section>';
  notifyRender();
  const panel = app.querySelector('[data-topic-review]'),
    title = app.querySelector('[data-topic-title]');
  const data = await api(path).catch(() => null);
  if (!panel.isConnected) return;
  title.textContent = data?.name || 'Discussion indisponible';
  if (data?.available) void mountReviewPage(panel, '', {path});
}
