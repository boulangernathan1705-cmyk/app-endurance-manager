// Page d'information « Courses de la semaine Solo » (LMU uniquement, lecture seule, sans inscription).
// Alimentee par lmu_weekly_solo (/api/lmu/weekly-solo) : Daily, Weekly Solo et Championnats Solo.
import {app, state, activeGame, api, esc, logo, circuitLabel, notifyRender} from './core.mjs';

const dayFmt = new Intl.DateTimeFormat('fr-FR', {day:'numeric', month:'short', timeZone:'Europe/Paris'});
const fullDateFmt = new Intl.DateTimeFormat('fr-FR', {dateStyle:'short', timeStyle:'short', timeZone:'Europe/Paris'});
const parisSlotFmt = new Intl.DateTimeFormat('fr-FR', {weekday:'short', hour:'2-digit', minute:'2-digit', hourCycle:'h23', timeZone:'Europe/Paris'});

let data = null;
let loading = false;
let loadError = '';
let selectedWeek = '';
let sectionFilter = 'all';
let tierFilter = 'all';

function formatDuration(minutes) {
  const m = Number(minutes);
  if (!Number.isFinite(m) || m <= 0) return '—';
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), rem = m % 60;
  return rem ? `${h} h ${String(rem).padStart(2, '0')}` : `${h} h`;
}

function weekLabel(weekStart) {
  const ms = Date.parse(`${weekStart}T12:00:00Z`);
  return Number.isFinite(ms) ? `Semaine du ${dayFmt.format(ms)}` : weekStart;
}

function weekStatus(weekStart, now = Date.now()) {
  const start = Date.parse(`${weekStart}T10:00:00Z`);
  if (!Number.isFinite(start)) return '';
  const end = start + 7 * 86_400_000;
  if (now >= start && now < end) return 'En cours';
  if (now < start) return 'À venir';
  return 'Passée';
}

function pickDefaultWeek(weeks) {
  if (!weeks.length) return '';
  const now = Date.now();
  const current = weeks.find(w => weekStatus(w.weekStart, now) === 'En cours');
  if (current) return current.weekStart;
  const upcoming = weeks.find(w => weekStatus(w.weekStart, now) === 'À venir');
  return upcoming?.weekStart || weeks.at(-1).weekStart;
}

function trackTitle(race) {
  if (race.circuit) {
    const label = circuitLabel(race.circuit);
    if (label && label !== race.circuit) return label;
  }
  return race.track || race.trackRaw || 'Circuit officiel';
}

function renderCategories(categories) {
  const list = Array.isArray(categories) ? categories : [];
  if (!list.length) return '';
  return `<div class="lmu-solo-cats">${list.map(cat => {
    const icon = logo(cat);
    return icon
      ? `<span class="lmu-solo-cat-pill" title="${esc(cat)}">${icon}<span>${esc(cat)}</span></span>`
      : `<span class="lmu-solo-cat-pill">${esc(cat)}</span>`;
  }).join('')}</div>`;
}

function formatParisStarts(starts, fallbackSummary) {
  if (Array.isArray(starts) && starts.length) {
    const preview = starts.slice(0, 6).map(t => parisSlotFmt.format(new Date(t))).join(' · ');
    return `Créneaux (Paris) : ${preview}${starts.length > 6 ? ` (+${starts.length - 6})` : ''}`;
  }
  return fallbackSummary ? `Horaires UTC : ${fallbackSummary}` : '';
}

function dailyCard(race, tierKey) {
  const metaBits = [
    race.grid ? `${race.grid} voitures` : '',
    race.tyres ? `${race.tyres} pneus` : '',
    race.tyreWarmers === true ? 'Couvertures chauffantes' : race.tyreWarmers === false ? 'Sans couvertures' : ''
  ].filter(Boolean);
  return `<article class="lmu-solo-card is-${tierKey}">
    <div class="lmu-solo-side">
      <span class="lmu-solo-duration">${esc(formatDuration(race.durationMinutes))}</span>
      <span class="lmu-solo-side-sub">${esc(race.setup || 'Officiel')}</span>
    </div>
    <div class="lmu-solo-body">
      <div class="lmu-solo-card-top">
        <h3 class="lmu-solo-name">${esc(race.name)}</h3>
        ${race.every ? `<span class="lmu-solo-badge">/${esc(race.every)}</span>` : ''}
      </div>
      <p class="lmu-solo-track">${esc(trackTitle(race))}</p>
      ${renderCategories(race.categories)}
      ${metaBits.length ? `<p class="lmu-solo-meta">${esc(metaBits.join(' · '))}</p>` : ''}
      ${race.fuelNote ? `<p class="lmu-solo-note">${esc(race.fuelNote)}</p>` : ''}
    </div>
  </article>`;
}

function weeklyCard(race) {
  const metaBits = [
    race.grid ? `${race.grid} voitures` : '',
    race.setup || '',
    race.tyres ? `${race.tyres} pneus` : '',
    race.tyreWarmers === false ? 'Sans couvertures' : race.tyreWarmers === true ? 'Couvertures chauffantes' : '',
    race.trackLimits ? `Limites : ${race.trackLimits}` : ''
  ].filter(Boolean);
  const schedule = formatParisStarts(race.starts, race.scheduleSummary);
  return `<article class="lmu-solo-card is-weekly">
    <div class="lmu-solo-side">
      <span class="lmu-solo-duration">${esc(formatDuration(race.durationMinutes))}</span>
      <span class="lmu-solo-side-sub">${esc(race.requirement || 'Solo')}</span>
    </div>
    <div class="lmu-solo-body">
      <div class="lmu-solo-card-top">
        <h3 class="lmu-solo-name">${esc(race.name)}</h3>
        <span class="lmu-solo-badge">Weekly Solo</span>
      </div>
      <p class="lmu-solo-track">${esc(trackTitle(race))}</p>
      ${renderCategories(race.categories)}
      ${schedule ? `<p class="lmu-solo-schedule">${esc(schedule)}</p>` : ''}
      ${metaBits.length ? `<p class="lmu-solo-meta">${esc(metaBits.join(' · '))}</p>` : ''}
    </div>
  </article>`;
}

function champCard(series) {
  const metaBits = [
    series.requirement || '',
    series.tyres ? `${series.tyres} pneus` : '',
    series.trackLimitsRaw ? `Limites : ${series.trackLimitsRaw}` : '',
    series.attempts ? `${series.attempts} tentatives` : ''
  ].filter(Boolean);
  return `<article class="lmu-solo-card is-champ">
    <div class="lmu-solo-side">
      <span class="lmu-solo-duration">${esc(formatDuration(series.durationMinutes))}</span>
      <span class="lmu-solo-side-sub">Manche ${series.roundNumber || '?'}${series.totalRounds ? `/${series.totalRounds}` : ''}</span>
    </div>
    <div class="lmu-solo-body">
      <div class="lmu-solo-card-top">
        <h3 class="lmu-solo-name">${esc(series.name)}</h3>
        <span class="lmu-solo-badge">Pro / Pro+</span>
      </div>
      <p class="lmu-solo-track">${esc(trackTitle(series))}</p>
      ${renderCategories(series.categories)}
      ${series.scheduleRaw ? `<p class="lmu-solo-schedule">Horaires UTC : ${esc(series.scheduleRaw)}</p>` : ''}
      ${metaBits.length ? `<p class="lmu-solo-meta">${esc(metaBits.join(' · '))}</p>` : ''}
      ${series.fuelNote ? `<p class="lmu-solo-note">${esc(series.fuelNote)}</p>` : ''}
    </div>
  </article>`;
}

function renderWeekContent(week) {
  const showDaily = sectionFilter === 'all' || sectionFilter === 'daily';
  const showWeekly = sectionFilter === 'all' || sectionFilter === 'weekly';
  const showChamps = sectionFilter === 'all' || sectionFilter === 'champs';
  const blocks = [];

  if (showDaily && week.daily) {
    const tiers = [
      ['bronze', 'Beginner · Bronze SR', week.daily.bronze],
      ['silver', 'Intermediate · Silver SR', week.daily.silver],
      ['gold', 'Advanced · Gold SR', week.daily.gold]
    ].filter(([key, , group]) => group?.races?.length && (tierFilter === 'all' || tierFilter === key));
    for (const [key, title, group] of tiers) {
      blocks.push(`<section class="lmu-solo-section">
        <div class="lmu-solo-section-head">
          <h2><span class="lmu-solo-tier-dot is-${key}" aria-hidden="true"></span>${esc(title)}${group.cadence ? `<span class="lmu-solo-cadence">${esc(group.cadence)}</span>` : ''}</h2>
          ${group.rules ? `<p class="lmu-solo-rules">${esc(group.rules)}</p>` : ''}
        </div>
        <div class="lmu-solo-grid">${group.races.map(race => dailyCard(race, key)).join('')}</div>
      </section>`);
    }
  }

  if (showWeekly) {
    const list = week.weekly || [];
    blocks.push(`<section class="lmu-solo-section">
      <div class="lmu-solo-section-head">
        <h2>Weekly Races (Solo)</h2>
        <p class="lmu-solo-rules">Information uniquement · hors calendrier Endurance</p>
      </div>
      ${list.length
        ? `<div class="lmu-solo-grid">${list.map(weeklyCard).join('')}</div>`
        : '<p class="lmu-solo-empty">Aucune Weekly Race solo annoncée sur cette semaine.</p>'}
    </section>`);
  }

  if (showChamps && week.championships?.series?.length) {
    const champ = week.championships;
    blocks.push(`<section class="lmu-solo-section">
      <div class="lmu-solo-section-head">
        <h2>Championnats Online Solo${champ.season ? ` · Saison ${esc(champ.season)}` : ''}</h2>
        <p class="lmu-solo-rules">RaceControl Pro / Pro+ · manche de la semaine</p>
      </div>
      <div class="lmu-solo-grid">${champ.series.map(champCard).join('')}</div>
    </section>`);
  }

  return blocks.join('') || '<p class="lmu-solo-empty">Aucune course solo trouvée pour ces filtres.</p>';
}

function draw() {
  if (state.page !== 'lmu-solo') return;
  const weeks = data?.weeks || [];
  if (!selectedWeek || !weeks.some(w => w.weekStart === selectedWeek)) {
    selectedWeek = pickDefaultWeek(weeks);
  }
  const active = weeks.find(w => w.weekStart === selectedWeek) || null;
  const dailyCount = active?.daily ? ['bronze', 'silver', 'gold'].reduce((n, k) => n + (active.daily[k]?.races?.length || 0), 0) : 0;
  const weeklyCount = active?.weekly?.length || 0;
  const champCount = active?.championships?.series?.length || 0;

  let body = '';
  if (loading && !data) {
    body = '<p class="lmu-solo-empty" role="status">Chargement des courses de la semaine…</p>';
  } else if (loadError && !data) {
    body = `<p class="lmu-solo-empty" role="alert">${esc(loadError)}</p>`;
  } else if (!active) {
    body = '<p class="lmu-solo-empty">Aucun programme solo LMU n’a encore été synchronisé. Un gestionnaire de plateforme peut lancer la synchronisation dans Administration → Plateforme.</p>';
  } else {
    const weekButtons = weeks.map(w => {
      const st = weekStatus(w.weekStart);
      return `<button type="button" class="lmu-solo-chip" data-lmu-week="${esc(w.weekStart)}" aria-pressed="${w.weekStart === active.weekStart}">${esc(weekLabel(w.weekStart))}${st ? ` <small>${esc(st)}</small>` : ''}</button>`;
    }).join('');
    const filters = [
      ['all', 'Tout voir'],
      ...(dailyCount ? [['daily', `Daily (${dailyCount})`]] : []),
      ['weekly', `Weekly Solo (${weeklyCount})`],
      ...(champCount ? [['champs', `Championnats Solo (${champCount})`]] : [])
    ].map(([key, label]) => `<button type="button" class="lmu-solo-chip" data-lmu-filter="${key}" aria-pressed="${sectionFilter === key}">${esc(label)}</button>`).join('');
    const showTiers = (sectionFilter === 'all' || sectionFilter === 'daily') && dailyCount > 0;
    const tiers = showTiers ? [
      ['all', 'Tous rangs'], ['bronze', 'Bronze'], ['silver', 'Silver'], ['gold', 'Gold']
    ].map(([key, label]) => `<button type="button" class="lmu-solo-chip" data-lmu-tier="${key}" aria-pressed="${tierFilter === key}">${esc(label)}</button>`).join('') : '';

    body = `<div class="lmu-solo-weeks" role="group" aria-label="Semaines disponibles">${weekButtons}</div>
      <div class="lmu-solo-controls">
        <div class="lmu-solo-filters" role="group" aria-label="Type de course">${filters}</div>
        ${tiers ? `<div class="lmu-solo-tiers" role="group" aria-label="Rang Safety Rating">${tiers}</div>` : ''}
      </div>
      ${renderWeekContent(active)}`;
  }

  const updated = active?.updatedAt ? `Mis à jour le ${fullDateFmt.format(active.updatedAt)} (Paris) · ` : '';
  app.innerHTML = `<section class="lmu-solo-page">
    <header class="lmu-solo-head">
      <div>
        <span class="lmu-solo-kicker"><span class="lmu-solo-sim-tag">LMU</span><span>Information · Lecture seule</span></span>
        <h1 class="lmu-solo-title">Courses de la semaine Solo</h1>
        <p class="lmu-solo-sub">${esc(updated)}Daily, Weekly Solo et Championnats Solo officiels · aucune inscription sur cette page.</p>
      </div>
      <a class="secondary-button" href="/lmu/#accueil">← Retour au calendrier</a>
    </header>
    ${body}
  </section>`;
  notifyRender('lmu-solo');
}

export async function renderLmuWeeklySolo() {
  state.page = 'lmu-solo';
  state.currentEventId = null;
  state.editingEvent = null;
  state.registrationOpen.clear();
  draw();
  if (loading) return;
  loading = true;
  loadError = '';
  try {
    data = await api('/api/lmu/weekly-solo');
  } catch (error) {
    loadError = error?.message || 'Impossible de charger les courses de la semaine Solo.';
  } finally {
    loading = false;
    draw();
  }
}

export function lmuSoloHomeCard() {
  if (activeGame !== 'lmu' || state.lmuWeeklySolo !== true) return '';
  return `<a class="lmu-solo-home-card" href="#courses-solo">
    <strong>Courses de la semaine Solo</strong>
    <span>Daily Bronze / Silver / Gold, Weekly et Championnats Solo LMU (information seule).</span>
    <em>Consulter le programme →</em>
  </a>`;
}

app.addEventListener('click', event => {
  if (state.page !== 'lmu-solo') return;
  const target = event.target.closest('[data-lmu-week],[data-lmu-filter],[data-lmu-tier]');
  if (!target) return;
  if (target.dataset.lmuWeek) selectedWeek = target.dataset.lmuWeek;
  if (target.dataset.lmuFilter) sectionFilter = target.dataset.lmuFilter;
  if (target.dataset.lmuTier) tierFilter = target.dataset.lmuTier;
  draw();
});
