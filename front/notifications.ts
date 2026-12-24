// The bell next to the account (signed-in players): what happens on the races the player is entered in, with the
// number of notifications not read yet. Opening it marks them read; each one opens its race.
import {noticeLink, noticeStart, noticeText, type Notice} from '../shared/notification-text.ts';
import {isIdle, onWake} from './idle.ts';
const esc = (value: unknown) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    char => (({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}) as Record<string, string>)[char]
  );
const REFRESH_MS = 60000;
const RETURN_STALE_MS = 20000;
// The latest ones first, then as many again at each « Afficher plus » (Nathan 2026-12-24).
const PAGE = 5;
let shown = PAGE;
let lastSuccessfulRead: number | null = null;
let lastBellLabel: string | null = null,
  lastListMarkup: string | null = null;
let wrap: any = null,
  items: Notice[] = [],
  unread = 0,
  loading = false;

const mark = {name: (value: unknown) => `<strong>${esc(value)}</strong>`, text: esc};

function ago(seconds: number) {
  const minutes = Math.max(0, Math.round((Date.now() / 1000 - seconds) / 60));
  if (minutes < 1) return 'à l’instant';
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `il y a ${hours} h`;
  const days = Math.round(hours / 24);
  return `il y a ${days} j`;
}

function itemMarkup(item: Notice) {
  const where = [item.eventName, noticeStart(item)].filter(Boolean).map(esc).join(' · ');
  const body = `<span class="notif-text">${noticeText(item, mark)}</span>${item.todo ? '<span class="notif-todo">À faire</span>' : ''}<span class="notif-meta">${where}</span><span class="notif-time">${ago(item.createdAt || 0)}</span>`;
  const href = noticeLink(item),
    css = `notif-item${item.read ? '' : ' is-unread'}`;
  return href ? `<a class="${css}" href="${esc(href)}" role="menuitem">${body}</a>` : `<span class="${css}">${body}</span>`;
}

function render() {
  if (!wrap) return;
  const count = wrap.querySelector('.notif-count');
  const hidden = !unread,
    text = unread > 9 ? '9+' : String(unread);
  if (count.hidden !== hidden) count.hidden = hidden;
  if (count.textContent !== text) count.textContent = text;
  const bell = wrap.querySelector('.notif-bell');
  const label = unread ? `Notifications : ${unread} non lue${unread > 1 ? 's' : ''}` : 'Notifications';
  // The browser may translate the actual DOM. Compare the source values rather
  // than the translated markup, so an identical response preserves focus.
  if (lastBellLabel !== label) {
    bell.setAttribute('aria-label', label);
    lastBellLabel = label;
  }
  const markup = items.length
    ? items.slice(0, shown).map(itemMarkup).join('')
    : '<p class="notif-empty">Rien de neuf pour l’instant. Tu seras prévenu ici quand un pilote s’inscrit sur ton départ, rejoint ou quitte ton équipage, ou quand une de tes courses change.</p>';
  if (lastListMarkup !== markup) {
    wrap.querySelector('.notif-list').innerHTML = markup;
    lastListMarkup = markup;
  }
  const more = wrap.querySelector('.notif-more');
  if (more.hidden !== items.length <= shown) more.hidden = !more.hidden;
}

async function load() {
  if (loading || document.hidden || isIdle()) return;
  loading = true;
  try {
    const response = await fetch('/api/notifications', {credentials: 'same-origin', cache: 'no-store'});
    if (!response.ok) return;
    const data = await response.json();
    items = Array.isArray(data.notifications) ? data.notifications : [];
    unread = Number(data.unread) || 0;
    render();
    lastSuccessfulRead = Date.now();
  } catch {
    // Network hiccup: the next refresh tries again.
  } finally {
    loading = false;
  }
}

function setOpen(open: boolean) {
  const panel = wrap.querySelector('.notif-panel'),
    bell = wrap.querySelector('.notif-bell');
  if (open) {
    shown = PAGE;
    render();
    panel.scrollTop = 0;
  }
  panel.style.setProperty('--notif-top', `${Math.max(0, Math.round(bell.getBoundingClientRect().bottom))}px`);
  panel.hidden = !open;
  // Phones: a sheet above everything, the bar at the bottom of the screen included.
  if (open && panel.showPopover && matchMedia('(max-width: 760px)').matches) {
    panel.popover = 'manual';
    panel.showPopover();
  } else if (!open) panel.removeAttribute('popover');
  bell.setAttribute('aria-expanded', String(open));
  wrap.classList.toggle('is-open', open);
  if (open) void import('./alerts.ts').then(({showAlerts}) => showAlerts(wrap.querySelector('.notif-foot')));
  if (open && unread) {
    unread = 0;
    render();
    fetch('/api/notifications/read', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {'Content-Type': 'application/json'},
      body: '{}'
    }).catch(() => {});
  }
  if (!open) for (const item of items) item.read = true;
}

// A focus/idle wake is useful only when the last confirmed list is stale.
// Do not throttle the regular timer or delay recovery from an initial failure.
function catchUp() {
  const age = lastSuccessfulRead === null ? Infinity : Date.now() - lastSuccessfulRead;
  if (age < 0 || age >= RETURN_STALE_MS) void load();
}

// Placed just before the account menu (`root`), once.
export function installNotifications(root: HTMLElement | null) {
  if (!root || wrap) return;
  wrap = document.createElement('div');
  wrap.className = 'notif-wrap';
  wrap.innerHTML = `<button type="button" class="notif-bell" aria-haspopup="menu" aria-expanded="false" aria-label="Notifications">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 22a2.5 2.5 0 0 0 2.45-2h-4.9A2.5 2.5 0 0 0 12 22Zm7-6V11a7 7 0 0 0-5.5-6.84V3.5a1.5 1.5 0 0 0-3 0v.66A7 7 0 0 0 5 11v5l-2 2v1h18v-1l-2-2Z"/></svg>
      <span class="notif-count" hidden></span>
    </button>
    <div class="notif-panel" role="menu" hidden><div class="notif-head">Notifications<button type="button" class="notif-close" aria-label="Fermer">×</button></div><div class="notif-list"></div><button type="button" class="notif-more" hidden>Afficher plus</button><div class="notif-foot" hidden></div></div>`;
  root.before(wrap);
  render();
  wrap.querySelector('.notif-bell').addEventListener('click', () => setOpen(wrap.querySelector('.notif-panel').hidden));
  wrap.querySelector('.notif-list').addEventListener('click', (event: Event) => {
    if (event.target!.closest('a')) setOpen(false);
  });
  wrap.querySelector('.notif-close').addEventListener('click', () => setOpen(false));
  wrap.querySelector('.notif-more').addEventListener('click', () => {
    const first = shown;
    shown += PAGE;
    render();
    // The keyboard goes on from the first one just added.
    wrap.querySelectorAll('.notif-item')[first]?.focus({preventScroll: true});
  });
  document.addEventListener('click', event => {
    if (!wrap.contains(event.target) && !wrap.querySelector('.notif-panel').hidden) setOpen(false);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !wrap.querySelector('.notif-panel').hidden) setOpen(false);
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) catchUp();
  });
  setInterval(load, REFRESH_MS);
  onWake(catchUp);
  load();
}
