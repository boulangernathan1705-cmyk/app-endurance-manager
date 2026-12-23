// The bell next to the account (signed-in players): what happens on the races the player is entered in, with the
// number of notifications not read yet. Opening it marks them read; each one opens its race.
import type {Row} from './types.ts';
import {isIdle, onWake} from './idle.ts';
const esc = (value: unknown) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    char => (({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}) as Record<string, string>)[char]
  );
const REFRESH_MS = 60000;
const RETURN_STALE_MS = 20000;
let lastSuccessfulRead: number | null = null;
let lastBellLabel: string | null = null,
  lastListMarkup: string | null = null;
const CHANGES: Record<string, string> = {
  starts: 'horaires',
  circuit: 'circuit',
  duration: 'durée',
  name: 'nom',
  categories: 'catégories',
  rounds: 'format',
  driverChangeRequired: 'règles d’équipage'
};
let wrap: any = null,
  items: Row[] = [],
  unread = 0,
  loading = false;

const b = (value: unknown) => `<strong>${esc(value)}</strong>`;
// The sentence of each notification (server/notifications.ts).
function sentence(item: Row) {
  const crew = b(item.crewName || 'sans nom');
  switch (item.kind) {
    case 'entry':
      return `${b(item.pilot)} s’est inscrit sur ton départ${item.category && item.category !== '*' ? ` en ${esc(item.category)}` : ''}`;
    case 'entered_by':
      return `${b(item.by)} t’a inscrit${item.category && item.category !== '*' ? ` en ${esc(item.category)}` : ''}`;
    case 'crew_join':
      return `${b(item.pilot)} a rejoint ton équipage ${crew}`;
    case 'crew_added':
      return `${b(item.by)} t’a ajouté à l’équipage ${crew}`;
    case 'crew_leave':
      return `${b(item.pilot)} a quitté ton équipage ${crew}`;
    case 'crew_removed':
      return `${b(item.by)} t’a retiré de l’équipage ${crew}`;
    case 'crew_deleted':
      return `L’équipage ${crew} a été supprimé${item.by ? ` par ${b(item.by)}` : ''}`;
    case 'crew_start':
      return `Ton équipage ${crew} a choisi son départ`;
    case 'crew_car':
      return item.car ? `Ton équipage ${crew} roulera en ${b(item.car)}` : `Ton équipage ${crew} n’a plus de voiture choisie`;
    case 'withdrawn':
      return `${b(item.pilot)} s’est désinscrit : une place se libère dans ton équipage ${crew}`;
    case 'removed_by':
      return `${item.by ? b(item.by) : 'Un admin'} a retiré ton inscription`;
    case 'race_changed': {
      if (item.officialStatus === 'cancelled') return 'iRacing a annulé cette course';
      if (item.officialStatus === 'postponed') return 'iRacing a reporté cette course';
      if (item.officialStatus === 'confirmed') return 'iRacing a confirmé la reprise de cette course';
      const what = (item.changes || []).map((key: string) => CHANGES[key]).filter(Boolean);
      if (item.officialReview) return `iRacing a publié un changement à vérifier${what.length ? ` : ${esc(what.join(', '))}` : ''}`;
      return `La course a été modifiée${what.length ? ` : ${esc(what.join(', '))}` : ''}${item.previousName ? ` (ancien nom : ${esc(item.previousName)})` : ''}`;
    }
    case 'choose_departure':
      return item.manage
        ? `Choisis l’horaire de ton équipage ${crew}`
        : item.crewName
          ? `Ton équipage ${crew} doit choisir son horaire`
          : 'Choisis ton horaire pour compléter ton inscription';
    case 'race_deleted':
      return 'La course a été supprimée';
    case 'crew_request':
      return `${b(item.pilot)} demande un équipage : ${crew}`;
    case 'crew_request_accepted':
      return `Ta demande est acceptée : tu roules avec l’équipage ${crew}`;
    case 'crew_request_refused':
      return `Ta demande d’équipage ${crew} n’a pas été retenue`;
    case 'discord_error':
      return item.rights
        ? `Il manque un droit au bot Discord : ${esc(item.message || '')}`
        : `Le bot Discord ne peut plus publier${item.message ? ` : ${esc(item.message)}` : ''}`;
    case 'roles_changed':
      return `Des rôles ont changé sur Discord : ${esc(item.message || '')}`;
    case 'event_review_reply':
      return `${b(item.by)} a répondu dans ta discussion.`;
    case 'event_review':
      return 'L’événement est terminé ! Donne-nous ton avis.';
    case 'race_official':
      return 'La course est devenue officielle : toutes les communautés peuvent s’y inscrire';
    case 'official_lookalike':
      return `${b(item.by)} a créé une course qui ressemble à l’officielle ${b(item.official)} : vérifie-la et rends-la officielle si besoin`;
    case 'community_ready':
      return `Ton espace ${b(item.eventName)} est prêt : ouvre-le pour l’installer`;
    case 'planning_unpublished':
      return item.reason ? `Pas publié à l’heure prévue : ${esc(item.reason)}` : 'Pas encore publié : les pilotes ne le voient pas';
    case 'race_reminder':
      return `Rappel : ta course commence dans moins de 24 h${item.crewName ? ` avec ton équipage ${crew}` : ''}${discordChannel(item) ? ' · ouvre le salon de l’équipage sur Discord' : ''}`;
    default:
      return 'Du nouveau sur une de tes courses';
  }
}

function startLabel(item: Row) {
  if (item.tbd) return 'horaire à définir';
  if (!item.startsAt) return '';
  return new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  }).format(new Date(item.startsAt));
}

function ago(seconds: number) {
  const minutes = Math.max(0, Math.round((Date.now() / 1000 - seconds) / 60));
  if (minutes < 1) return 'à l’instant';
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `il y a ${hours} h`;
  const days = Math.round(hours / 24);
  return `il y a ${days} j`;
}

// The reminder of a crew with its channel on Discord opens the channel (server/crew-discord.ts).
const discordChannel = (item: Row) =>
  item.kind === 'race_reminder' && /^https:\/\/discord\.com\/channels\/\d+\/\d+$/.test(item.channelUrl || '') ? item.channelUrl : '';

function link(item: Row) {
  // The bot in trouble: its setting, in the administration.
  if (item.kind === 'discord_error') return '/members#discord';
  if (item.kind === 'roles_changed') return '/members#acces';
  // The space just made: its address, or the page that says how to install it.
  if (item.kind === 'community_ready') return '/demande-communaute.html';
  if (!item.eventId || item.kind === 'race_deleted') return '';
  if (discordChannel(item)) return discordChannel(item);
  // A crew request opens the organisers' « Équipages » page on its start.
  if (item.kind === 'crew_request')
    return `/${item.game === 'iracing' ? 'iracing' : 'lmu'}/#equipages${item.departureId ? `=${item.departureId}` : ''}`;
  // A race of another community opens on its address.
  const site = /^https:\/\/[a-z0-9.-]+$/i.test(String(item.site?.url || '').replace(/\/$/, ''))
    ? String(item.site.url).replace(/\/$/, '')
    : '';
  if (item.kind === 'planning_unpublished') return `${site}/${item.game === 'iracing' ? 'iracing' : 'lmu'}/#planning`;
  return `${site}/${item.game === 'iracing' ? 'iracing' : 'lmu'}/#event=${item.eventId}${['event_review', 'event_review_reply'].includes(item.kind) ? '&view=reviews' : ''}`;
}

function itemMarkup(item: Row) {
  const where = [item.eventName, startLabel(item)].filter(Boolean).map(esc).join(' · ');
  const body = `<span class="notif-text">${sentence(item)}</span><span class="notif-meta">${where}</span><span class="notif-time">${ago(item.createdAt)}</span>`;
  const href = link(item),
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
    ? items.map(itemMarkup).join('')
    : '<p class="notif-empty">Rien de neuf pour l’instant. Tu seras prévenu ici quand un pilote s’inscrit sur ton départ, rejoint ou quitte ton équipage, ou quand une de tes courses change.</p>';
  if (lastListMarkup !== markup) {
    wrap.querySelector('.notif-list').innerHTML = markup;
    lastListMarkup = markup;
  }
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
  panel.hidden = !open;
  // Phones: the list spans the screen, just under the bell.
  if (open) panel.style.setProperty('--notif-top', `${Math.round(bell.getBoundingClientRect().bottom + 6)}px`);
  bell.setAttribute('aria-expanded', String(open));
  wrap.classList.toggle('is-open', open);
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
    <div class="notif-panel" role="menu" hidden><div class="notif-head">Notifications</div><div class="notif-list"></div></div>`;
  root.before(wrap);
  render();
  wrap.querySelector('.notif-bell').addEventListener('click', () => setOpen(wrap.querySelector('.notif-panel').hidden));
  wrap.querySelector('.notif-list').addEventListener('click', (event: Event) => {
    if (event.target!.closest('a')) setOpen(false);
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
