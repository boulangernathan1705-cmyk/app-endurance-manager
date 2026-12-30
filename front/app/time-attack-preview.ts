import {sitePicture} from '../app-site.ts';
import {helpContext} from '../context-help.ts';
import type {Row} from '../types.ts';
import {timeAttackTopic} from '../../shared/feedback-topics.ts';
import {topicReviewMarkup, mountTopicReviews, unsentMessage} from './event-review.ts';
// Monthly TDZ challenge. The old local preview is retained for isolated design fixtures only.
import {app, state, esc, notifyRender, can, api} from './core.ts';
import {confirmDialog, promptDialog} from './confirm-dialog.ts';
import {EVENT_SIMS, simCatalog} from '../../shared/catalog.ts';
import {trackFlag} from '../../shared/circuit-flags.ts';
import {parisMonth} from '../../shared/season.ts';
import {parisDay} from '../week-days.ts';
import {parseLap, lapLabel, rankLaps, formatLapInput, TIME_ATTACK_CATEGORIES} from '../../shared/time-attack.ts';
import {avatarUrl} from '../profile-avatar.ts';
import {roleTextStyle, initials} from '../discord-display-identity.ts';
import {showWindow} from './start-window.ts';
import {SIDE_LINES, sideHead, sideMore} from './my-races.ts';
import {previews, note, prepareFiles} from './time-attack-media.ts';

const sample = [80817, 80916, 81072, 81140, 82120, 82700, 83115, 83680, 83860, 84251, 84502, 84947].map((ms, i) => ({
  id: 'demo-' + i,
  name: 'Pilote ' + String(i + 1).padStart(2, '0'),
  ms
}));
const base = {
  month: parisMonth(),
  sim: 'ams2',
  car: 'Ultima GTR Race',
  circuit: 'Cadwell Park',
  dlc: false,
  description:
    'À vos tondeuses ! Ce mois-ci, on se retrouve sur un petit circuit qui ne pardonne pas. Le but ? Se faire plaisir et grappiller quelques dixièmes.',
  photo: ''
};
let archives = [{...base, month: '2026-09', photo: '', entries: sample}];
let liveSource: any,
  manageMonth = '',
  archiveCache = new Map(),
  archivePending = new Set(),
  saving = false;
let scope = '',
  combo: any,
  entries: any[] = [],
  view = 'current',
  archiveMonth = '2026-09',
  message = '',
  openForm = false,
  openManage = false,
  photoUrl = '';
function reset() {
  const key = String(state.community?.id || '') + ':' + String(state.user?.id || '') + ':' + Boolean(state.timeAttackLive);
  if (state.timeAttackLive) {
    if (key !== scope) {
      scope = key;
      liveSource = null;
      archiveCache = new Map();
      archivePending = new Set();
      view = 'current';
      openForm = false;
      openManage = false;
      message = '';
      manageMonth = '';
      archiveMonth = '';
    }
    if (liveSource !== state.timeAttackData) {
      liveSource = state.timeAttackData;
      combo = liveSource?.current || null;
      entries = liveSource?.entries || [];
      archives = liveSource?.archives || [];
      if (!archives.some(a => a.month === archiveMonth)) archiveMonth = archives[0]?.month || '';
    }
    return;
  }
  if (key === scope) return;
  archives = [{...base, month: '2026-09', photo: '', entries: sample}];
  scope = key;
  if (photoUrl) URL.revokeObjectURL(photoUrl);
  photoUrl = '';
  combo = {...base};
  entries = sample.map(item => ({...item}));
  view = 'current';
  archiveMonth = archives[0].month;
  message = '';
  openForm = false;
  openManage = false;
}
const sims = EVENT_SIMS.concat([
  {id: 'ac', name: 'Assetto Corsa', short: 'AC'},
  {id: 'acc', name: 'Assetto Corsa Competizione', short: 'ACC'},
  {id: 'other', name: 'Autre simulateur', short: 'Autre'}
]);
const simLabel = (id: string) => sims.find(sim => sim.id === id)?.name || id;
const monthLabel = (month: string) =>
  new Intl.DateTimeFormat('fr-FR', {month: 'long', year: 'numeric', timeZone: 'UTC'}).format(new Date(month + '-01T12:00:00Z'));
const monthDays = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};
const deadlineDays = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return Math.max(0, Date.UTC(y, m, 1) / 86400000 - parisDay(Date.now()));
};
function countdownLabel(month: string) {
  const remaining = deadlineDays(month);
  return month > parisMonth() ? 'À venir' : remaining === 0 ? 'Terminé' : remaining === 1 ? 'Dernier jour' : remaining + ' jours restants';
}
const gap = (ms: number) => (ms == null ? '—' : '+' + (ms / 1000).toFixed(3));
function logo() {
  // Only the TDZ identity, never the logo of the preview's current test community.
  const url =
    state.community?.slug === 'tdz' ? state.community.appearance?.logoUrl : state.communities?.find(item => item.slug === 'tdz')?.logoUrl;
  return url ? '<img class="ta-community-logo" src="' + esc(url) + '" alt="" width="36" height="36">' : '';
}
const mark =
  '<svg viewBox="0 0 100 100" fill="none" aria-hidden="true"><g stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><circle cx="50" cy="56" r="29"/><path d="M50 27V13M41 13h18M70 33l8-8M50 56l15-16M50 34v4M72 56h-4M50 78v-4M28 56h4"/></g><circle cx="50" cy="56" r="4" fill="currentColor"/><path d="M6 71h16M2 80h26M9 89h25" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>';
function academy() {
  return `<div class="ta-academy">${logo()}<span><b>TONDEUZ AGAZON</b> <small>Driver Academy</small></span></div>`;
}
function artwork() {
  return `<div class="ta-mark">${mark}<strong>TIME ATTACK</strong>${academy()}</div>`;
}
export function timeAttackHomeCard() {
  if (!state.timeAttackPreview || state.access !== 'member') return '';
  if (state.timeAttackLive) return liveHomeBox();
  reset();
  if (!combo)
    return `<a class="ta-home-card ta-hero tdz-event-artwork" href="#time-attack" aria-label="Voir le Time Attack du mois"><div class="ta-art" aria-hidden="true">${artwork()}</div><div class="ta-hero-copy"><h2>Time Attack</h2><p class="ta-car">${state.timeAttackData?.error ? 'Données momentanément indisponibles' : 'En attente du combo du mois'}</p><span class="ta-home-link">Voir le Time Attack →</span></div></a>`;
  return `<a class="ta-home-card ta-hero tdz-event-artwork sim-${esc(combo.sim)}" href="#time-attack" aria-label="Voir le Time Attack du mois"><div class="ta-art" aria-hidden="true">${artwork()}</div><div class="ta-hero-copy"><div class="ta-kicker"><span class="event-sim-badge sim-${esc(combo.sim)}">${esc(simLabel(combo.sim))}</span><span>${esc(monthLabel(combo.month))}</span></div><h2>${esc(combo.circuit)}</h2><p class="ta-car">${esc(combo.car)}</p><div class="ta-meta"><span>${entries.length} pilote${entries.length !== 1 ? 's' : ''}</span><span>${esc(countdownLabel(combo.month))}</span></div><span class="ta-home-link">Voir le Time Attack →</span></div></a>`;
}
const canManageTimeAttack = () => can('time_attack') || can('admin');
const globalCombo = () => combo;
function renderManage() {
  const live = state.timeAttackLive;
  const choices = [...(liveSource?.current ? [liveSource.current] : []), ...(liveSource?.upcoming || [])];
  const selected = choices.find(c => c.month === manageMonth) || (!manageMonth ? choices[0] : null);
  const combo = live
    ? selected || {
        month: manageMonth && manageMonth !== 'new' ? manageMonth : parisMonth(),
        sim: 'lmu',
        car: '',
        circuit: '',
        description: '',
        dlc: false,
        photo: ''
      }
    : globalCombo();
  return `<details class="ta-manage" ${openManage ? 'open' : ''}><summary>Préparer un combo <span>Organisateur${live ? '' : ' · aperçu'}</span></summary><form data-ta-form="manage" class="ta-fields">${live ? `<p class="ta-muted">Le combo devient actif au premier jour du mois. La voiture et le circuit sont verrouillés dès le premier chrono.</p>${choices.length ? `<label>Combo enregistré<select data-ta-manage-month><option value="new" ${manageMonth === 'new' ? 'selected' : ''}>Nouveau combo</option>${choices.map(c => `<option value="${esc(c.month)}" ${selected?.month === c.month ? 'selected' : ''}>${esc(monthLabel(c.month))}</option>`).join('')}</select></label>` : ''}` : '<p class="ta-muted">Essai local uniquement : aucune donnée n’est publiée.</p>'}<label>Mois<input type="month" name="month" required value="${esc(combo.month)}"></label><label>Simulateur<select name="sim">${sims.map(s => `<option value="${esc(s.id)}" ${s.id === combo.sim ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label><label>Voiture<input name="car" required maxlength="100" value="${esc(combo.car)}"></label><label>Circuit / tracé<input name="circuit" required maxlength="120" value="${esc(combo.circuit)}"></label><label class="ta-check"><input name="dlc" type="checkbox" ${combo.dlc ? 'checked' : ''}> DLC nécessaire</label><label>Petit mot (facultatif)<textarea name="description" maxlength="400" rows="2">${esc(combo.description)}</textarea></label><label>Photo facultative<input type="file" name="photo" accept="image/png,image/jpeg,image/webp"></label><div class="ta-actions"><button type="submit" class="primary-button">${live ? 'Enregistrer le combo' : 'Aperçu du combo'}</button>${combo.photo ? (live ? '<label class="ta-check"><input type="checkbox" name="removePhoto"> Retirer la photo à l’enregistrement</label>' : '<button type="button" data-ta-remove-photo class="secondary-button">Retirer la photo</button>') : ''}</div></form><details class="ta-discord"><summary>Annonce du 1er du mois · aperçu</summary><p><strong>🏁 Time Attack TDZ — ${esc(monthLabel(combo.month))}</strong></p><p>${esc(simLabel(combo.sim))} · ${esc(combo.car)} · ${esc(combo.circuit)}</p><p>À vos tondeuses ! Du 1er au ${monthDays(combo.month)}. Ajoute ton chrono sur Endurance Manager.</p><p class="ta-muted">Le salon textuel et l’envoi automatique ne sont pas encore reliés à Discord.</p></details></details>`;
}
function driverAvatar(row: Row) {
  const profile = row.id === 'self' ? {...state.user, ...row, id: state.user?.id} : row;
  const src = avatarUrl(profile, false),
    letters = initials(row.name);
  return (
    '<span class="ta-avatar" aria-hidden="true"><span>' +
    esc(letters) +
    '</span>' +
    (src ? '<img loading="lazy" decoding="async" src="' + esc(src) + '" alt="" referrerpolicy="no-referrer">' : '') +
    '</span>'
  );
}
// Failed avatar images reveal the initials underneath, without another request.
app.addEventListener(
  'error',
  (event: Event) => {
    if (event.target!.matches?.('.ta-avatar img')) event.target!.remove();
  },
  true
);
function renderTable(rows: Row[]) {
  return `<div class="ta-table" role="table" aria-label="Classement du mois"><div class="ta-line ta-table-head" role="row"><span role="columnheader">Pos.</span><span role="columnheader">Pilote</span><span role="columnheader">Chrono</span><span role="columnheader">Écart leader</span></div>${rows.map((r: Row) => `<div class="ta-line ${r.rank <= 3 ? 'ta-top-' + r.rank : ''} ${r.id === 'self' ? 'ta-own' : ''}" role="row"><span role="cell" class="ta-pos">${r.rank}</span><span role="cell" class="ta-name">${driverAvatar(r)}<span${roleTextStyle(r)}>${esc(r.name)}${r.id === 'self' ? ' <small>Moi</small>' : ''}</span></span><strong role="cell" class="ta-time">${lapLabel(r.ms)}</strong><span role="cell" class="ta-gap${r.rank === 1 ? ' ta-leader' : ''}">${r.rank === 1 ? 'Leader' : gap(r.gap)}</span></div>`).join('')}</div>`;
}
export function renderTimeAttack() {
  if (!state.timeAttackPreview) return false;
  if (state.timeAttackLive) return renderLiveTimeAttack();
  reset();
  state.page = 'time-attack';
  state.currentEventId = null;
  state.editingEvent = null;
  state.registrationOpen.clear();
  const historical = view === 'archive',
    self = entries.find((e: any) => e.id === 'self'),
    c = historical
      ? state.timeAttackLive
        ? archiveCache.get(archiveMonth)
        : archives.find(a => a.month === archiveMonth) || archives[0]
      : combo;
  if (state.timeAttackLive && !c) {
    if (historical && archiveMonth && !archiveCache.has(archiveMonth) && !message) void openArchive();
    app.innerHTML = `<section class="ta-page"><div class="page-head ta-heading"><h1 class="page-title">TIME ATTACK</h1>${helpContext('time-attack')}<div class="event-filter ta-tabs"><button class="event-filter-button" data-ta-view="current" aria-pressed="${!historical}">Défi du mois</button><button class="event-filter-button" data-ta-view="archive" aria-pressed="${historical}">Archives</button></div></div>
      ${historical && archives.length ? archivePicker() : ''}<article class="ta-hero tdz-event-artwork"><div class="ta-art" aria-hidden="true">${artwork()}</div><div class="ta-hero-copy"><h2>${historical ? (archives.length ? 'Chargement de l’archive…' : 'Aucune archive pour le moment') : 'Aucun combo publié ce mois-ci'}</h2><p>${esc(state.timeAttackData?.error || message || 'Les prochains défis seront annoncés ici.')}</p></div></article>${!historical && canManageTimeAttack() ? renderManage() : ''}</section>`;
    notifyRender();
    return true;
  }
  const rows = rankLaps(historical ? c.entries : entries);
  app.innerHTML = `<section class="ta-page"><div class="page-head ta-heading"><h1 class="page-title">TIME ATTACK</h1>${helpContext('time-attack')}<div class="event-filter ta-tabs" role="group" aria-label="Période"><button class="event-filter-button" type="button" data-ta-view="current" aria-pressed="${!historical}">Défi du mois</button><button class="event-filter-button" type="button" data-ta-view="archive" aria-pressed="${historical}">Archives</button></div></div>${state.timeAttackLive ? '' : '<p class="ta-preview-note">Aperçu dev · données d’exemple anonymisées · aucun chrono réel ni annonce Discord</p>'}${historical ? `<label class="ta-archive-picker">Mois archivé <select data-ta-archive>${archives.map(a => `<option value="${esc(a.month)}" ${a.month === archiveMonth ? 'selected' : ''}>${esc(monthLabel(a.month))}${a.circuit ? ' · ' + esc(a.circuit) : ''}</option>`).join('')}</select></label>` : ''}<div class="ta-layout"><div class="ta-main"><article class="ta-hero tdz-event-artwork sim-${esc(c.sim)} ${c.photo ? 'ta-has-photo' : ''}"><div class="ta-art" ${c.photo ? '' : 'aria-hidden="true"'}>${c.photo ? '<img class="ta-photo" src="' + esc(c.photo) + '" alt="Photo du combo">' : artwork()}</div><div class="ta-hero-copy">${c.photo ? academy() : ''}<div class="ta-kicker"><span class="event-sim-badge sim-${esc(c.sim)}">${esc(simLabel(c.sim))}</span><span>${esc(monthLabel(c.month))}</span></div><h2>${esc(c.circuit)}</h2><p class="ta-car">${esc(c.car)}</p><div class="ta-meta"><span>1er – ${monthDays(c.month)} ${esc(monthLabel(c.month).split(' ')[0])}</span><span>${c.dlc ? 'DLC nécessaire' : 'Sans DLC'}</span><span>${rows.length} pilote${rows.length !== 1 ? 's' : ''}</span></div>${historical ? '<div class="ta-deadline">Défi terminé · lecture seule</div>' : `<div class="ta-deadline"><strong>${esc(countdownLabel(c.month))}</strong><span>${esc(monthLabel(c.month))}</span></div>`}${c.description ? `<p class="ta-intro">${esc(c.description)}</p>` : ''}${historical ? '' : `<button type="button" class="primary-button ta-submit" data-ta-open aria-expanded="${openForm}">${openForm ? 'Fermer' : self ? 'Améliorer mon chrono' : 'Ajouter mon chrono'}</button>`}</div></article>${openForm && !historical ? `<form class="ta-entry" data-ta-form="lap"><label for="ta-lap">Ton meilleur tour <small>Chiffres uniquement · 121500 → 1:21.500</small></label><div class="ta-entry-row"><input id="ta-lap" name="lap" placeholder="1:21.500" inputmode="numeric" autocomplete="off" required value="${entries.find((e: any) => e.id === 'self') ? lapLabel(entries.find((e: any) => e.id === 'self').ms) : ''}"><button class="primary-button" type="submit">Enregistrer</button></div></form>` : ''}${message ? `<p class="ta-message" role="status">${esc(message)}</p>` : ''}<details class="ta-how"><summary>Comment participer ?</summary><p>Prends la voiture et le circuit du mois, roule quand tu veux, puis ajoute ton meilleur chrono. Tu peux l’améliorer autant de fois que tu le souhaites. Le tout dans la bonne humeur !</p></details></div><section class="ta-board"><div class="ta-board-head"><h2>${historical ? 'Classement de ' + esc(monthLabel(c.month)) : 'Classement du mois'}</h2><span class="ta-board-meta">${rows.length} pilotes</span></div>${rows.length ? renderTable(rows) : '<p class="ta-muted ta-empty">Pas encore de chrono. À toi de jouer !</p>'}</section></div>${canManageTimeAttack() && !historical ? renderManage() : ''}</section>`;
  notifyRender();
  return true;
}
function archivePicker() {
  return `<label class="ta-archive-picker">Mois archivé <select data-ta-archive>${archives.map(a => `<option value="${esc(a.month)}" ${a.month === archiveMonth ? 'selected' : ''}>${esc(monthLabel(a.month))}</option>`).join('')}</select></label>`;
}
async function openArchive() {
  if (!state.timeAttackLive || !archiveMonth || archiveCache.has(archiveMonth) || archivePending.has(archiveMonth)) return;
  const month = archiveMonth,
    ownScope = scope,
    pending = archivePending;
  pending.add(month);
  try {
    const result = await api('/api/time-attack?month=' + encodeURIComponent(month));
    if (scope !== ownScope) return;
    archiveCache.set(month, result);
  } catch (error) {
    if (scope === ownScope) message = error.message;
  } finally {
    pending.delete(month);
  }
  if (scope === ownScope && state.page === 'time-attack' && view === 'archive' && archiveMonth === month) renderTimeAttack();
}
app.addEventListener('click', (event: Event) => {
  if (state.timeAttackLive || state.page !== 'time-attack' || !state.timeAttackPreview) return;
  const target = event.target!.closest('[data-ta-view],[data-ta-open],[data-ta-remove-photo]');
  if (!target) return;
  if (target.hasAttribute('data-ta-view')) {
    view = target.dataset.taView;
    openForm = false;
    message = '';
    if (view === 'archive') void openArchive();
  } else if (target.hasAttribute('data-ta-open')) {
    openForm = !openForm;
    message = '';
  } else if (target.hasAttribute('data-ta-remove-photo')) {
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    photoUrl = '';
    combo.photo = '';
    openManage = true;
  }
  renderTimeAttack();
  if (openForm) {
    const field = app.querySelector('#ta-lap');
    field?.focus();
    field?.select();
  }
});
// Preserve the digit-relative caret when inserting/removing separators.
app.addEventListener('input', (event: Event) => {
  const field: any = event.target!;
  if (!field.matches?.('#ta-lap,[data-ta-lap],[data-ta-world-record]') || state.page !== 'time-attack') return;
  const before = field.value,
    caret = field.selectionStart ?? before.length;
  const left = before.slice(0, caret).replace(/[^0-9]/g, '').length;
  const formatted = formatLapInput(before);
  field.setCustomValidity('');
  if (formatted === before) return;
  field.value = formatted;
  let position = 0,
    seen = 0;
  while (position < formatted.length && seen < left) {
    if (/[0-9]/.test(formatted[position])) seen++;
    position++;
  }
  if (caret === before.length) position = formatted.length;
  field.setSelectionRange(position, position);
});
app.addEventListener('keydown', (event: KeyboardEvent) => {
  const field: any = event.target!;
  if (
    !field.matches?.('#ta-lap,[data-ta-lap],[data-ta-world-record]') ||
    state.page !== 'time-attack' ||
    field.selectionStart !== field.selectionEnd
  )
    return;
  const pos = field.selectionStart;
  if (event.key === 'Backspace' && pos > 0 && /[:.]/.test(field.value[pos - 1])) field.setSelectionRange(pos - 1, pos - 1);
  if (event.key === 'Delete' && /[:.]/.test(field.value[pos] || '')) field.setSelectionRange(pos + 1, pos + 1);
});
app.addEventListener('change', (event: Event) => {
  if (state.timeAttackLive || state.page !== 'time-attack') return;
  if (event.target!.matches?.('[data-ta-archive]')) {
    archiveMonth = event.target!.value;
    message = '';
    renderTimeAttack();
    void openArchive();
  } else if (state.timeAttackLive && event.target!.matches?.('[data-ta-manage-month]')) {
    manageMonth = event.target!.value;
    openManage = true;
    renderTimeAttack();
  }
});
app.addEventListener(
  'toggle',
  (event: Event) => {
    if (!state.timeAttackLive && event.target!.matches?.('.ta-manage')) openManage = event.target!.open;
  },
  true
);
app.addEventListener('submit', (event: Event) => {
  const form = event.target as HTMLFormElement;
  if (state.timeAttackLive || !form.matches?.('[data-ta-form]') || state.page !== 'time-attack' || !state.timeAttackPreview) return;
  event.preventDefault();
  const data = new FormData(form);
  if (form.dataset.taForm === 'lap') {
    const ms = parseLap(data.get('lap'));
    if (ms === null) {
      const field = form.elements.lap;
      field.setCustomValidity('Entre les minutes, les secondes (00 à 59) et les trois millièmes. Exemple : 121500.');
      field.reportValidity();
      return;
    }
    const old = entries.find((e: any) => e.id === 'self');
    if (old && old.ms <= ms) {
      message = 'Ton meilleur chrono est conservé !';
    } else {
      entries = entries.filter((e: any) => e.id !== 'self');
      entries.push({id: 'self', name: state.user?.name || 'Mon pilote', ms});
      message = old
        ? 'Chrono amélioré ! ' + lapLabel(ms) + ' (−' + ((old.ms - ms) / 1000).toFixed(3) + ' s)'
        : 'Chrono ajouté à l’aperçu !';
    }
    openForm = false;
  } else if (form.dataset.taForm === 'manage' && canManageTimeAttack()) {
    const month = String(data.get('month')),
      car = String(data.get('car')).trim(),
      circuit = String(data.get('circuit')).trim();
    if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month) || !car || !circuit) {
      message = 'Renseigne le mois, la voiture et le circuit.';
      renderTimeAttack();
      return;
    }
    const photo = data.get('photo');
    if (photo instanceof File && photo.size) {
      if (photo.size > 8 * 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(photo.type)) {
        message = 'Choisis une image PNG, JPG ou WebP de moins de 8 Mo.';
        renderTimeAttack();
        return;
      }
      if (photoUrl) URL.revokeObjectURL(photoUrl);
      photoUrl = URL.createObjectURL(photo);
    }
    combo = {
      month,
      sim: String(data.get('sim')),
      car,
      circuit,
      dlc: data.has('dlc'),
      description: String(data.get('description')).trim(),
      photo: photoUrl
    };
    entries = [];
    message = 'Aperçu du nouveau combo (non publié).';
    openManage = true;
  }
  renderTimeAttack();
});

/* Live challenges: each form and archive is scoped to the simulator. */
let liveScope = '',
  liveView = 'current',
  liveManage = 'new',
  liveArchive = '',
  liveFilter = '',
  liveMessage = '',
  liveLapOpen = '',
  liveModerate = '';
// Category shown for a challenge split into categories (challenge key → category).
let liveCategory = new Map<string, string>();
// Asked from the calendar window: the page opens on the lap field.
let lapFocus = false;
let liveArchives = new Map(),
  livePending = new Set(),
  liveSaving = false;
const keyOf = (c: Row) => c.month + '|' + c.sim;
const currentChallenges = () =>
  state.timeAttackData?.challenges ??
  (state.timeAttackData?.current ? [{...state.timeAttackData.current, entries: state.timeAttackData.entries || []}] : []);
const pictures = (c: Row): string[] => (c?.photos ?? (c?.photo ? [c.photo] : [])).map(sitePicture);
function liveReset() {
  const key = String(state.community?.id || '') + ':' + String(state.user?.id || '');
  if (key === liveScope) return;
  liveScope = key;
  liveView = 'current';
  liveManage = 'new';
  liveArchive = '';
  liveFilter = '';
  liveMessage = '';
  liveLapOpen = '';
  liveModerate = '';
  liveCategory = new Map();
  liveArchives = new Map();
  livePending = new Set();
}
const pilotCount = (n: number) => n + ' pilote' + (n !== 1 ? 's' : '');
// A challenge has one ranking, or one per category.
const categoriesOf = (c: Row): string[] => c.categories || [];
const boardOf = (c: Row, category = '') => rankLaps((c.entries || []).filter((r: Row) => (r.category || '') === category));
const ownCategories = (c: Row) =>
  (categoriesOf(c).length ? categoriesOf(c) : ['']).filter(category => boardOf(c, category).some(r => r.id === 'self'));
const shownCategory = (c: Row) => liveCategory.get(keyOf(c)) || ownCategories(c)[0] || categoriesOf(c)[0] || '';
const shownBoard = (c: Row) => boardOf(c, shownCategory(c));
const pilotsOf = (c: Row) => new Set((c.entries || []).map((r: Row) => r.name)).size;
// Podium of a challenge, with the viewer's own place: shown in the small window of the calendar.
function homeRow(label: string, r: Row, own = r.id === 'self') {
  return (
    '<li' +
    (own ? ' class="is-own"' : '') +
    '><b>' +
    esc(label) +
    '</b><span>' +
    esc(own ? 'Toi' : r.name) +
    '</span><strong>' +
    lapLabel(r.ms) +
    '</strong></li>'
  );
}
function homeBoard(c: Row) {
  if (!categoriesOf(c).length) {
    const rows = boardOf(c);
    return rows
      .filter((r, i) => i < 3 || r.id === 'self')
      .map(r => homeRow(String(r.rank), r))
      .join('');
  }
  // Split into categories: the best of each one, and the viewer's own place when it is another line.
  return categoriesOf(c)
    .flatMap(category => {
      const rows = boardOf(c, category),
        self = rows.find((r, i) => i > 0 && r.id === 'self');
      return [rows[0] ? homeRow(category, rows[0]) : '', self ? homeRow(category + ' P' + self.rank, self) : ''];
    })
    .join('');
}
// The viewer's best place, else how many drivers have a time.
function homePlace(c: Row) {
  const places = ownCategories(c).map(category => {
    const rows = boardOf(c, category);
    return {category, rank: rows.find(r => r.id === 'self')!.rank, total: rows.length};
  });
  const best = places.sort((a, b) => a.rank - b.rank)[0];
  if (!best) return `<small>${pilotsOf(c) ? pilotCount(pilotsOf(c)) : 'Aucun chrono'}</small>`;
  return `${best.category ? `<small>${esc(best.category)}</small> ` : ''}<b>P${best.rank}</b> <small>/ ${best.total}</small>`;
}
// Calendar (Nathan 2026-12-23): one line per challenge of the month; touching it opens a small window with the podium.
function liveHomeBox() {
  const active = currentChallenges();
  // No challenge this month: no box, the page stays in the menu.
  if (!active.length) return '';
  const lines = active
    .slice(0, SIDE_LINES)
    .map(
      (c: Row) =>
        `<li><button type="button" class="ta-home-row" style="${simStyle(c.sim)}" data-ta-window="${esc(keyOf(c))}"><span class="ta-home-name"><strong>${comboFlag(c)}${esc(displayComboLocation(c).circuit)}</strong><small>${esc(simShort(c.sim))} · ${esc(c.car)}</small></span><span class="ta-home-place">${homePlace(c)}</span></button></li>`
    )
    .join('');
  const left = countdownLabel(active[0].month).replace(' restants', '');
  return `<aside class="side-box ta-home-box">${sideHead(`Time Attack · ${esc(left)}`, `<a class="side-box-link" href="#time-attack">${sideMore(active.length)}</a>`)}<ul>${lines}</ul></aside>`;
}
function openHomeWindow(c: Row) {
  const src = simPoster(c.sim),
    board = homeBoard(c),
    {circuit, layout} = displayComboLocation(c),
    link = `href="#time-attack" data-ta-home="${esc(c.sim)}"`;
  showWindow(
    `${src ? `<img class="ta-window-poster" src="${esc(src)}" alt="Time Attack ${esc(simLabel(c.sim))}" width="1200" height="400">` : ''}
    <div class="ta-window-title${src ? '' : ' is-plain'}"><strong>${comboFlag(c)}${esc(circuit)}</strong><span>${esc([src ? '' : simShort(c.sim), layout, c.car].filter(Boolean).join(' · '))}</span><span>${esc(countdownLabel(c.month))}${pilotsOf(c) ? ' · ' + pilotCount(pilotsOf(c)) : ''}</span></div>
    ${board ? `<ol class="ta-home-board">${board}</ol>` : '<p class="ta-home-empty">Aucun chrono. Ouvre le bal !</p>'}
    <div class="start-window-actions"><a class="primary-button" ${link}>Voir le classement</a><a class="secondary-button" ${link} data-ta-home-lap="${esc(keyOf(c))}">Saisir un chrono</a></div>`,
    `Time Attack ${simLabel(c.sim)}`,
    'ta-window sim-' + c.sim
  );
}
// The window leads to the simulator's own page, with the lap form open when asked.
document.addEventListener('click', (event: Event) => {
  if (!state.timeAttackLive) return;
  const row = (event.target as any)?.closest?.('[data-ta-window]'),
    challenge = row && currentChallenges().find((c: Row) => keyOf(c) === row.dataset.taWindow);
  if (challenge) return openHomeWindow(challenge);
  const link = (event.target as any)?.closest?.('[data-ta-home]');
  if (!link) return;
  liveReset();
  liveView = simView(link.dataset.taHome);
  liveLapOpen = link.dataset.taHomeLap || '';
  lapFocus = Boolean(liveLapOpen);
});

// House pictograms: 2px stroke, sharp corners, drawn on a 24px grid (no extra asset or request).
const DISCORD_STATUS: Record<string, string> = {sent: 'Envoyée', sending: 'En cours ou à vérifier', error: 'Échec — vérifier Discord'};
const taIcons: Record<string, string> = {
  car: '<path d="M2.5 15.5H4.8m4.4 0h6m4.4 0h1.9v-2.1l-3.6-1.9-3.7-.4-2-2h-3.2l-1.8 2.3-4.5 1.3v2.8"/><path d="M2.5 9.5h3.5v3"/><circle cx="7" cy="15.6" r="2.2"/><circle cx="17.4" cy="15.6" r="2.2"/>',
  circuit:
    '<path d="M4.5 16.5c0-2.6 1.6-3.8 3.8-3.8h2.6c1.8 0 1.9-2.7 0-3.3L8.4 8.6C6.6 8 6.3 5.2 8.7 4.6l7.6-.1c2.5 0 3.7 1.8 3.2 4l-1.6 7.2c-.5 2.4-2 3.5-4.4 3.5H7c-1.6 0-2.5-1-2.5-2.7Z"/><path d="M12 17v4.5"/>',
  stage: '<path d="M7 22c0-3.5 6-3.5 6-7s-6-3.2-6-6.5"/><path d="M12 10.5 16 3.5l6 10"/><path d="m14.6 6 1.4 1.2L17.5 6"/>',
  layout: '<circle cx="5" cy="6" r="2"/><circle cx="19" cy="18" r="2"/><path d="M7 6h8.5a3.5 3.5 0 0 1 0 7h-7a3.5 3.5 0 0 0 0 7H17"/>',
  conditions:
    '<circle cx="8" cy="9" r="3"/><path d="M8 2.5V4M2.5 9H4M3.9 4.9l1 1M12.1 4.9l-1 1"/><path d="M9.5 20h9a3.5 3.5 0 0 0 0-7 5 5 0 0 0-9.4 1.4A2.8 2.8 0 0 0 9.5 20Z"/>',
  dlc: '<path d="m3 7.5 9-4.5 9 4.5v9L12 21l-9-4.5Z"/><path d="M3 7.5 12 12l9-4.5M12 12v9"/>',
  nodlc: '<path d="m3 7.5 9-4.5 9 4.5v9L12 21l-9-4.5Z"/><path d="m8 10 8 6m0-6-8 6"/>',
  wr: '<circle cx="12" cy="14" r="7"/><path d="M10 3h4M12 3v4M18.5 7.5l1.5-1.5"/><path d="m12 10.6 1 2.1 2.3.3-1.7 1.6.4 2.3-2-1.1-2 1.1.4-2.3-1.7-1.6 2.3-.3Z" fill="currentColor" stroke="none"/>',
  flag: '<path d="M5 22V3"/><path d="M5 4h14l-2.5 4L19 12H5"/><path d="M8.5 4h3v4h-3zM11.5 8h3v4h-3z" fill="currentColor" stroke="none"/>',
  people:
    '<circle cx="9" cy="8" r="3"/><path d="M3 20v-1.5A5.5 5.5 0 0 1 8.5 13h1a5.5 5.5 0 0 1 5.5 5.5V20"/><path d="M16 5a3 3 0 0 1 0 6m2 2.4a5 5 0 0 1 3 4.6V20"/>',
  note: '<path d="M4 4h16v12H9l-5 4Z"/><path d="M8 8h8M8 12h5"/>',
  photo: '<path d="M3 4h18v16H3Z"/><circle cx="8.5" cy="9" r="1.8"/><path d="m21 16-6-6L4 20"/>',
  archive: '<path d="M3 4h18v4H3zM5 8v12h14V8M10 12h4"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9m-4 4 3 3"/>'
};
// The pictogram names the information: its label is spoken, never printed.
const taIcon = (name: string, label = '') =>
  '<svg class="ta-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="miter" stroke-linecap="square" ' +
  (label ? 'role="img" aria-label="' + esc(label) + '"><title>' + esc(label) + '</title>' : 'aria-hidden="true" focusable="false">') +
  taIcons[name] +
  '</svg>';
const isRally = (sim: string) => sim === 'acrally';
const taLocationLabel = (sim: string) => (isRally(sim) ? 'Rallye' : 'Circuit');
const taLayoutLabel = (sim: string) => (isRally(sim) ? 'Spéciale' : 'Tracé');
const simShort = (sim: string) => sims.find(s => s.id === sim)?.short || simLabel(sim);
// Combo facts after the place name, in reading order; empty values are skipped.
function comboSpecs(c: Row, {conditions = false} = {}) {
  const {layout} = displayComboLocation(c);
  return [
    layout && ['layout', taLayoutLabel(c.sim), layout],
    ['car', 'Voiture', c.car],
    conditions && c.conditions && ['conditions', 'Conditions de roulage', c.conditions],
    [c.dlc ? 'dlc' : 'nodlc', 'DLC', c.dlc ? 'DLC nécessaire' : 'Sans DLC']
  ].filter(Boolean);
}
const specList = (items: string[][], cls = 'ta-specs') =>
  '<ul class="' +
  cls +
  '">' +
  items
    .map(([icon, label, value]) => '<li data-ta-detail="' + icon + '">' + taIcon(icon, label) + '<span>' + esc(value) + '</span></li>')
    .join('') +
  '</ul>';
const hasWorldRecord = (c: Row) => Number.isInteger(c.worldRecordMs) && c.worldRecordMs > 0;
const sameName = (a: Row, b: Row) =>
  String(a || '')
    .trim()
    .toLocaleLowerCase('fr') ===
  String(b || '')
    .trim()
    .toLocaleLowerCase('fr');
function worldRecordLine(c: Row) {
  if (!hasWorldRecord(c)) return '';
  return (
    '<p class="ta-wr-line">' +
    taIcon('wr', 'World Record') +
    '<strong>' +
    lapLabel(c.worldRecordMs) +
    '</strong>' +
    (c.worldRecordTdzDriver
      ? '<span class="ta-wr-driver">' + esc(c.worldRecordTdzDriver) + ' · Tondeuz</span>'
      : '<span>Record mondial</span>') +
    '</p>'
  );
}

function liveGallery(c: Row) {
  const photos = pictures(c);
  if (!photos.length) return '';
  return (
    '<details class="ta-gallery"><summary>' +
    taIcon('photo') +
    (photos.length === 1 ? 'Voir l’image' : 'Voir les images (' + photos.length + ')') +
    '</summary><div class="ta-gallery-grid">' +
    photos
      .map(
        (src: string, i: number) =>
          '<button type="button" class="ta-gallery-thumb" data-ta-image="' +
          esc(src) +
          '" aria-label="Agrandir l’image ' +
          (i + 1) +
          '"><img loading="lazy" decoding="async" src="' +
          esc(src) +
          '" alt="Capture ' +
          (i + 1) +
          '"></button>'
      )
      .join('') +
    '</div></details>'
  );
}
// Permanent streamer posters, independent of the uploaded monthly combo photos.
const posterSims = new Set(['lmu', 'iracing', 'ams2', 'ace', 'acrally', 'ac', 'acc']);
const simPoster = (sim: string) => (posterSims.has(sim) ? '/images/time-attack/' + sim + '-time-attack.webp' : '');
const simColors: Record<string, string> = {
  ams2: 'var(--em-kind-ams2)',
  acrally: 'var(--em-kind-acrally)',
  lmu: 'var(--em-kind-lmu)',
  iracing: 'var(--em-kind-iracing)',
  ace: 'var(--em-kind-ace)',
  ac: 'var(--em-kind-ac)',
  acc: 'var(--em-kind-acc)',
  other: 'var(--em-muted)'
};
const simStyle = (sim: string) => '--ta-sim:' + (simColors[sim] || 'var(--em-accent)');
const challengeId = (c: Row) => 'ta-challenge-' + c.month + '-' + c.sim;
// Read-only compatibility for legacy rally titles that explicitly name their stage.
function displayComboLocation(c: Row) {
  const circuit = c.circuit,
    layout = c.layout || '';
  if (!layout && isRally(c.sim)) {
    const match = String(circuit).match(/^(.+?)\s*\/\s*sp[ée]ciale?\s+(?:de\s+)?(.+)$/iu);
    if (match && match[1].trim() && match[2].trim()) return {circuit: match[1].trim(), layout: match[2].trim()};
  }
  return {circuit, layout};
}
const comboFlag = (c: Row) => (isRally(c.sim) ? '' : trackFlag(displayComboLocation(c).circuit));
// The driver just ahead: what it takes to gain one place.
function nextTarget(rows: Row[]) {
  const own = rows.findIndex((r: Row) => r.id === 'self');
  if (own < 1) return null;
  const ahead = rows
    .slice(0, own)
    .reverse()
    .find((r: Row) => r.ms < rows[own].ms);
  return ahead ? {name: ahead.name, gap: rows[own].ms - ahead.ms} : null;
}
const seconds = (ms: number) => (ms / 1000).toFixed(3);
function poster(c: Row, {over = true, hero = false, sheet = ''} = {}) {
  const src = simPoster(c.sim),
    {circuit} = displayComboLocation(c);
  return (
    '<div class="ta-poster' +
    (hero ? ' ta-poster-hero' : '') +
    (src ? '' : ' ta-poster-plain') +
    '">' +
    (src
      ? '<img class="ta-simulator-banner" src="' +
        esc(src) +
        '" alt="Time Attack ' +
        esc(simLabel(c.sim)) +
        '" width="1200" height="400" decoding="async">'
      : '<span class="ta-poster-sim">' + esc(simLabel(c.sim)) + '</span>') +
    (over
      ? '<div class="ta-poster-over"><h2 data-ta-detail="' +
        (isRally(c.sim) ? 'stage' : 'circuit') +
        '">' +
        taIcon(isRally(c.sim) ? 'stage' : 'circuit', taLocationLabel(c.sim)) +
        '<span>' +
        esc(circuit) +
        '</span></h2>' +
        specList(comboSpecs(c)) +
        '</div>'
      : '') +
    sheet +
    '</div>'
  );
}
// One shared standings row; simulator-specific themes are applied in CSS.
function standingRow(c: Row, r: Row, {full = false} = {}) {
  const wr = hasWorldRecord(c) && c.worldRecordTdzDriver && sameName(c.worldRecordTdzDriver, r.name),
    own = r.id === 'self';
  return (
    '<li class="ta-row' +
    (r.rank === 1 ? ' ta-row-first' : '') +
    (own ? ' ta-own' : '') +
    (wr ? ' ta-row-wr' : '') +
    '"><span class="ta-pos">' +
    r.rank +
    '</span>' +
    driverAvatar(r) +
    '<span class="ta-who"><span class="ta-driver"' +
    roleTextStyle(r) +
    '>' +
    esc(r.name) +
    (wr ? '<abbr class="ta-wr-tag" title="Détient le World Record">WR</abbr>' : '') +
    (own ? '<small class="ta-me-tag">Toi</small>' : '') +
    '</span></span><strong class="ta-time">' +
    lapLabel(r.ms) +
    '</strong>' +
    (full ? '<span class="ta-interval">' + (r.relative ? '+' + seconds(r.relative) : '') + '</span>' : '') +
    '<span class="ta-gap' +
    (r.rank === 1 ? ' ta-leader' : '') +
    '">' +
    (r.rank === 1 ? 'Meilleur' : gap(r.gap)) +
    '</span></li>'
  );
}
// Without a time yet, a ghost row shows where the viewer enters the standings.
const ghostRow = (full: any) =>
  '<li class="ta-row ta-ghost">' +
  '<span class="ta-pos">?</span>' +
  driverAvatar({id: 'self', name: state.user?.name || 'Toi'}) +
  '<span class="ta-who"><span class="ta-driver">Toi · pas encore de chrono</span></span><span class="ta-time">—</span>' +
  (full ? '<span class="ta-interval"></span>' : '') +
  '<span class="ta-gap"></span></li>';
function standings(c: Row, rows: Row[], {full = false, historical = false} = {}) {
  const self = rows.some((r: Row) => r.id === 'self');
  if (!rows.length)
    return (
      '<ol class="ta-rows' +
      (full ? ' ta-rows-full' : '') +
      '" aria-label="Classement">' +
      (historical ? '' : ghostRow(full)) +
      '</ol><p class="ta-empty">' +
      (historical ? 'Aucun chrono enregistré.' : 'Aucun chrono. Ouvre le bal !') +
      '</p>'
    );
  return (
    '<div class="ta-cols' +
    (full ? ' ta-cols-full' : '') +
    '" aria-hidden="true"><span>Pos</span><span></span><span>Pilote</span><span>Chrono</span>' +
    (full ? '<span class="ta-col-interval">Interv.</span>' : '') +
    '<span>Écart</span></div>' +
    '<ol class="ta-rows' +
    (full ? ' ta-rows-full' : '') +
    '" aria-label="Classement">' +
    rows.map((r: Row) => standingRow(c, r, {full})).join('') +
    (!self && !historical ? ghostRow(full) : '') +
    '</ol>'
  );
}
// Ranking shown (and category of the lap being entered) when a challenge is split into categories.
function categoryChoice(c: Row, counts = false) {
  if (!categoriesOf(c).length) return '';
  const shown = shownCategory(c);
  return (
    '<fieldset class="ta-seg" style="' +
    simStyle(c.sim) +
    '"><legend>Catégorie</legend>' +
    categoriesOf(c)
      .map(
        category =>
          '<button type="button" data-ta-category="' +
          esc(category) +
          '" data-key="' +
          esc(keyOf(c)) +
          '" aria-pressed="' +
          (category === shown) +
          '">' +
          esc(category) +
          (counts ? ' <small>' + boardOf(c, category).length + '</small>' : '') +
          '</button>'
      )
      .join('') +
    '</fieldset>'
  );
}
function lapForm(c: Row, {choice = false} = {}) {
  const active = currentChallenges(),
    rows = shownBoard(c),
    self = rows.find(r => r.id === 'self'),
    target = nextTarget(rows),
    key = keyOf(c);
  const hint =
    'Chiffres uniquement · 121500 → 1:21.500' +
    (self ? ' · ton record : ' + lapLabel(self.ms) : '') +
    (target ? ' · pour passer ' + target.name + ' : sous ' + lapLabel(self!.ms - target.gap) : '');
  return (
    '<form class="ta-entry" data-ta-live-form="lap" data-key="' +
    esc(key) +
    '" style="' +
    simStyle(c.sim) +
    '">' +
    (choice && active.length > 1
      ? '<fieldset class="ta-seg"><legend>Défi</legend>' +
        active
          .map(
            (item: Row) =>
              '<button type="button" style="' +
              simStyle(item.sim) +
              '" data-ta-lap-choice="' +
              esc(keyOf(item)) +
              '" aria-pressed="' +
              (keyOf(item) === key) +
              '">' +
              esc(simShort(item.sim)) +
              '</button>'
          )
          .join('') +
        '</fieldset>'
      : '') +
    categoryChoice(c) +
    '<label for="ta-lap">' +
    (isRally(c.sim) ? 'Ton meilleur chrono sur la spéciale' : 'Ton meilleur tour') +
    (choice && active.length > 1 ? '' : ' · ' + esc(simShort(c.sim))) +
    '</label><div class="ta-entry-row"><input id="ta-lap" data-ta-lap name="lap" placeholder="' +
    (self ? lapLabel(self.ms) : '1:21.500') +
    '" inputmode="numeric" autocomplete="off" required aria-describedby="ta-lap-hint"><button class="primary-button" type="submit">Enregistrer</button><button type="button" class="ta-text-button" data-ta-lap-close>Annuler</button></div><p class="ta-entry-hint" id="ta-lap-hint">' +
    esc(hint) +
    '</p></form>'
  );
}
// Recap tower: poster with the combo, WR, the ranking, then the way to the simulator page.
const RECAP_ROWS = 10;
function tower(c: Row, {historical = false} = {}) {
  const rows = shownBoard(c),
    // The recap keeps the first ten and the viewer; the simulator page and the archives show everyone.
    shown = historical ? rows : rows.filter((r, i) => i < RECAP_ROWS || r.id === 'self');
  return (
    '<section id="' +
    esc(challengeId(c)) +
    '" tabindex="-1" class="ta-tower ta-challenge sim-' +
    esc(c.sim) +
    '" style="' +
    simStyle(c.sim) +
    '" aria-label="Défi ' +
    esc(simLabel(c.sim)) +
    '">' +
    poster(c) +
    (historical ? '<p class="ta-archive-note">' + esc(monthLabel(c.month)) + ' · défi terminé, lecture seule</p>' : '') +
    worldRecordLine(c) +
    categoryChoice(c, true) +
    standings(c, shown, {historical}) +
    (historical
      ? liveGallery(c)
      : '<div class="ta-tower-foot"><button type="button" class="secondary-button" data-ta-live-view="sim:' +
        esc(c.sim) +
        '">' +
        (shown.length < rows.length ? 'Voir les ' + pilotCount(rows.length) : 'Voir le défi ' + esc(simShort(c.sim))) +
        ' →</button></div>') +
    '</section>'
  );
}
// Simulator page: poster, sticky combo sheet, full standings with interval and gap.
function simPage(c: Row) {
  const rows = shownBoard(c),
    self = rows.find(r => r.id === 'self'),
    target = nextTarget(rows),
    key = keyOf(c),
    open = liveLapOpen === key,
    {circuit} = displayComboLocation(c);
  const remaining = deadlineDays(c.month),
    period = 'Jusqu’au ' + monthDays(c.month) + ' ' + monthLabel(c.month).split(' ')[0] + (remaining ? ' · J-' + remaining : ' · terminé');
  const place = isRally(c.sim) ? 'stage' : 'circuit';
  // The combo sheet sits on the darkened right of the poster, as in the recap towers.
  const sheet =
    '<div class="ta-poster-over ta-sheet"><h2 data-ta-detail="' +
    place +
    '">' +
    // The flag says it is a circuit.
    (comboFlag(c) || taIcon(place, taLocationLabel(c.sim))) +
    '<span>' +
    esc(circuit) +
    '</span></h2>' +
    specList([...comboSpecs(c, {conditions: true}), ['flag', 'Période', period], ['people', 'Pilotes', pilotCount(pilotsOf(c))]]) +
    worldRecordLine(c) +
    '</div>';
  const extras =
    c.description || pictures(c).length || canManageTimeAttack()
      ? '<div class="ta-sim-extras">' +
        (c.description
          ? '<p class="ta-note" data-ta-detail="note">' +
            taIcon('note', 'Le mot de l’organisateur') +
            '<span>' +
            esc(c.description) +
            '</span></p>'
          : '') +
        liveGallery(c) +
        (canManageTimeAttack()
          ? '<button type="button" class="ta-text-button" data-ta-edit="' + esc(key) + '">Modifier ce défi</button>'
          : '') +
        '</div>'
      : '';
  const board =
    '<section class="ta-board"><div class="ta-board-head"><h2>Classement</h2><span class="ta-board-meta">' +
    pilotCount(rows.length) +
    '</span><span class="ta-mine">' +
    (self
      ? 'Toi <strong>P' + self.rank + '</strong>' + (target ? ' à ' + seconds(target.gap) + ' de ' + esc(target.name) : ' en tête')
      : 'Pas encore de chrono') +
    '</span><button type="button" class="primary-button ta-submit" data-ta-live-open="' +
    esc(key) +
    '" aria-expanded="' +
    open +
    '">' +
    (self ? 'Améliorer mon chrono' : 'Ajouter mon chrono') +
    '</button></div>' +
    (open ? lapForm(c) : categoryChoice(c, true)) +
    messageLine() +
    standings(c, rows, {full: true}) +
    '</section>';
  return (
    '<section id="' +
    esc(challengeId(c)) +
    '" tabindex="-1" class="ta-sim ta-challenge sim-' +
    esc(c.sim) +
    '" style="' +
    simStyle(c.sim) +
    '" aria-label="Défi ' +
    esc(simLabel(c.sim)) +
    '">' +
    poster(c, {over: false, hero: true, sheet}) +
    extras +
    board +
    topicReviewMarkup(timeAttackTopic(c)) +
    '</section>'
  );
}

const liveChoices = (): Row[] => [...currentChallenges(), ...(state.timeAttackData?.upcoming || [])];
const shiftMonth = (month: string, by: number) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};
const nextMonth = () => shiftMonth(parisMonth(), 1);
const monthName = (month: string) => monthLabel(month).split(' ')[0];
// « Refaire en… » : the first month after this challenge where its simulator is still free.
function againMonth(c: Row) {
  let month = shiftMonth(c.month, 1);
  while (liveChoices().some(other => other.sim === c.sim && other.month === month)) month = shiftMonth(month, 1);
  return month;
}
function moderation(c: Row) {
  return (
    '<div class="ta-moderation" tabindex="-1" aria-label="Chronos du défi">' +
    (c.entries || [])
      .filter((r: Row) => r.entryId)
      .map(
        (r: Row) =>
          '<div class="ta-moderation-row"><span>' +
          esc(r.name) +
          (r.category ? ' · ' + esc(r.category) : '') +
          ' · <strong>' +
          lapLabel(r.ms) +
          '</strong></span><button type="button" class="secondary-button" data-ta-correct="' +
          esc(r.entryId) +
          '" data-key="' +
          esc(keyOf(c)) +
          '">Corriger</button><button type="button" class="secondary-button" data-ta-delete-lap="' +
          esc(r.entryId) +
          '" data-key="' +
          esc(keyOf(c)) +
          '">Supprimer</button></div>'
      )
      .join('') +
    '</div>'
  );
}
// One line per challenge; its actions are in the « ⋯ » menu.
function organizerRow(c: Row) {
  const key = esc(keyOf(c)),
    laps = (c.entries || []).length,
    src = simPoster(c.sim);
  return (
    '<li class="ta-organizer-row" style="' +
    simStyle(c.sim) +
    '">' +
    (src
      ? '<img src="' + esc(src) + '" alt="' + esc(simLabel(c.sim)) + '" width="1200" height="400" loading="lazy" decoding="async">'
      : '<span class="ta-organizer-sim">' + esc(simShort(c.sim)) + '</span>') +
    '<div class="ta-organizer-combo"><strong>' +
    comboFlag(c) +
    esc(displayComboLocation(c).circuit) +
    '</strong><span>' +
    esc(simShort(c.sim) + ' · ' + c.car) +
    '</span></div><span class="ta-organizer-state">' +
    (c.month > parisMonth()
      ? 'Ouvre le 1er ' + esc(monthName(c.month))
      : laps
        ? laps + ' chrono' + (laps > 1 ? 's' : '')
        : 'Aucun chrono') +
    '</span><details class="ta-menu"><summary aria-label="Actions : ' +
    esc(simShort(c.sim) + ', ' + c.circuit) +
    '">⋯</summary><div><button type="button" data-ta-edit="' +
    key +
    '">Modifier</button>' +
    (laps ? '<button type="button" data-ta-moderate="' + key + '">Corriger un chrono</button>' : '') +
    '<button type="button" data-ta-again="' +
    key +
    '">Refaire en ' +
    esc(monthName(againMonth(c))) +
    '</button>' +
    (laps ? '' : '<button type="button" class="is-danger" data-ta-delete-combo="' + key + '">Supprimer</button>') +
    '</div></details>' +
    (liveModerate === keyOf(c) && laps ? moderation(c) : '') +
    '</li>'
  );
}
function liveManagement() {
  const choices = liveChoices(),
    settings = state.timeAttackData?.announcementSettings || {},
    log = state.timeAttackData?.announcementLog || [];
  const discordSettings =
    '<form class="ta-discord ta-settings" data-ta-live-form="settings"><h3>Annonces Discord</h3><p class="ta-muted">Le 1er du mois à partir de 8 h (heure de Paris), sans mention automatique. Aucun envoi en développement.</p><label class="form-label">Identifiant du salon textuel Discord<input name="channelId" inputmode="numeric" pattern="[0-9]{17,20}" value="' +
    esc(settings.channelId || '') +
    '" placeholder="Identifiant du salon"></label><label class="ta-check"><input type="checkbox" name="enabled" ' +
    (settings.enabled ? 'checked' : '') +
    '> Activer les annonces mensuelles</label><button type="submit" class="secondary-button">Enregistrer Discord</button>' +
    (log.length
      ? '<p class="ta-muted">' +
        log.map((r: Row) => esc(simLabel(r.sim)) + ' : ' + (DISCORD_STATUS[r.status] || 'À vérifier')).join(' · ') +
        '</p>'
      : '') +
    '</form>';
  // The current and the next month are always there, ready to be filled; the latest month comes first.
  const months = [...new Set([parisMonth(), nextMonth(), ...choices.map(c => c.month)])].sort().reverse();
  return (
    '<section class="ta-manage ta-organizer"><div class="ta-organizer-head"><h2>Gestion</h2><button type="button" class="primary-button" data-ta-create>+ Créer un Time Attack</button></div>' +
    months
      .map(month => {
        const list = choices.filter(c => c.month === month);
        return (
          '<section class="ta-organizer-month" data-month="' +
          esc(month) +
          '"><h3>' +
          esc(monthLabel(month)) +
          ' <small>' +
          (month === parisMonth() ? 'En cours' : list.length ? 'Programmé' : 'Rien de prévu') +
          '</small></h3>' +
          (list.length ? '<ul>' + list.map(organizerRow).join('') + '</ul>' : '') +
          (list.length < sims.length
            ? '<button type="button" class="ta-organizer-add" data-ta-create="' +
              esc(month) +
              '">+ Ajouter un défi en ' +
              esc(monthName(month)) +
              '</button>'
            : '') +
          '</section>'
        );
      })
      .join('') +
    discordSettings +
    '</section>'
  );
}
// Optional parts of a challenge: each one is a « + » button until it is used.
type Extra = {id: string; label: string; used: (c: Row) => boolean; body: (c: Row, lock: string) => string};
const EXTRAS: Extra[] = [
  {
    id: 'layout',
    label: 'Tracé',
    used: c => Boolean(c.layout),
    body: (c, lock) =>
      '<label class="form-label"><span data-ta-layout-label>Tracé</span><input name="layout" maxlength="120" value="' +
      esc(c.layout || '') +
      '" ' +
      lock +
      '></label>'
  },
  {
    id: 'categories',
    label: 'Catégories',
    used: c => categoriesOf(c).length > 0,
    body: (c, lock) =>
      '<fieldset class="ta-categories"><legend class="form-label">Un classement par catégorie</legend><div class="ta-chips">' +
      [...new Set(Object.values(TIME_ATTACK_CATEGORIES).flat())]
        .map(
          name =>
            '<label class="ta-chip"><input type="checkbox" name="category" value="' +
            esc(name) +
            '" ' +
            (categoriesOf(c).includes(name) ? 'checked ' : '') +
            (lock ? 'disabled' : '') +
            '><span>' +
            esc(name) +
            '</span></label>'
        )
        .join('') +
      '</div></fieldset>'
  },
  {
    id: 'record',
    label: 'Record',
    used: c => hasWorldRecord(c),
    body: c =>
      '<label class="form-label">Record du monde<input name="worldRecord" data-ta-world-record inputmode="numeric" autocomplete="off" placeholder="1:21.500" value="' +
      (c.worldRecordMs ? lapLabel(c.worldRecordMs) : '') +
      '"></label><label class="form-label">Détenu par une Tondeuz <small>(facultatif)</small><input name="worldRecordTdzDriver" maxlength="80" placeholder="Pseudo du pilote" value="' +
      esc(c.worldRecordTdzDriver || '') +
      '"></label>'
  },
  {
    id: 'notes',
    label: 'Consignes',
    used: c => Boolean(c.conditions || c.description),
    body: (c, lock) =>
      '<label class="form-label">Conditions de roulage<textarea name="conditions" maxlength="400" rows="2" placeholder="Météo, pneus, setup…" ' +
      lock +
      '>' +
      esc(c.conditions || '') +
      '</textarea></label><label class="form-label">Petit mot aux pilotes<textarea name="description" maxlength="400" rows="2" placeholder="Conseils…">' +
      esc(c.description || '') +
      '</textarea></label>'
  },
  {
    id: 'photos',
    label: 'Photos',
    used: c => pictures(c).length > 0,
    body: c =>
      '<div class="ta-media-fields"><label class="form-label">Photos du combo <small>(4 maximum)</small><input type="file" name="photos" multiple accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"></label><div class="ta-edit-gallery">' +
      pictures(c)
        .map(
          (src: string, i: number) =>
            '<label><img loading="lazy" src="' +
            esc(src) +
            '" alt="Image ' +
            (i + 1) +
            '"><span class="ta-check"><input type="checkbox" name="removePhoto" value="' +
            i +
            '"> Retirer</span></label>'
        )
        .join('') +
      '</div><div data-ta-preview="photos" class="ta-edit-gallery"></div></div>'
  },
  {
    id: 'announcement',
    label: 'Texte Discord',
    used: c => Boolean(c.announcement),
    body: c =>
      '<label class="form-label">Texte de l’annonce Discord<textarea name="announcement" maxlength="1000" rows="2" placeholder="À vos tondeuses !">' +
      esc(c.announcement || '') +
      '</textarea></label>'
  }
];
// One page: the poster fills in as the organiser types. `model` prefills a new challenge (« Refaire en… »).
function openComboWizard(selected: Row | null = null, model: Row = {}) {
  if (!canManageTimeAttack() || liveSaving) return;
  app.querySelector('[data-ta-wizard-overlay]')?.remove();
  liveManage = selected ? keyOf(selected) : 'new';
  const c: Row = selected || {sim: '', car: '', circuit: '', dlc: false, ...model, photos: [], photo: '', announcement: '', entries: []};
  const locked = Boolean(selected?.entries?.length),
    lock = locked ? 'readonly' : '';
  const discord = state.timeAttackData?.announcementSettings?.enabled;
  const extras = EXTRAS.filter(extra => extra.id !== 'announcement' || discord || extra.used(c));
  const overlay = document.createElement('section');
  overlay.className = 'form-sheet-overlay ta-wizard-overlay';
  overlay.dataset.taWizardOverlay = '';
  overlay.innerHTML =
    '<div class="registration-sheet form-sheet" role="dialog" aria-modal="true" aria-labelledby="ta-wizard-title"><div class="registration-workspace-head"><div class="registration-workspace-title"><h2 id="ta-wizard-title" tabindex="-1">' +
    (selected ? 'Modifier le Time Attack' : 'Nouveau Time Attack') +
    '</h2></div><span class="registration-workspace-actions"><button type="button" class="secondary-button registration-close-button" data-ta-wizard-close>Fermer</button></span></div><div class="form-sheet-body"><form class="form-panel event-creation solo-event-form ta-wizard ta-live" data-ta-live-form="manage"><p data-ta-live-note class="ta-message" role="status" hidden></p>' +
    '<div data-ta-poster aria-hidden="true"></div>' +
    (locked ? '<p class="creation-help">Des chronos sont déjà enregistrés : le combo ne peut plus être changé.</p>' : '') +
    (selected
      ? ''
      : '<fieldset class="sim-options"><legend class="form-label">Simulateur</legend><div class="sim-option-row">' +
        sims
          .map(
            s =>
              '<label class="sim-option sim-' +
              esc(s.id) +
              '"><input type="radio" name="sim" value="' +
              esc(s.id) +
              '" ' +
              (s.id === c.sim ? 'checked' : '') +
              '><span>' +
              esc(s.short || s.name) +
              '</span></label>'
          )
          .join('') +
        '</div></fieldset>') +
    '<div class="ta-wizard-grid">' +
    (selected
      ? ''
      : '<label class="form-label">Mois<input type="month" name="month" min="' +
        esc(parisMonth()) +
        '" required value="' +
        esc(c.month) +
        '"></label>') +
    '<label class="form-label"><span data-ta-location-label>Circuit</span><input name="circuit" required maxlength="120" list="ta-circuits" autocomplete="off" value="' +
    esc(c.circuit) +
    '" ' +
    lock +
    '></label><label class="form-label" data-ta-car>Voiture<input name="car" required maxlength="100" list="ta-cars" autocomplete="off" value="' +
    esc(c.car) +
    '" ' +
    lock +
    '></label><datalist id="ta-circuits"></datalist><datalist id="ta-cars"></datalist></div><label class="ta-check"><input name="dlc" type="checkbox" ' +
    (c.dlc ? 'checked' : '') +
    ' ' +
    (locked ? 'disabled' : '') +
    '> DLC nécessaire</label>' +
    extras
      .map(
        extra =>
          '<div class="ta-extra" data-ta-extra="' +
          extra.id +
          '" ' +
          (extra.used(c) ? '' : 'hidden') +
          '>' +
          extra.body(c, extra.id === 'layout' || extra.id === 'categories' || extra.id === 'notes' ? lock : '') +
          '</div>'
      )
      .join('') +
    '<div class="ta-chips" role="group" aria-label="Ajouter au défi">' +
    extras
      .map(
        extra =>
          '<button type="button" class="ta-chip-add" data-ta-add="' +
          extra.id +
          '" ' +
          (extra.used(c) || (locked && (extra.id === 'layout' || extra.id === 'categories')) ? 'data-used hidden' : '') +
          '>+ <span>' +
          extra.label +
          '</span></button>'
      )
      .join('') +
    '</div><div class="creation-actions registration-step-nav"><button type="submit" class="primary-button registration-next">' +
    (selected ? 'Enregistrer les modifications' : 'Créer le Time Attack') +
    '</button></div></form></div></div>';
  app.append(overlay);
  updateCombo(overlay.querySelector('form') as HTMLFormElement);
  overlay.querySelector('h2')!.focus({preventScroll: true});
}
function openExtra(form: HTMLFormElement, id: string) {
  const panel: any = form.querySelector('[data-ta-extra="' + id + '"]'),
    button: any = form.querySelector('[data-ta-add="' + id + '"]');
  panel.hidden = false;
  button.hidden = true;
  button.dataset.used = '';
  updateCombo(form);
  panel.querySelector('input,textarea')?.focus();
}
// Keeps the poster, the labels, the suggestions and the parts on offer in step with what is typed.
function updateCombo(form: HTMLFormElement) {
  const selected = liveChoices().find(c => keyOf(c) === liveManage),
    data = new FormData(form),
    sim = selected?.sim || String(data.get('sim') || ''),
    month = selected?.month || String(data.get('month') || '');
  const locked = Boolean(selected?.entries?.length),
    canSplit = Boolean(TIME_ATTACK_CATEGORIES[sim]);
  const find = (css: string): any => form.querySelector(css);
  // Categories exist on LMU only: another simulator hides them and forgets the choice.
  find('[data-ta-extra="categories"]').hidden = !canSplit || !('used' in find('[data-ta-add="categories"]').dataset);
  find('[data-ta-add="categories"]').hidden = !canSplit || 'used' in find('[data-ta-add="categories"]').dataset;
  if (!canSplit) form.querySelectorAll('[name=category]').forEach((box: any) => (box.checked = false));
  const split: string[] = locked
    ? categoriesOf(selected!)
    : [...form.querySelectorAll('[name=category]:checked')].map((box: any) => box.value);
  // Several categories: each pilot picks a car in theirs, and a single record means nothing.
  find('[data-ta-car]').hidden = split.length > 0;
  form.elements.car.disabled = split.length > 0;
  const record = find('[data-ta-add="record"]');
  record.hidden = split.length > 0 || 'used' in record.dataset;
  find('[data-ta-extra="record"]').hidden = split.length > 0 || !('used' in record.dataset);
  find('[data-ta-location-label]').textContent = taLocationLabel(sim);
  find('[data-ta-layout-label]').textContent = taLayoutLabel(sim);
  find('[data-ta-add="layout"] span').textContent = taLayoutLabel(sim);
  if (form.dataset.sim !== sim) {
    form.dataset.sim = sim;
    const catalog = simCatalog(sim),
      options = (values: string[]) => [...new Set(values)].map(value => '<option value="' + esc(value) + '"></option>').join('');
    find('#ta-circuits').innerHTML = catalog ? options(catalog.circuits.filter(item => !item.random).map(item => item.name)) : '';
    find('#ta-cars').innerHTML = catalog ? options(Object.values(catalog.cars).flat()) : '';
  }
  const draft = {
    sim,
    month,
    circuit: String(data.get('circuit') || '') || taLocationLabel(sim),
    layout: String(data.get('layout') || ''),
    car: split.length ? split.join(', ') : String(data.get('car') || '') || 'Voiture',
    dlc: locked ? selected!.dlc : data.has('dlc')
  };
  find('[data-ta-poster]').style.cssText = simStyle(sim);
  find('[data-ta-poster]').innerHTML = poster(sim ? draft : {...draft, sim: ''});
}
function closeComboWizard(overlay: HTMLElement) {
  if (!overlay || liveSaving) return;
  const key = liveManage;
  overlay.remove();
  liveManage = 'new';
  const opener: any = [...app.querySelectorAll('[data-ta-create],[data-ta-edit]')].find((el: any) =>
    key === 'new' ? el.hasAttribute('data-ta-create') : el.dataset.taEdit === key
  );
  // The edit button lives in a closed « ⋯ » menu: the focus goes back to the menu itself.
  (opener?.closest('.ta-menu')?.querySelector('summary') || opener)?.focus();
}
app.addEventListener('keydown', (e: any) => {
  const overlay = e.target.closest?.('[data-ta-wizard-overlay]');
  if (!overlay) {
    const menu = e.key === 'Escape' && e.target.closest?.('.ta-menu[open]');
    if (menu) {
      menu.open = false;
      menu.querySelector('summary').focus();
    }
    return;
  }
  if (e.key === 'Escape') {
    e.preventDefault();
    closeComboWizard(overlay);
  }
  if (e.key === 'Tab') {
    const fields = [...overlay.querySelectorAll('button,input,textarea,select,summary,[tabindex="0"]')].filter(
      el => !el.disabled && el.getClientRects().length
    );
    if (!fields.length) return;
    if (e.shiftKey && document.activeElement === fields[0]) {
      e.preventDefault();
      fields.at(-1).focus();
    } else if (!e.shiftKey && document.activeElement === fields.at(-1)) {
      e.preventDefault();
      fields[0].focus();
    }
  }
});
// Only one « ⋯ » menu at a time, closed by any click elsewhere.
document.addEventListener('click', (e: any) => {
  app.querySelectorAll('.ta-menu[open]').forEach((menu: any) => {
    if (!menu.contains(e.target) || e.target.closest('button')) menu.open = false;
  });
});
const simView = (sim: string) => 'sim:' + sim;
const isActiveView = () => liveView === 'current' || liveView.startsWith('sim:');
// Only the simulators of the month: no tab leading to an empty page.
function simulatorTabs(active: Row) {
  return active.map((c: Row) => [simView(c.sim), simShort(c.sim), c.sim]);
}
const messageLine = () => (liveMessage ? '<p class="ta-message" role="status">' + esc(liveMessage) + '</p>' : '');
// Recap form: preselect the challenge where the viewer is closest to gaining a place.
function suggestedChallenge(active: Row) {
  const scored = active.map((c: Row) => ({c, target: nextTarget(shownBoard(c))}));
  return (
    scored.filter((s: Row) => s.target).sort((a: Row, b: Row) => a.target.gap - b.target.gap)[0]?.c ||
    active.find((c: Row) => !(c.entries || []).some((r: Row) => r.id === 'self')) ||
    active[0]
  );
}
function ownStrip(active: Row) {
  const has = active.some((c: Row) => (c.entries || []).some((r: Row) => r.id === 'self'));
  // A challenge split into categories has one cell per category driven, or a single empty one.
  const cells = active
    .flatMap((c: Row) => (ownCategories(c).length ? ownCategories(c) : [shownCategory(c)]).map(category => ({c, category})))
    .map(({c, category}: {c: Row; category: string}) => {
      const rows = boardOf(c, category),
        self = rows.find(r => r.id === 'self'),
        target = nextTarget(rows);
      return (
        '<div class="ta-me-cell" style="' +
        simStyle(c.sim) +
        '"><small>' +
        esc(simShort(c.sim) + (self && category ? ' · ' + category : '')) +
        '</small><strong>' +
        (self ? 'P' + self.rank + '<em>' + lapLabel(self.ms) + '</em>' : '—<em>pas de chrono</em>') +
        '</strong><span>' +
        (target ? 'à ' + seconds(target.gap) + ' de ' + esc(target.name) : self ? 'en tête' : 'entre au classement') +
        '</span></div>'
      );
    })
    .join('');
  const open = active.some((c: Row) => keyOf(c) === liveLapOpen);
  return (
    '<section class="ta-me" aria-label="Ton mois">' +
    driverAvatar({id: 'self', name: state.user?.name || 'Toi'}) +
    '<div class="ta-me-cells">' +
    cells +
    '</div><button type="button" class="primary-button ta-submit" data-ta-live-open="recap" aria-expanded="' +
    open +
    '">＋ ' +
    (has ? 'Saisir un chrono' : 'Ajouter mon premier chrono') +
    '</button></section>' +
    (open
      ? lapForm(
          active.find((c: Row) => keyOf(c) === liveLapOpen),
          {choice: true}
        )
      : '') +
    messageLine()
  );
}
function lastChallenges(archives: any) {
  if (!archives.length) return '';
  return (
    '<section class="ta-last"><div class="ta-last-head"><h2>Derniers défis</h2><button type="button" class="ta-text-button" data-ta-live-view="archive">Toutes les archives →</button></div><ul>' +
    archives
      .slice(0, 3)
      .map(
        (c: Row) =>
          '<li style="' +
          simStyle(c.sim) +
          '"><button type="button" data-ta-open-archive="' +
          esc(keyOf(c)) +
          '"><strong>' +
          comboFlag(c) +
          esc(displayComboLocation(c).circuit || '') +
          '</strong><span>' +
          esc(monthLabel(c.month)) +
          ' · ' +
          esc(simShort(c.sim)) +
          (c.car ? ' · ' + esc(c.car) : '') +
          '</span></button></li>'
      )
      .join('') +
    '</ul></section>'
  );
}
function header(active: Row) {
  const month = active[0]?.month || parisMonth(),
    days = deadlineDays(month),
    laps = active.reduce((n: number, c: Row) => n + (c.entries || []).length, 0),
    pilots = state.timeAttackData?.summary?.pilots;
  const clock =
    active.length && isActiveView()
      ? '<div class="ta-clock"><div><strong>' +
        days +
        '</strong><span>' +
        (days === 1 ? 'dernier jour' : 'jours · fin le ' + monthDays(month)) +
        '</span></div>' +
        (Number.isInteger(pilots)
          ? '<div><strong data-ta-stat="pilots">' + pilots + '</strong><span>pilote' + (pilots !== 1 ? 's' : '') + '</span></div>'
          : '') +
        '<div><strong data-ta-stat="laps">' +
        laps +
        '</strong><span>chrono' +
        (laps !== 1 ? 's' : '') +
        '</span></div></div>'
      : '';
  return (
    '<div class="ta-head">' +
    logo() +
    '<h1>Time Attack<small>Tondeuz Agazon · Driver Academy · ' +
    esc(monthLabel(month)) +
    '</small></h1>' +
    clock +
    '</div>'
  );
}
function renderLiveTimeAttack() {
  liveReset();
  if (lapFocus) {
    lapFocus = false;
    // Two frames: the router first brings the new page into view.
    requestAnimationFrame(() => requestAnimationFrame(() => app.querySelector('[data-ta-lap]')?.focus()));
  }
  state.page = 'time-attack';
  state.currentEventId = null;
  state.editingEvent = null;
  state.registrationOpen.clear();
  if (liveView === 'manage' && !canManageTimeAttack()) liveView = 'current';
  const managing = liveView === 'manage',
    historical = liveView === 'archive',
    archives = state.timeAttackData?.archives || [],
    active = currentChallenges(),
    filtered = archives.filter((c: Row) => !liveFilter || c.sim === liveFilter);
  if (historical && !filtered.some((c: Row) => keyOf(c) === liveArchive)) liveArchive = filtered.length ? keyOf(filtered[0]) : '';
  if (liveLapOpen && !active.some((c: Row) => keyOf(c) === liveLapOpen)) liveLapOpen = '';
  const archived = liveArchives.get(liveArchive);
  const picker =
    historical && archives.length
      ? '<div class="ta-archive-controls"><label class="ta-archive-picker">Simulateur <select data-ta-live-filter><option value="">Tous</option>' +
        [...new Set<string>(archives.map((c: Row) => c.sim))]
          .map(s => '<option value="' + esc(s) + '" ' + (s === liveFilter ? 'selected' : '') + '>' + esc(simLabel(s)) + '</option>')
          .join('') +
        '</select></label><label class="ta-archive-picker">Défi archivé <select data-ta-live-archive>' +
        filtered
          .map(
            (c: Row) =>
              '<option value="' +
              esc(keyOf(c)) +
              '" ' +
              (keyOf(c) === liveArchive ? 'selected' : '') +
              '>' +
              esc(monthLabel(c.month) + ' · ' + simLabel(c.sim) + ' · ' + (c.circuit || '')) +
              '</option>'
          )
          .join('') +
        '</select></label></div>'
      : '';
  const empty = (title: string, text = '') =>
    '<div class="ta-empty-state"><h2>' + title + '</h2>' + (text ? '<p>' + text + '</p>' : '') + '</div>';
  let content;
  if (managing) content = liveManagement();
  else if (historical)
    content =
      '<section class="ta-tool-page"><h2 class="ta-tool-title">Archives</h2>' +
      picker +
      (archived
        ? tower(archived, {historical: true}) + topicReviewMarkup(timeAttackTopic(archived))
        : empty(
            filtered.length ? (liveMessage ? 'Archive indisponible' : 'Chargement de l’archive…') : 'Aucune archive pour le moment',
            filtered.length && liveMessage ? '<button type="button" class="secondary-button" data-ta-retry-archive>Réessayer</button>' : ''
          )) +
      '</section>';
  else if (liveView.startsWith('sim:')) {
    const sim = liveView.slice(4),
      challenge = active.find((c: Row) => c.sim === sim);
    content = challenge ? simPage(challenge) : empty(esc(simLabel(sim)), 'Aucun combo publié ce mois-ci pour ce simulateur.');
  } else
    content = active.length
      ? ownStrip(active) + '<div class="ta-towers">' + active.map((c: Row) => tower(c)).join('') + '</div>' + lastChallenges(archives)
      : empty('Aucun combo publié ce mois-ci', esc(state.timeAttackData?.error || 'Les prochains défis seront annoncés ici.')) +
        lastChallenges(archives);
  const tab = ([value, label, sim]: any[]) =>
    '<button type="button" class="ta-tab" data-ta-live-view="' +
    value +
    '" aria-pressed="' +
    (liveView === value) +
    '"' +
    (sim ? ' style="' + simStyle(sim) + '"' : '') +
    '>' +
    (sim ? '<i aria-hidden="true"></i>' : '') +
    esc(label) +
    '</button>';
  const tool = (value: unknown, icon: string, label: string) =>
    '<button type="button" class="ta-tool" data-ta-live-view="' +
    value +
    '" aria-pressed="' +
    (liveView === value) +
    '" aria-label="' +
    label +
    '">' +
    taIcon(icon) +
    '<span>' +
    label +
    '</span></button>';
  const tabs =
    '<nav class="ta-tabs" aria-label="Time Attack">' +
    [['current', 'Récapitulatif'], ...simulatorTabs(active)].map(tab).join('') +
    '<span class="ta-tabs-gap"></span>' +
    tool('archive', 'archive', 'Archives') +
    (canManageTimeAttack() ? tool('manage', 'key', 'Gestion') : '') +
    '</nav>';
  app.innerHTML =
    '<section id="ta-top" tabindex="-1" class="ta-page ta-live ' +
    (liveView.startsWith('sim:') ? 'ta-sim-page' : historical ? 'ta-archive-page' : managing ? 'ta-manage-page' : 'ta-recap-page') +
    '">' +
    helpContext('time-attack') +
    header(active) +
    tabs +
    (liveView.startsWith('sim:') || (liveView === 'current' && active.length) ? '' : messageLine()) +
    content +
    '<dialog class="ta-image-dialog"><form method="dialog"><button type="submit" class="secondary-button" data-ta-close-image aria-label="Fermer">Fermer ×</button></form><img alt="Capture du combo agrandie"></dialog></section>';
  mountTopicReviews(app);
  notifyRender();
  if (historical && liveArchive && !archived && !liveMessage) void loadLiveArchive();
  return true;
}
async function loadLiveArchive() {
  const key = liveArchive,
    own = liveScope,
    pending = livePending;
  if (!key || liveArchives.has(key) || pending.has(key)) return;
  pending.add(key);
  const [month, sim] = key.split('|');
  try {
    const c = await api('/api/time-attack?month=' + encodeURIComponent(month) + '&sim=' + encodeURIComponent(sim));
    if (own === liveScope) liveArchives.set(key, c);
  } catch (e) {
    if (own === liveScope && liveArchive === key) liveMessage = e.message;
  } finally {
    pending.delete(key);
    if (own === liveScope && state.page === 'time-attack' && liveView === 'archive' && liveArchive === key) renderLiveTimeAttack();
  }
}
async function moderate(button: HTMLElement) {
  if (liveSaving || !canManageTimeAttack()) return;
  const deletingCombo = button.hasAttribute('data-ta-delete-combo');
  const c = liveChoices().find(c => keyOf(c) === (deletingCombo ? button.dataset.taDeleteCombo : button.dataset.key));
  if (!c) return;
  const payload: Row = {month: c.month, sim: c.sim, version: c.version};
  let method = 'DELETE',
    path = '/api/time-attack/combo';
  if (deletingCombo) {
    if (!(await confirmDialog('Supprimer ce défi ?', 'Ce défi sans chrono sera supprimé définitivement.', 'Supprimer'))) return;
  } else {
    const entry = (c.entries || []).find((r: Row) => r.entryId === (button.dataset.taCorrect || button.dataset.taDeleteLap));
    if (!entry) return;
    path = '/api/time-attack/lap';
    Object.assign(payload, {entryId: entry.entryId, expectedMs: entry.ms});
    if (button.hasAttribute('data-ta-correct')) {
      const value = await promptDialog(`Corriger le chrono de ${entry.name}`, 'Format attendu : 1:21.500', lapLabel(entry.ms), 'Valider', {
        placeholder: '1:21.500'
      });
      if (value === null) return;
      const ms = parseLap(formatLapInput(value));
      if (ms === null) {
        liveMessage = 'Chrono invalide. Exemple : 1:21.500.';
        renderLiveTimeAttack();
        return;
      }
      if (
        !(await confirmDialog(`Confirmer la correction de ${entry.name} ?`, `Nouveau chrono : ${lapLabel(ms)}.`, 'Confirmer', {
          danger: false
        }))
      )
        return;
      payload.ms = ms;
      method = 'PUT';
    } else if (!(await confirmDialog(`Supprimer le chrono de ${entry.name} ?`, '', 'Supprimer'))) return;
  }
  liveSaving = true;
  button.disabled = true;
  const own = liveScope;
  try {
    const result = await api(path, method, payload);
    if (own !== liveScope) return;
    state.timeAttackData = result;
    liveMessage = deletingCombo ? 'Défi supprimé.' : method === 'PUT' ? 'Chrono corrigé.' : 'Chrono supprimé.';
  } catch (error) {
    if (own === liveScope) liveMessage = error.message;
  } finally {
    liveSaving = false;
    button.disabled = false;
    if (own === liveScope && state.page === 'time-attack') renderLiveTimeAttack();
  }
}
app.addEventListener('click', (e: any) => {
  if (!state.timeAttackLive || state.page !== 'time-attack') return;
  const moderationButton = e.target.closest('[data-ta-delete-combo],[data-ta-correct],[data-ta-delete-lap]');
  if (moderationButton) {
    void moderate(moderationButton);
    return;
  }
  const wizard = e.target.closest(
    '[data-ta-create],[data-ta-edit],[data-ta-again],[data-ta-moderate],[data-ta-add],[data-ta-wizard-close]'
  );
  if (wizard) {
    if (wizard.hasAttribute('data-ta-create')) openComboWizard(null, {month: wizard.dataset.taCreate || nextMonth()});
    else if (wizard.hasAttribute('data-ta-again')) {
      const model = liveChoices().find(c => keyOf(c) === wizard.dataset.taAgain);
      if (model) openComboWizard(null, {...model, month: againMonth(model)});
    } else if (wizard.hasAttribute('data-ta-moderate')) {
      liveModerate = wizard.dataset.taModerate;
      renderLiveTimeAttack();
      app.querySelector('.ta-moderation')?.focus();
    } else if (wizard.hasAttribute('data-ta-add')) openExtra(wizard.closest('form'), wizard.dataset.taAdd);
    else if (wizard.hasAttribute('data-ta-edit')) {
      const selected = liveChoices().find(c => keyOf(c) === wizard.dataset.taEdit);
      if (selected) openComboWizard(selected);
    } else if (!liveSaving) {
      closeComboWizard(wizard.closest('[data-ta-wizard-overlay]'));
    }
    return;
  }
  const retry = e.target.closest('[data-ta-retry-archive]');
  if (retry) {
    liveMessage = '';
    renderLiveTimeAttack();
    return;
  }
  const t = e.target.closest(
    '[data-ta-live-view],[data-ta-live-open],[data-ta-lap-choice],[data-ta-category],[data-ta-lap-close],[data-ta-open-archive],[data-ta-image],[data-ta-close-image]'
  );
  if (!t) return;
  if (t.hasAttribute('data-ta-image')) {
    const dialog = app.querySelector('.ta-image-dialog');
    dialog.querySelector('img').src = t.dataset.taImage;
    dialog.showModal();
    return;
  }
  if (t.hasAttribute('data-ta-close-image')) return; // The dialog form closes it natively.
  const opener = liveLapOpen;
  if (t.hasAttribute('data-ta-live-view') || t.hasAttribute('data-ta-open-archive')) {
    if (t.hasAttribute('data-ta-open-archive')) {
      liveView = 'archive';
      liveFilter = '';
      liveArchive = t.dataset.taOpenArchive;
    } else liveView = t.dataset.taLiveView;
    liveLapOpen = '';
    liveModerate = '';
    liveMessage = '';
  } else if (t.hasAttribute('data-ta-category')) {
    const inForm = Boolean(t.closest('form')),
      section = t.closest('.ta-challenge')?.id;
    liveCategory.set(t.dataset.key, t.dataset.taCategory);
    renderLiveTimeAttack();
    if (inForm) app.querySelector('[data-ta-lap]')?.focus();
    else app.querySelector('#' + CSS.escape(section || '') + ' [data-ta-category][aria-pressed=true]')?.focus({preventScroll: true});
    return;
  } else if (t.hasAttribute('data-ta-lap-choice')) liveLapOpen = t.dataset.taLapChoice;
  else if (t.hasAttribute('data-ta-lap-close')) liveLapOpen = '';
  else {
    const key = t.dataset.taLiveOpen;
    liveMessage = '';
    liveLapOpen = key === 'recap' ? (liveLapOpen ? '' : keyOf(suggestedChallenge(currentChallenges()))) : liveLapOpen === key ? '' : key;
  }
  renderLiveTimeAttack();
  if (t.matches('[data-ta-live-view],[data-ta-open-archive]')) {
    if (!t.closest('.ta-tabs')) app.querySelector('#ta-top')?.scrollIntoView({block: 'start'});
    app.querySelector('.ta-tabs [aria-pressed=true]')?.focus({preventScroll: true});
  } else if (liveLapOpen) app.querySelector('[data-ta-lap]')?.focus();
  else if (opener) app.querySelector('[data-ta-live-open][aria-expanded]')?.focus();
});
app.addEventListener('change', (e: any) => {
  if (!state.timeAttackLive || state.page !== 'time-attack') return;
  const t = e.target;
  if (t.matches('[data-ta-live-archive]')) {
    liveArchive = t.value;
    liveMessage = '';
    renderLiveTimeAttack();
  } else if (t.matches('[data-ta-live-filter]')) {
    liveFilter = t.value;
    liveMessage = '';
    renderLiveTimeAttack();
  } else if (t.matches('[data-ta-live-form="manage"] input[type="file"]')) void prepareFiles(t).catch(() => {});
  else if (t.closest('.ta-wizard')) updateCombo(t.form);
});
app.addEventListener('input', (e: any) => {
  if (e.target.closest?.('.ta-wizard')) updateCombo(e.target.form);
});
app.addEventListener('submit', async (e: any) => {
  const form = e.target;
  if (!state.timeAttackLive || state.page !== 'time-attack' || !form.matches?.('[data-ta-live-form]')) return;
  e.preventDefault();
  if (liveSaving) return;
  liveSaving = true;
  const own = liveScope,
    button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  const data = new FormData(form);
  note(form, '');
  try {
    let result;
    if (form.dataset.taLiveForm === 'lap') {
      const c = currentChallenges().find((c: Row) => keyOf(c) === form.dataset.key),
        ms = parseLap(data.get('lap'));
      if (ms === null) {
        form.elements.lap.setCustomValidity('Entre les minutes, les secondes (00 à 59) et les trois millièmes.');
        form.elements.lap.reportValidity();
        return;
      }
      if (!c) throw Error('Aucun combo actif.');
      const category = shownCategory(c);
      result = await api('/api/time-attack/lap', 'POST', {
        month: c.month,
        sim: c.sim,
        version: c.version,
        ...(c.sportVersion === undefined ? {} : {sportVersion: c.sportVersion}),
        ...(category ? {category} : {}),
        ms
      });
      if (own !== liveScope) return;
      liveLapOpen = '';
      if (category) liveCategory.set(keyOf(c), category);
      const old = boardOf(c, category).find(r => r.id === 'self')?.ms;
      liveMessage =
        old === undefined
          ? 'Ton premier chrono est enregistré.'
          : ms < old
            ? 'Chrono amélioré de ' + ((old - ms) / 1000).toFixed(3) + ' s !'
            : 'Ton meilleur chrono est conservé.';
    } else if (form.dataset.taLiveForm === 'settings' && canManageTimeAttack()) {
      result = await api('/api/time-attack/settings', 'PUT', {
        channelId: String(data.get('channelId') || ''),
        enabled: data.has('enabled')
      });
      if (own !== liveScope) return;
      liveMessage = 'Réglages Discord enregistrés.';
    } else if (canManageTimeAttack()) {
      const selected = [...currentChallenges(), ...(state.timeAttackData?.upcoming || [])].find(c => keyOf(c) === liveManage),
        month = selected?.month || String(data.get('month')),
        sim = selected?.sim || String(data.get('sim') || ''),
        split = data.getAll('category').map(String);
      if (!sim) throw Error('Choisis un simulateur.');
      if (!selected && liveChoices().some(c => c.month === month && c.sim === sim))
        throw Error('Un défi existe déjà pour ce simulateur ce mois-là.');
      if (split.length === 1) throw Error('Choisis au moins deux catégories, ou aucune.');
      const categories = selected?.entries?.length ? categoriesOf(selected) : split;
      const keep = pictures(selected)
        .map((_: unknown, i: number) => i)
        .filter((i: number) => !data.getAll('removePhoto').includes(String(i)));
      const fileInput = form.elements.photos;
      const newFiles = Array.from(fileInput.files || []);
      if (keep.length + newFiles.length > 4) throw Error('Quatre images maximum. Retire une image avant d’en ajouter une autre.');
      const added = newFiles.length ? await (previews.get(fileInput) || prepareFiles(fileInput)) : [];
      const record = categories.length ? '' : String(data.get('worldRecord') || '');
      const worldRecordMs = record ? parseLap(record) : null;
      if (record && worldRecordMs === null) {
        form.elements.worldRecord.setCustomValidity('Chrono invalide. Exemple : 1:21.500.');
        form.elements.worldRecord.reportValidity();
        return;
      }
      const payload: Row = {
        month,
        sim,
        worldRecordMs,
        worldRecordTdzDriver: worldRecordMs === null ? '' : String(data.get('worldRecordTdzDriver') || '').trim(),
        car: categories.length ? categories.join(', ') : String(data.get('car')),
        circuit: String(data.get('circuit')),
        layout: String(data.get('layout') || ''),
        categories,
        dlc: selected?.entries?.length ? selected.dlc : data.has('dlc'),
        description: String(data.get('description')),
        conditions: String(data.get('conditions') || ''),
        announcement: String(data.get('announcement') || ''),
        photos: [...keep, ...added],
        ...(selected ? {version: selected.version} : {create: true})
      };
      if (own !== liveScope) return;
      result = await api('/api/time-attack/combo', 'PUT', payload);
      if (own !== liveScope) return;
      liveManage = 'new';
      if (month === parisMonth()) liveView = 'current';
      liveMessage = selected ? 'Modifications enregistrées.' : 'Time Attack créé.';
    }
    if (result) {
      state.timeAttackData = result;
      if (state.page === 'time-attack') renderLiveTimeAttack();
    }
  } catch (error) {
    if (own === liveScope && state.page === 'time-attack') {
      note(form, error.message);
      if (form.matches('.ta-wizard')) form.closest('.form-sheet-body')?.scrollTo({top: 0});
    }
  } finally {
    liveSaving = false;
    button.disabled = false;
  }
});

// Refresh only visible, idle challenge pages; never discard an open entry, wizard or gallery.
let refreshingTimeAttack = false;
async function refreshTimeAttack() {
  if (
    refreshingTimeAttack ||
    liveSaving ||
    !state.timeAttackLive ||
    state.page !== 'time-attack' ||
    !isActiveView() ||
    liveLapOpen ||
    document.visibilityState === 'hidden' ||
    app.querySelector('[data-ta-wizard-overlay],dialog[open],.ta-gallery[open],' + unsentMessage)
  )
    return;
  const own = liveScope,
    source = state.timeAttackData;
  refreshingTimeAttack = true;
  try {
    const raw = await api('/api/time-attack' + (source?.month ? '?active=1&knownMonth=' + encodeURIComponent(source.month) : ''));
    const {activeOnly, ...fresh} = raw;
    const result = activeOnly ? {...source, ...fresh} : raw;
    if (
      own !== liveScope ||
      source !== state.timeAttackData ||
      liveSaving ||
      liveLapOpen ||
      !isActiveView() ||
      state.page !== 'time-attack' ||
      app.querySelector('dialog[open],.ta-gallery[open],' + unsentMessage)
    )
      return;
    if (JSON.stringify(result) !== JSON.stringify(source)) {
      state.timeAttackData = result;
      renderLiveTimeAttack();
    }
  } catch {
    /* Keep last confirmed standings on transient network failures. */
  } finally {
    refreshingTimeAttack = false;
  }
}
// Manual entry: refresh on opening the page or returning to the visible tab, not on a timer.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void refreshTimeAttack();
});

window.addEventListener('hashchange', () => setTimeout(() => void refreshTimeAttack(), 0));
