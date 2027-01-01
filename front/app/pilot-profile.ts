import type {CommunityBadge, Row} from '../types.ts';
import {app, state, api, esc, logo, carLabel, communityTag, notifyRender, showError} from './core.ts';
import {shortDateLabel, timeLabel} from '../dates.ts';
import {initials, roleTextStyle} from '../discord-display-identity.ts';
import {trackFlag} from '../../shared/circuit-flags.ts';
import {SIMS} from '../../shared/catalog.ts';
import {durationLabel} from '../../shared/duration.ts';
import {
  PILOT_BIO_MAX,
  PILOT_CHANNEL_MAX,
  PILOT_SIMULATORS,
  PILOT_SLOTS,
  carPrefKey,
  categoriesForSim,
  channelPlatformLabel,
  selectableCarsFor,
  validateChannelUrl,
  type PilotProfileData,
  type PilotSimulator,
  type PilotSlotId
} from '../../shared/pilot-profile.ts';

interface PilotIdentityDto {
  participantId: string | null;
  name: string;
  avatarUrl?: string;
  roleColor?: string;
  isOwn: boolean;
  canEdit: boolean;
  communities: CommunityBadge[];
}

interface PilotRaceDto {
  eventId: string;
  name: string;
  sim: string;
  format: string;
  circuit: string;
  startsAt: number;
  time: string;
  durationMinutes: number;
  categories: string[];
  crewName: string;
  official: boolean;
  community: CommunityBadge | null;
  path: string;
}

interface PilotResponseDto {
  pilot: PilotIdentityDto;
  profile: PilotProfileData;
  upcomingRaces: PilotRaceDto[];
}

const SAFE_AVATAR_RE = /^https:\/\/cdn\.discordapp\.com\/avatars\/\d{15,22}\/(?:a_)?[a-f0-9]{32}\.png\?size=128$/i;

let currentData: PilotResponseDto | null = null;
let editing = false;
let draft: PilotProfileData | null = null;
let flashMessage = '';
let formError = '';
let saving = false;
let listenersBound = false;

function cloneProfile(profile: PilotProfileData): PilotProfileData {
  return {
    simulators: [...profile.simulators],
    preferredCategories: [...profile.preferredCategories],
    preferredCars: {...profile.preferredCars},
    usualSlots: [...profile.usualSlots],
    bio: profile.bio,
    channelUrl: profile.channelUrl
  };
}

function safeAvatar(url?: string): string {
  return typeof url === 'string' && SAFE_AVATAR_RE.test(url) ? url : '';
}

function simLabel(id: string): string {
  return SIMS.find(item => item.id === id)?.name || id.toUpperCase();
}

function simShortLabel(id: string): string {
  return SIMS.find(item => item.id === id)?.short || id.toUpperCase();
}

function simClass(id: string): string {
  return id === 'iracing' ? 'is-iracing' : id === 'lmu' ? 'is-lmu' : 'is-other';
}

function formatChannelDisplay(url: string): string {
  try {
    const parsed = new URL(url);
    return (parsed.hostname.replace(/^www\./, '') + parsed.pathname).replace(/\/$/, '');
  } catch {
    return url;
  }
}

function activeEditSims(data: PilotProfileData): PilotSimulator[] {
  return data.simulators.length ? data.simulators : ['lmu', 'iracing'];
}

function simsForCategory(category: string, profile: PilotProfileData): PilotSimulator[] {
  const candidates = profile.simulators.length ? profile.simulators : (['lmu', 'iracing'] as PilotSimulator[]);
  const matched = candidates.filter(sim => categoriesForSim(sim).includes(category));
  return matched.length ? matched : (['lmu', 'iracing'] as PilotSimulator[]).filter(sim => categoriesForSim(sim).includes(category));
}

function renderAvatar(pilot: PilotIdentityDto): string {
  const photo = safeAvatar(pilot.avatarUrl);
  return `<span class="pilot-profile-avatar" aria-hidden="true">${esc(initials(pilot.name))}${photo ? `<img src="${esc(photo)}" alt="" referrerpolicy="no-referrer">` : ''}</span>`;
}

function renderCategoryChips(profile: PilotProfileData): string {
  if (!profile.preferredCategories.length) return '';
  return `<div class="pilot-profile-chips pilot-profile-categories">${profile.preferredCategories
    .map(category => {
      const sims = simsForCategory(category, profile);
      const primarySim = sims[0] || 'lmu';
      const carLines = sims
        .map(sim => {
          const car = profile.preferredCars[carPrefKey(sim, category)];
          if (!car) return '';
          const prefix = sims.length > 1 ? `<small class="pilot-profile-car-sim">${esc(simShortLabel(sim))}</small>` : '';
          return `<span class="pilot-profile-cat-car">${prefix}${carLabel(car, '')}</span>`;
        })
        .filter(Boolean)
        .join('');
      return `<div class="pilot-profile-cat-item"><span class="pilot-profile-cat-head"><span class="pilot-profile-cat-logo">${logo(category, primarySim, category)}</span><strong>${esc(category)}</strong></span>${carLines ? `<span class="pilot-profile-cat-cars">${carLines}</span>` : ''}</div>`;
    })
    .join('')}</div>`;
}

function renderSlotChips(profile: PilotProfileData): string {
  if (!profile.usualSlots.length) return '';
  return `<div class="pilot-profile-chips">${profile.usualSlots
    .map(id => {
      const label = PILOT_SLOTS.find(slot => slot.id === id)?.label || id;
      return `<span class="pilot-profile-slot">${esc(label)}</span>`;
    })
    .join('')}</div>`;
}

function renderChannelLink(url: string): string {
  if (!url) return '';
  const platform = channelPlatformLabel(url);
  return `<a class="pilot-profile-channel" href="${esc(url)}" target="_blank" rel="noopener noreferrer"><span class="pilot-profile-channel-badge">${esc(platform)}</span><span class="pilot-profile-channel-url">${esc(formatChannelDisplay(url))}</span><span aria-hidden="true">↗</span></a>`;
}

function renderProfileView(data: PilotResponseDto): string {
  const {pilot, profile} = data;
  const hasContent = Boolean(profile.bio || profile.preferredCategories.length || profile.usualSlots.length || profile.channelUrl);
  if (!hasContent) {
    return `<section class="pilot-profile-card" aria-labelledby="pilot-track-title">
      <h2 id="pilot-track-title" class="pilot-profile-card-title">En piste</h2>
      <p class="pilot-profile-empty">${pilot.canEdit ? 'Ta fiche est encore vide. Ajoute tes simulateurs, tes catégories, tes voitures préférées ou une courte bio.' : 'Ce pilote n’a pas encore complété sa fiche.'}</p>
      ${pilot.canEdit ? '<button type="button" class="primary-button" data-profile-action="edit">Compléter mon profil</button>' : ''}
    </section>`;
  }
  const bioBlock = profile.bio ? `<p class="pilot-profile-bio">${esc(profile.bio)}</p>` : '';
  const categoriesBlock = profile.preferredCategories.length
    ? `<div class="pilot-profile-block"><span class="pilot-profile-label">Catégories et voitures préférées</span>${renderCategoryChips(profile)}</div>`
    : '';
  const slotsBlock = profile.usualSlots.length
    ? `<div class="pilot-profile-block"><span class="pilot-profile-label">Créneaux habituels</span>${renderSlotChips(profile)}</div>`
    : '';
  const channelBlock = profile.channelUrl
    ? `<div class="pilot-profile-block"><span class="pilot-profile-label">Chaîne</span>${renderChannelLink(profile.channelUrl)}</div>`
    : '';
  return `<section class="pilot-profile-card" aria-labelledby="pilot-track-title">
    <h2 id="pilot-track-title" class="pilot-profile-card-title">En piste</h2>
    ${bioBlock}
    ${categoriesBlock}
    ${slotsBlock}
    ${channelBlock}
  </section>`;
}

function renderEditForm(data: PilotProfileData): string {
  const shownSims = activeEditSims(data);
  const simButtons = PILOT_SIMULATORS.map(sim => {
    const active = data.simulators.includes(sim.id);
    return `<button type="button" class="pilot-profile-toggle ${simClass(sim.id)}${active ? ' is-active' : ''}" data-profile-sim="${esc(sim.id)}" aria-pressed="${active}">${esc(sim.label)}</button>`;
  }).join('');

  const categoryGroups = shownSims
    .map(sim => {
      const cats = categoriesForSim(sim);
      const buttons = cats
        .map(category => {
          const active = data.preferredCategories.includes(category);
          return `<button type="button" class="pilot-profile-cat-toggle${active ? ' is-active' : ''}" data-profile-cat="${esc(category)}" aria-pressed="${active}"><span class="pilot-profile-cat-logo">${logo(category, sim, category)}</span><span>${esc(category)}</span></button>`;
        })
        .join('');
      return `<div class="pilot-profile-cat-group"><span class="pilot-profile-sublabel">${esc(simLabel(sim))}</span><div class="pilot-profile-toggle-grid">${buttons}</div></div>`;
    })
    .join('');

  const carPickers: string[] = [];
  for (const sim of shownSims) {
    for (const category of categoriesForSim(sim)) {
      if (!data.preferredCategories.includes(category)) continue;
      const cars = selectableCarsFor(sim, category);
      if (!cars.length) continue;
      const key = carPrefKey(sim, category);
      const current = data.preferredCars[key] || '';
      const options = cars.map(car => `<option value="${esc(car)}"${current === car ? ' selected' : ''}>${esc(car)}</option>`).join('');
      carPickers.push(
        `<label class="pilot-profile-car-row">
          <span class="pilot-profile-car-label"><span class="pilot-profile-cat-logo">${logo(category, sim, category)}</span><span><strong>${esc(category)}</strong> <small>${esc(simShortLabel(sim))}</small></span></span>
          <select class="pilot-profile-select" data-profile-car="${esc(key)}">
            <option value="">Aucune préférence</option>
            ${options}
          </select>
        </label>`
      );
    }
  }

  const slotButtons = PILOT_SLOTS.map(slot => {
    const active = data.usualSlots.includes(slot.id);
    return `<button type="button" class="pilot-profile-toggle${active ? ' is-active' : ''}" data-profile-slot="${esc(slot.id)}" aria-pressed="${active}">${esc(slot.label)}</button>`;
  }).join('');

  return `<form class="pilot-profile-card pilot-profile-form" data-profile-form novalidate>
    <h2 class="pilot-profile-card-title">Modifier mon profil</h2>
    ${formError ? `<p class="pilot-profile-error" role="alert">${esc(formError)}</p>` : ''}
    <div class="pilot-profile-field">
      <span class="pilot-profile-label">Simulateurs</span>
      <div class="pilot-profile-toggle-row">${simButtons}</div>
    </div>
    <div class="pilot-profile-field">
      <span class="pilot-profile-label">Catégories préférées</span>
      <p class="pilot-profile-hint">Elles seront pré-cochées à ta prochaine inscription en endurance.</p>
      ${categoryGroups}
    </div>
    ${
      carPickers.length
        ? `<div class="pilot-profile-field">
      <span class="pilot-profile-label">Voiture préférée par catégorie</span>
      <div class="pilot-profile-car-list">${carPickers.join('')}</div>
    </div>`
        : ''
    }
    <div class="pilot-profile-field">
      <span class="pilot-profile-label">Créneaux habituels</span>
      <div class="pilot-profile-toggle-row">${slotButtons}</div>
    </div>
    <label class="pilot-profile-field">
      <span class="pilot-profile-label-row"><span class="pilot-profile-label">Bio courte</span><span class="pilot-profile-counter" data-profile-bio-count>${data.bio.length} / ${PILOT_BIO_MAX}</span></span>
      <textarea class="pilot-profile-textarea" name="bio" maxlength="${PILOT_BIO_MAX}" rows="3" placeholder="Ton style de course, ce que tu recherches en endurance…">${esc(data.bio)}</textarea>
    </label>
    <label class="pilot-profile-field">
      <span class="pilot-profile-label">Lien de chaîne (facultatif)</span>
      <input class="pilot-profile-input" type="url" name="channelUrl" maxlength="${PILOT_CHANNEL_MAX}" value="${esc(data.channelUrl)}" placeholder="https://twitch.tv/ton-pseudo">
      <span class="pilot-profile-hint">Lien https:// Twitch, YouTube ou Kick uniquement.</span>
    </label>
    <div class="pilot-profile-form-actions">
      <button type="submit" class="primary-button"${saving ? ' disabled' : ''}>${saving ? 'Enregistrement…' : 'Enregistrer'}</button>
      <button type="button" class="secondary-button" data-profile-action="cancel"${saving ? ' disabled' : ''}>Annuler</button>
    </div>
  </form>`;
}

function renderUpcomingRaces(races: PilotRaceDto[]): string {
  const body = races.length
    ? `<ul class="pilot-profile-race-list">${races
        .map(race => {
          const simForLogo = race.sim === 'iracing' ? 'iracing' : 'lmu';
          const flag = trackFlag(race.circuit);
          const dateText = `${shortDateLabel(race.startsAt)}${race.time ? ` · ${timeLabel(race.time)}` : ''}`;
          const cats = race.categories
            .map(category => `<span class="pilot-profile-race-cat" title="${esc(category)}">${logo(category, simForLogo, category)}</span>`)
            .join('');
          const crew = race.crewName ? `<span class="pilot-profile-race-crew">${esc(race.crewName)}</span>` : '';
          const duration = race.format !== 'solo' && race.durationMinutes ? ` · ${esc(durationLabel(race.durationMinutes))}` : '';
          return `<li>
            <a class="pilot-profile-race" href="${esc(race.path)}">
              <div class="pilot-profile-race-top">
                <span class="pilot-profile-race-flag">${flag}</span>
                <strong class="pilot-profile-race-name">${esc(race.name)}</strong>
                <span class="pilot-profile-sim-pill ${simClass(race.sim)}">${esc(simShortLabel(race.sim))}</span>
              </div>
              <div class="pilot-profile-race-meta">
                <span>${esc(dateText)}${duration}</span>
                ${race.community ? communityTag({community: race.community}) : ''}
              </div>
              ${cats || crew ? `<div class="pilot-profile-race-tags">${cats}${crew}</div>` : ''}
            </a>
          </li>`;
        })
        .join('')}</ul>`
    : '<p class="pilot-profile-empty">Aucune prochaine course en commun pour l’instant.</p>';
  return `<section class="pilot-profile-card" aria-labelledby="pilot-races-title">
    <h2 id="pilot-races-title" class="pilot-profile-card-title">Prochaines courses en commun</h2>
    ${body}
  </section>`;
}

function renderHero(data: PilotResponseDto): string {
  const {pilot, profile} = data;
  const communities = pilot.communities.length
    ? `<div class="pilot-profile-communities">${pilot.communities
        .map(
          item =>
            `<span class="pilot-profile-community">${communityTag({community: item})}<span translate="no">${esc(item.name)}</span></span>`
        )
        .join('')}</div>`
    : '';
  const sims = profile.simulators.length
    ? `<div class="pilot-profile-sims">${profile.simulators
        .map(sim => `<span class="pilot-profile-sim-badge ${simClass(sim)}">${esc(simLabel(sim))}</span>`)
        .join('')}</div>`
    : '';
  return `<header class="pilot-profile-hero">
    <div class="pilot-profile-identity">
      ${renderAvatar(pilot)}
      <div class="pilot-profile-heading">
        <h1 class="pilot-profile-name" translate="no"${roleTextStyle(pilot as Row)}>${esc(pilot.name)}</h1>
        ${communities}
      </div>
    </div>
    ${sims}
  </header>`;
}

function paint() {
  if (!app || !currentData) return;
  const {pilot, upcomingRaces} = currentData;
  const canShare = Boolean(pilot.participantId || pilot.isOwn);
  const actions = [
    canShare ? '<button type="button" class="secondary-button" data-profile-action="copy-link">Copier le lien</button>' : '',
    pilot.canEdit && !editing ? '<button type="button" class="primary-button" data-profile-action="edit">Modifier mon profil</button>' : ''
  ]
    .filter(Boolean)
    .join('');

  const leftCard = editing && draft ? renderEditForm(draft) : renderProfileView(currentData);

  app.innerHTML = `<section class="pilot-profile-page" aria-label="Fiche pilote">
    <div class="pilot-profile-toolbar">
      <button type="button" class="secondary-button" data-profile-action="back">← Retour</button>
      <div class="pilot-profile-toolbar-actions">${actions}</div>
    </div>
    ${flashMessage ? `<p class="pilot-profile-flash" role="status">${esc(flashMessage)}</p>` : ''}
    ${renderHero(currentData)}
    <div class="pilot-profile-grid">
      ${leftCard}
      ${renderUpcomingRaces(upcomingRaces)}
    </div>
  </section>`;

  const avatarImg = app.querySelector('.pilot-profile-avatar img');
  avatarImg?.addEventListener('error', () => avatarImg.remove(), {once: true});
}

function shareUrl(): string {
  const pid = currentData?.pilot.participantId;
  return `${location.origin}/#profil${pid ? `=${encodeURIComponent(pid)}` : ''}`;
}

function bindListeners() {
  if (listenersBound || !app) return;
  listenersBound = true;

  app.addEventListener('click', (event: Event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target || !currentData || state.page !== 'pilot') return;

    const actionEl = target.closest('[data-profile-action]') as HTMLElement | null;
    if (actionEl) {
      const action = actionEl.dataset.profileAction;
      if (action === 'back') {
        if (history.length > 1) history.back();
        else location.assign('/');
        return;
      }
      if (action === 'edit' && currentData.pilot.canEdit) {
        editing = true;
        draft = cloneProfile(currentData.profile);
        formError = '';
        flashMessage = '';
        paint();
        return;
      }
      if (action === 'cancel') {
        editing = false;
        draft = null;
        formError = '';
        paint();
        return;
      }
      if (action === 'copy-link') {
        const url = shareUrl();
        const done = () => {
          flashMessage = 'Lien du profil copié.';
          paint();
        };
        if (navigator.clipboard?.writeText) {
          void navigator.clipboard.writeText(url).then(done, () => showError(new Error('Impossible de copier le lien.')));
        } else {
          done();
        }
        return;
      }
    }

    if (!editing || !draft) return;

    const simBtn = target.closest('[data-profile-sim]') as HTMLElement | null;
    if (simBtn?.dataset.profileSim) {
      const sim = simBtn.dataset.profileSim as PilotSimulator;
      if (draft.simulators.includes(sim)) draft.simulators = draft.simulators.filter(item => item !== sim);
      else draft.simulators = [...draft.simulators, sim];
      paint();
      return;
    }

    const catBtn = target.closest('[data-profile-cat]') as HTMLElement | null;
    if (catBtn?.dataset.profileCat) {
      const category = catBtn.dataset.profileCat;
      if (draft.preferredCategories.includes(category)) {
        draft.preferredCategories = draft.preferredCategories.filter(item => item !== category);
        for (const key of Object.keys(draft.preferredCars)) {
          if (key.endsWith(`:${category}`)) delete draft.preferredCars[key];
        }
      } else {
        draft.preferredCategories = [...draft.preferredCategories, category];
      }
      paint();
      return;
    }

    const slotBtn = target.closest('[data-profile-slot]') as HTMLElement | null;
    if (slotBtn?.dataset.profileSlot) {
      const slot = slotBtn.dataset.profileSlot as PilotSlotId;
      if (draft.usualSlots.includes(slot)) draft.usualSlots = draft.usualSlots.filter(item => item !== slot);
      else draft.usualSlots = [...draft.usualSlots, slot];
      paint();
    }
  });

  app.addEventListener('change', (event: Event) => {
    if (!editing || !draft || state.page !== 'pilot') return;
    const select = event.target instanceof HTMLSelectElement ? event.target : null;
    const key = select?.dataset.profileCar;
    if (!select || !key) return;
    if (select.value) draft.preferredCars[key] = select.value;
    else delete draft.preferredCars[key];
  });

  app.addEventListener('input', (event: Event) => {
    if (!editing || !draft || state.page !== 'pilot') return;
    const field = event.target;
    if (field instanceof HTMLTextAreaElement && field.name === 'bio') {
      draft.bio = field.value;
      const counter = app.querySelector('[data-profile-bio-count]');
      if (counter) counter.textContent = `${field.value.length} / ${PILOT_BIO_MAX}`;
      return;
    }
    if (field instanceof HTMLInputElement && field.name === 'channelUrl') {
      draft.channelUrl = field.value;
    }
  });

  app.addEventListener('submit', async (event: Event) => {
    const form = event.target instanceof HTMLFormElement ? event.target : null;
    if (!form?.hasAttribute('data-profile-form') || !editing || !draft || !currentData || saving) return;
    event.preventDefault();
    formError = '';
    let channelUrl = '';
    try {
      channelUrl = validateChannelUrl(draft.channelUrl);
    } catch (error) {
      formError = error instanceof Error ? error.message : 'Lien de chaîne invalide.';
      paint();
      return;
    }
    if (draft.bio.trim().length > PILOT_BIO_MAX) {
      formError = `La bio ne peut pas dépasser ${PILOT_BIO_MAX} caractères.`;
      paint();
      return;
    }
    saving = true;
    paint();
    try {
      const response = (await api('/api/pilots/me', 'PUT', {
        simulators: draft.simulators,
        preferredCategories: draft.preferredCategories,
        preferredCars: draft.preferredCars,
        usualSlots: draft.usualSlots,
        bio: draft.bio,
        channelUrl
      })) as {ok: boolean; profile: PilotProfileData};
      currentData = {...currentData, profile: response.profile};
      state.pilotProfile = {
        simulators: response.profile.simulators,
        preferredCategories: response.profile.preferredCategories,
        preferredCars: response.profile.preferredCars
      };
      editing = false;
      draft = null;
      flashMessage = 'Profil enregistré.';
    } catch (error) {
      formError = error instanceof Error ? error.message : 'Impossible d’enregistrer le profil.';
    } finally {
      saving = false;
      paint();
    }
  });
}

export async function renderPilotProfile(pilotId = 'me', message = '') {
  if (!app) return;
  bindListeners();
  const normalizedId = pilotId && pilotId !== 'me' ? pilotId : 'me';
  state.page = 'pilot';
  state.currentEventId = null;
  state.currentPilotId = normalizedId;
  editing = false;
  draft = null;
  formError = '';
  flashMessage = message;
  app.innerHTML =
    '<section class="pilot-profile-page"><p class="app-initial-loading" role="status">Chargement de la fiche pilote…</p></section>';
  notifyRender();
  try {
    const data = (await api(`/api/pilots/${encodeURIComponent(normalizedId)}`)) as PilotResponseDto;
    currentData = data;
    state.currentPilotId = data.pilot.isOwn && normalizedId === 'me' ? 'me' : data.pilot.participantId || normalizedId;
    paint();
    notifyRender();
  } catch (error) {
    currentData = null;
    const text = error instanceof Error ? error.message : 'Fiche pilote inaccessible.';
    app.innerHTML = `<section class="pilot-profile-page">
      <div class="pilot-profile-toolbar"><button type="button" class="secondary-button" data-profile-action="back">← Retour</button></div>
      <div class="pilot-profile-card">
        <h1 class="pilot-profile-card-title">Fiche pilote inaccessible</h1>
        <p class="pilot-profile-empty">${esc(text)}</p>
      </div>
    </section>`;
  }
}
