// Module « Courses Solo LMU » (activable par communauté, lecture seule, sans inscription).
// Deux onglets dédiés :
// 1) Courses de la semaine (Daily Débutant Bronze / Intermédiaire Argent / Avancé Or + Hebdomadaires Solo)
// 2) Championnats (saison complète 8 manches + Championnat Équipe lié aux fiches Endurance)
// Cartes avec circuit en fond façon Endurance et fiches détaillées en lecture seule 100 % en français (heure de Paris).

import {app, state, activeGame, api, esc, badge, circuitLabel, circuitVisual, notifyRender} from './core.mjs';
import {endurancePreviewClass, endurancePanoramaClass} from '../endurance-card.mjs';
import {RACE_INFO_ICONS} from './race-info.mjs';
import {eventHref} from '../event-links.mjs';

const DAY_MS = 86_400_000;
const dayFmt = new Intl.DateTimeFormat('fr-FR', {day:'numeric', month:'short', timeZone:'Europe/Paris'});
const longDateFmt = new Intl.DateTimeFormat('fr-FR', {day:'numeric', month:'long', year:'numeric', timeZone:'Europe/Paris'});
const fullDateFmt = new Intl.DateTimeFormat('fr-FR', {dateStyle:'short', timeStyle:'short', timeZone:'Europe/Paris'});
const parisDayNameFmt = new Intl.DateTimeFormat('fr-FR', {weekday:'short', timeZone:'Europe/Paris'});
const parisClockFmt = new Intl.DateTimeFormat('fr-FR', {hour:'2-digit', minute:'2-digit', hourCycle:'h23', timeZone:'Europe/Paris'});
const parisDayKeyFmt = new Intl.DateTimeFormat('en-CA', {year:'numeric', month:'2-digit', day:'2-digit', timeZone:'Europe/Paris'});
const parisShortDayDateFmt = new Intl.DateTimeFormat('fr-FR', {weekday:'short', day:'numeric', month:'short', timeZone:'Europe/Paris'});

const WEEKDAY_EN = {sun:0, mon:1, tue:2, wed:3, thu:4, fri:5, sat:6};
const WEEKDAY_FR_SHORT = ['Dim.', 'Lun.', 'Mar.', 'Mer.', 'Jeu.', 'Ven.', 'Sam.'];

let data = null;
let loading = false;
let loadError = '';
let activeTab = 'weekly'; // 'weekly' | 'championships'
let selectedWeek = '';
let tierFilter = 'all'; // 'all' | 'bronze' | 'silver' | 'gold' | 'weekly'
let detailView = null; // null | {kind:'race', race, rank, badgeLabel} | {kind:'champ', series} | {kind:'team', series}

function cap(str) {
  const s = String(str || '').trim();
  return s ? s.charAt(0).toLocaleUpperCase('fr-FR') + s.slice(1) : '';
}

function formatDuration(minutes) {
  const m = Number(minutes);
  if (!Number.isFinite(m) || m <= 0) return '—';
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), rem = m % 60;
  return rem ? `${h} h ${String(rem).padStart(2, '0')}` : `${h} h`;
}

function formatClockParis(ms) {
  const raw = parisClockFmt.format(new Date(ms));
  const [hh, mm] = raw.split(':');
  return mm === '00' ? `${hh}h` : `${hh}h${mm}`;
}

function weekLabel(weekStart) {
  const ms = Date.parse(`${weekStart}T12:00:00Z`);
  return Number.isFinite(ms) ? `Semaine du ${dayFmt.format(ms)}` : weekStart;
}

function roundDateRange(weekStart) {
  const start = Date.parse(`${weekStart}T12:00:00Z`);
  if (!Number.isFinite(start)) return weekStart || '';
  const end = start + 6 * DAY_MS;
  return `${dayFmt.format(start)} – ${dayFmt.format(end)}`;
}

function seasonRangeText(season) {
  const s = Date.parse(`${season?.startDate || ''}T12:00:00Z`);
  const e = Date.parse(`${season?.endDate || ''}T12:00:00Z`);
  if (Number.isFinite(s) && Number.isFinite(e)) return `du ${longDateFmt.format(s)} au ${longDateFmt.format(e)}`;
  if (Number.isFinite(s)) return `à partir du ${longDateFmt.format(s)}`;
  return '';
}

function weekStatus(weekStart, now = Date.now()) {
  const start = Date.parse(`${weekStart}T10:00:00Z`);
  if (!Number.isFinite(start)) return '';
  const end = start + 7 * DAY_MS;
  if (now >= start && now < end) return 'En cours';
  if (now < start) return 'À venir';
  return 'Passée';
}

function pickDefaultWeek(weeks) {
  if (!weeks.length) return '';
  const now = Date.now();
  const withDailyOrWeekly = weeks.filter(w => hasWeeklyContent(w));
  const pool = withDailyOrWeekly.length ? withDailyOrWeekly : weeks;
  const current = pool.find(w => weekStatus(w.weekStart, now) === 'En cours');
  if (current) return current.weekStart;
  const upcoming = pool.find(w => weekStatus(w.weekStart, now) === 'À venir');
  return upcoming?.weekStart || pool.at(-1).weekStart;
}

function hasWeeklyContent(week) {
  if (!week) return false;
  const dailyCount = ['bronze', 'silver', 'gold'].reduce((n, k) => n + (week.daily?.[k]?.races?.length || 0), 0);
  return dailyCount > 0 || (week.weekly?.length || 0) > 0;
}

function trackTitle(item) {
  if (item?.circuit) {
    const label = circuitLabel(item.circuit, 'lmu');
    if (label && label !== item.circuit) return label;
  }
  const raw = String(item?.track || item?.trackRaw || item?.title || '').trim();
  if (!raw) return 'Circuit officiel LMU';
  return raw
    .replace(/\bQatar\s*\(\s*Short\s*\)/i, 'Lusail (Court)')
    .replace(/\(\s*Short\s*\)/i, '(Court)')
    .replace(/\(\s*RC\s*\)/i, '(Road Course)');
}

function translateRequirement(raw, fallback = '') {
  const s = String(raw || '').trim();
  if (!s) return fallback;
  if (/lineup\s+bronze\s*2/i.test(s)) return 'Équipage SR Bronze 2 (sans badge Rookie ni Avertissement)';
  const m = s.match(/\b(bronze|silver|gold|platinum)\s*(\d)?\s*sr\b/i)
    || s.match(/\bsr\s*([bsgp])(\d)?\b/i);
  if (m) {
    const map = {bronze:'Bronze', b:'Bronze', silver:'Argent', s:'Argent', gold:'Or', g:'Or', platinum:'Platine', p:'Platine'};
    const tier = map[m[1].toLowerCase()] || m[1];
    return `SR ${tier}${m[2] ? ` ${m[2]}` : ''}`;
  }
  return s
    .replace(/\bBronze\b/gi, 'Bronze')
    .replace(/\bSilver\b/gi, 'Argent')
    .replace(/\bGold\b/gi, 'Or')
    .replace(/\bPlatinum\b/gi, 'Platine')
    .replace(/\bOpen\s+Entry\b/gi, 'Entrée libre');
}

function rankFromRequirement(raw, fallback = 'silver') {
  const s = String(raw || '').toLowerCase();
  if (/bronze|\bsr\s*b/.test(s)) return 'bronze';
  if (/silver|\bsr\s*s/.test(s)) return 'silver';
  if (/gold|\bsr\s*g/.test(s)) return 'gold';
  if (/plat/.test(s)) return 'platinum';
  return fallback;
}

function translateSetup(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return '';
  if (s.includes('fix')) return 'Réglages fixes';
  if (s.includes('open') || s.includes('ouvert')) return 'Réglages ouverts';
  return cap(raw);
}

function translateAssists(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'high' || /high\s+assists/.test(s)) return 'Aides élevées autorisées';
  if (s === 'low' || /low\s+assists/.test(s)) return 'Aides faibles autorisées';
  if (s === 'none' || /no\s+assists/.test(s)) return 'Aucune aide';
  return '';
}

function translateTrackLimits(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/disabled|d[ée]sactiv/i.test(s)) return 'Désactivées';
  const strictPts = s.match(/strict\s*\(\s*(\d+)\s*pts?\s*\)/i);
  if (strictPts) return `Strict (${strictPts[1]} pts)`;
  if (/strict/i.test(s)) return 'Strictes';
  if (/default|normal/i.test(s)) return 'Normales';
  return cap(s);
}

function translateSplitSize(raw, grid = null) {
  if (grid) return `${grid} voitures`;
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/max\s+supported/i.test(s)) return 'Grille max du circuit';
  const num = s.match(/\d+/)?.[0];
  return num ? `${num} voitures` : s;
}

function translateSessionLengths(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const bits = [];
  const prac = s.match(/(\d+)\s*min\s*practice/i)?.[1];
  const quali = s.match(/(\d+)\s*min\s*(private\s+)?quali/i);
  const race = s.match(/(\d+)\s*min\s*races?/i)?.[1];
  if (prac) bits.push(`Essais ${prac} min`);
  if (quali) bits.push(`${quali[2] ? 'Qualifs privées' : 'Qualifs'} ${quali[1]} min`);
  if (race) bits.push(`Course ${formatDuration(Number(race))}`);
  else if (/race\s+lengths?\s+listed\s+below/i.test(s)) bits.push('Durée selon la manche');
  return bits.join(' · ') || s;
}

function translateFuel(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/for\s+all\s+rounds\s+apart\s+from\s+le\s+mans/i.test(s)) {
    return 'Consommation et usure 1× (taille de réservoir limitée au Mans)';
  }
  const parts = [];
  const ve = s.match(/(\d+%)\s*VE(?:\/NRG)?(?:\s*LIMIT)?/i)?.[1];
  const tank = s.match(/(\d+)\s*L\s*fuel\s*tank/i)?.[1];
  if (tank) parts.push(`Réservoir limité à ${tank} L`);
  if (ve) parts.push(`Énergie limitée à ${ve} VE`);
  if (/\b1x\b/i.test(s)) parts.push('Conso et usure 1×');
  if (parts.length) return parts.join(' · ');
  return s
    .replace(/fuel\s*tank/gi, 'réservoir')
    .replace(/1x\s*scalars?\s*\(default\)/gi, 'Conso et usure 1×')
    .replace(/1x\s*\(default\)/gi, 'Consommation et usure 1×');
}

function translateTyresRaw(raw, singleTyres) {
  const s = String(raw || '').trim();
  if (s && /\d+\s*h/i.test(s)) {
    const items = [...s.matchAll(/(\d+)\s*h(?:\s*race)?\s*:\s*(\d{1,2})/gi)].map(m => `${m[1]} h : ${m[2]} pneus`);
    if (items.length) return items.join(' · ');
  }
  if (singleTyres) return `${singleTyres} pneus`;
  return '';
}

function translateCadence(raw, every) {
  const token = String(every || '').trim();
  if (token) return `Toutes les ${token.replace(/min$/i, ' min').replace(/m$/i, ' min').replace(/h$/i, ' h')}`;
  const s = String(raw || '').trim();
  if (!s) return '';
  return s.replace(/Toutes les\s*/i, 'Toutes les ').replace(/(\d+)(min|m)\b/gi, '$1 min');
}

function formatTierRules(group) {
  const first = group?.races?.[0];
  if (!first) return '';
  const bits = [
    first.grid ? `Grille de ${first.grid} voitures` : '',
    translateAssists(first.assists || group?.rules),
    first.tyreWarmers === true ? 'Couvertures chauffantes : oui' : first.tyreWarmers === false ? 'Sans couvertures chauffantes' : '',
    first.tyres ? `${first.tyres} pneus` : ''
  ].filter(Boolean);
  return bits.join(' · ');
}

function parseFallbackScheduleRules(raw) {
  const s = String(raw || '').trim();
  if (!s) return [];
  const rules = [];
  for (const seg of s.split('|').map(x => x.trim()).filter(Boolean)) {
    const colon = seg.indexOf(':');
    if (colon < 1) continue;
    const dayPart = seg.slice(0, colon).toLowerCase(), timePart = seg.slice(colon + 1);
    const days = [];
    for (const m of dayPart.matchAll(/\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*\b/g)) {
      const idx = WEEKDAY_EN[m[1]];
      if (idx != null && !days.includes(idx)) days.push(idx);
    }
    const times = [];
    for (const m of timePart.matchAll(/\b(\d{2}):?(\d{2})\b/g)) {
      const h = Number(m[1]), min = Number(m[2]);
      if (h <= 23 && min <= 59) times.push({h, min});
    }
    if (days.length && times.length) rules.push({days, times});
  }
  return rules;
}

// Convertit les créneaux UTC d'un championnat en jours et heures de Paris groupés proprement.
function parisScheduleGroups(series, anchorDateIso) {
  const rules = Array.isArray(series?.scheduleRules) && series.scheduleRules.length
    ? series.scheduleRules
    : parseFallbackScheduleRules(series?.scheduleRaw);
  if (!rules.length) return [];

  const anchorMs = Date.parse(`${anchorDateIso || '2026-12-15'}T00:00:00Z`) || Date.now();
  const anchorDow = new Date(anchorMs).getUTCDay();
  const byParisDay = new Map();

  for (const rule of rules) {
    for (const utcDay of rule.days || []) {
      const offset = (utcDay - anchorDow + 7) % 7;
      const baseDayUtc = anchorMs + offset * DAY_MS;
      for (const {h, min} of rule.times || []) {
        const ts = baseDayUtc + h * 3_600_000 + min * 60_000;
        const parisDay = cap(parisDayNameFmt.format(new Date(ts)));
        const parisTime = formatClockParis(ts);
        const sortMin = Number(parisClockFmt.format(new Date(ts)).replace(':', ''));
        if (!byParisDay.has(parisDay)) byParisDay.set(parisDay, new Map());
        byParisDay.get(parisDay).set(parisTime, sortMin);
      }
    }
  }

  // Regrouper les jours partageant exactement les mêmes horaires (ex. « Mar. & Sam. · 16h 18h 20h 22h »).
  const dayOrder = ['Lun.', 'Mar.', 'Mer.', 'Jeu.', 'Ven.', 'Sam.', 'Dim.'];
  const entries = [...byParisDay.entries()]
    .map(([day, map]) => ({
      day,
      times:[...map.entries()].sort((a, b) => a[1] - b[1]).map(([t]) => t)
    }))
    .sort((a, b) => dayOrder.indexOf(a.day) - dayOrder.indexOf(b.day));

  const grouped = [];
  for (const entry of entries) {
    const signature = entry.times.join('|');
    const existing = grouped.find(g => g.signature === signature);
    if (existing) existing.days.push(entry.day);
    else grouped.push({days:[entry.day], times:entry.times, signature});
  }
  return grouped.map(g => ({
    dayLabel:g.days.join(' & '),
    times:g.times
  }));
}

function parisStartsByDay(starts) {
  if (!Array.isArray(starts) || !starts.length) return [];
  const groups = new Map();
  for (const ts of [...starts].sort((a, b) => a - b)) {
    const key = parisDayKeyFmt.format(new Date(ts));
    if (!groups.has(key)) groups.set(key, {dayLabel:cap(parisShortDayDateFmt.format(new Date(ts))), times:[]});
    groups.get(key).times.push(formatClockParis(ts));
  }
  return [...groups.values()];
}

function formatWeeklyScheduleFr(race, weekStart) {
  const dated = parisStartsByDay(race.starts);
  if (dated.length) {
    return dated.map(g => `<span class="lmu-solo-slot-pill"><strong>${esc(g.dayLabel)}</strong><span>${esc(g.times.join(' · '))}</span></span>`).join('');
  }
  const days = Array.isArray(race.scheduleDays) && race.scheduleDays.length
    ? race.scheduleDays.map(d => WEEKDAY_FR_SHORT[d]).filter(Boolean).join(', ')
    : '';
  const cadenceRaw = String(race.cadence || race.scheduleSummary || '').trim();
  if (!cadenceRaw) return '';
  let cadenceFr = '';
  const everyFrom = cadenceRaw.match(/every\s+(\d+)\s*h\s+from\s+(\d{2}):?(\d{2})/i);
  if (everyFrom) {
    const anchor = Date.parse(`${weekStart || '2026-12-15'}T${everyFrom[2]}:${everyFrom[3]}:00Z`);
    const parisStart = Number.isFinite(anchor) ? formatClockParis(anchor) : `${everyFrom[2]}h${everyFrom[3]}`;
    cadenceFr = `toutes les ${everyFrom[1]} h dès ${parisStart} (Paris)`;
  } else if (/every\s+hour/i.test(cadenceRaw)) {
    cadenceFr = 'toutes les heures (Paris)';
  } else {
    const everyM = cadenceRaw.match(/every\s+(\d+)\s*(?:min|m)\b/i)?.[1];
    cadenceFr = everyM ? `toutes les ${everyM} min` : cadenceRaw;
  }
  const label = [days, cadenceFr].filter(Boolean).join(' · ');
  return `<span class="lmu-solo-slot-pill"><strong>${esc(days || 'Créneaux')}</strong><span>${esc(cadenceFr || label)}</span></span>`;
}

function renderCategories(categories) {
  const list = Array.isArray(categories) ? categories : [];
  if (!list.length) return '';
  return `<div class="event-category-badges lmu-solo-cats">${list.map(cat => badge(cat, 'lmu')).join('')}</div>`;
}

function renderParisGroupsMarkup(groups) {
  if (!groups.length) return '';
  return `<div class="lmu-solo-slots">${groups.map(g =>
    `<span class="lmu-solo-slot-pill"><strong>${esc(g.dayLabel)}</strong><span>${esc(g.times.join(' · '))}</span></span>`
  ).join('')}</div>`;
}

function infoChip(iconKey, label, value, tip = '') {
  if (!value) return '';
  const iconSvg = RACE_INFO_ICONS[iconKey] || '';
  return `<div class="lmu-solo-spec" ${tip ? `data-tip="${esc(tip)}"` : ''}>
    <span class="lmu-solo-spec-label">${iconSvg}<span>${esc(label)}</span></span>
    <strong class="lmu-solo-spec-value">${esc(value)}</strong>
  </div>`;
}

function raceMiniMeta(race) {
  const items = [];
  if (race.grid) items.push(`<span class="lmu-solo-mini-chip">${RACE_INFO_ICONS.grid}<b>${race.grid}</b></span>`);
  if (race.tyres) items.push(`<span class="lmu-solo-mini-chip">${RACE_INFO_ICONS.tyres}<b>${race.tyres} pneus</b></span>`);
  const limits = translateTrackLimits(race.trackLimits || race.trackLimitsRaw);
  if (limits) items.push(`<span class="lmu-solo-mini-chip">${RACE_INFO_ICONS.trackLimits}<b>${esc(limits)}</b></span>`);
  if (race.weather) {
    const wLabel = race.weather === 'rain' ? 'Pluie' : race.weather === 'mixed' ? 'Variable' : 'Sec';
    items.push(`<span class="lmu-solo-mini-chip">${RACE_INFO_ICONS[race.weather] || RACE_INFO_ICONS.weather}<b>${wLabel}</b></span>`);
  }
  return items.length ? `<div class="lmu-solo-mini-row">${items.join('')}</div>` : '';
}

function renderRaceCard(race, rankKey, badgeLabel, weekStart, indexKey) {
  const previewCls = endurancePreviewClass({circuit:race.circuit}, 'lmu');
  const srText = translateRequirement(race.requirement, rankKey === 'bronze' ? 'SR Bronze' : rankKey === 'silver' ? 'SR Argent' : rankKey === 'gold' ? 'SR Or' : 'Solo');
  const setupText = translateSetup(race.setup);
  const cadenceText = race.every ? translateCadence('', race.every) : '';
  const weeklySchedule = badgeLabel === 'Hebdo' ? formatWeeklyScheduleFr(race, weekStart) : '';

  return `<button type="button" class="lmu-solo-card is-${rankKey}${previewCls}" data-lmu-open-race="${esc(indexKey)}">
    <span class="lmu-solo-card-inner">
      <span class="lmu-solo-card-top">
        <span class="lmu-solo-card-tags">
          <span class="lmu-solo-rank-pill is-${rankKey}">${esc(badgeLabel)}</span>
          <span class="lmu-solo-sr-pill">${esc(srText)}</span>
        </span>
        <span class="lmu-solo-duration-pill">${esc(formatDuration(race.durationMinutes))}</span>
      </span>
      <span class="lmu-solo-card-head">
        <strong class="lmu-solo-name">${esc(race.name)}</strong>
        <span class="lmu-solo-track">${esc(trackTitle(race))}</span>
      </span>
      ${renderCategories(race.categories)}
      ${weeklySchedule ? `<div class="lmu-solo-slots">${weeklySchedule}</div>` : cadenceText ? `<span class="lmu-solo-cadence-line">Départ ${esc(cadenceText.toLowerCase())}${setupText ? ` · ${esc(setupText)}` : ''}</span>` : setupText ? `<span class="lmu-solo-cadence-line">${esc(setupText)}</span>` : ''}
      ${raceMiniMeta(race)}
      <span class="lmu-solo-card-foot">
        <span>${race.fuelNote ? esc(translateFuel(race.fuelNote)) : 'Lecture seule · sans inscription'}</span>
        <span class="lmu-solo-card-cta">Voir la fiche →</span>
      </span>
    </span>
  </button>`;
}

function pickCurrentRound(rounds, now = Date.now()) {
  if (!Array.isArray(rounds) || !rounds.length) return null;
  return rounds.find(r => weekStatus(r.weekStart, now) === 'En cours')
    || rounds.find(r => weekStatus(r.weekStart, now) === 'À venir')
    || rounds.at(-1);
}

function renderSoloChampCard(series, season, idx) {
  const rounds = Array.isArray(series.rounds) ? series.rounds : [];
  const cur = pickCurrentRound(rounds) || rounds[0] || {};
  const status = cur.weekStart ? weekStatus(cur.weekStart) : '';
  const previewCls = endurancePreviewClass({circuit:cur.circuit}, 'lmu');
  const srText = translateRequirement(series.requirement, 'SR requis');
  const srRank = rankFromRequirement(series.requirement, 'platinum');
  const groups = parisScheduleGroups(series, cur.weekStart || season?.startDate);
  const limits = translateTrackLimits(series.trackLimitsRaw || series.trackLimits);
  const miniBits = [
    series.tyres ? `${series.tyres} pneus` : '',
    limits ? `Limites : ${limits}` : '',
    series.attempts ? `${series.attempts} tentatives` : '',
    series.dropRounds ? `${series.dropRounds} manches joker` : ''
  ].filter(Boolean);

  return `<button type="button" class="lmu-solo-card is-platinum${previewCls}" data-lmu-open-champ="${idx}">
    <span class="lmu-solo-card-inner">
      <span class="lmu-solo-card-top">
        <span class="lmu-solo-card-tags">
          <span class="lmu-solo-rank-pill is-platinum">Championnat · Manche ${cur.weekNumber || 1}/${series.totalRounds || rounds.length || 8}</span>
          <span class="lmu-solo-sr-pill is-${srRank}">${esc(srText)}</span>
          ${status === 'En cours' ? '<span class="lmu-solo-live-pill">En cours</span>' : ''}
        </span>
        <span class="lmu-solo-duration-pill">${esc(formatDuration(cur.durationMinutes || series.durationMinutes))}</span>
      </span>
      <span class="lmu-solo-card-head">
        <strong class="lmu-solo-name">${esc(series.name)}</strong>
        <span class="lmu-solo-track">${cur.weekStart ? `${status === 'En cours' ? 'Cette semaine' : 'Prochaine manche'} : ` : ''}${esc(trackTitle(cur))}${cur.weekStart ? ` · ${esc(roundDateRange(cur.weekStart))}` : ''}</span>
      </span>
      ${renderCategories(series.categories)}
      ${renderParisGroupsMarkup(groups)}
      <span class="lmu-solo-card-foot">
        <span>${esc(miniBits.join(' · ') || 'Saison complète')}</span>
        <span class="lmu-solo-card-cta">Voir les ${series.totalRounds || rounds.length || 8} manches →</span>
      </span>
    </span>
  </button>`;
}

function renderTeamChampSection(teamList, season) {
  if (!Array.isArray(teamList) || !teamList.length) return '';
  return teamList.map(team => {
    const groups = parisScheduleGroups(team, team.rounds?.[0]?.weekStart || season?.startDate);
    const sessions = translateSessionLengths(team.sessionLengths);
    const srText = translateRequirement(team.requirement);
    const tyresText = translateTyresRaw(team.tyresRaw);
    const roundsMarkup = (team.rounds || []).map((r, i) => {
      const previewCls = endurancePreviewClass({circuit:r.circuit}, 'lmu');
      const st = r.weekStart ? weekStatus(r.weekStart) : '';
      const firstStart = Array.isArray(r.starts) && r.starts.length ? r.starts[0] : null;
      const dateStr = firstStart ? cap(parisShortDayDateFmt.format(new Date(firstStart))) : roundDateRange(r.weekStart);
      const href = r.eventId ? eventHref('lmu', r.eventId) : '/lmu/#accueil';
      return `<a class="lmu-solo-team-round is-platinum${previewCls}" href="${esc(href)}">
        <span class="lmu-solo-team-round-inner">
          <span class="lmu-solo-round-kicker">Manche ${i + 1}/${team.rounds.length}${r.weekNumber ? ` · Semaine ${r.weekNumber}` : ''} · ${esc(dateStr)}${st === 'En cours' ? ' · En cours' : ''}</span>
          <strong>${esc(r.title || trackTitle(r))}</strong>
          <span class="lmu-solo-round-track">${esc(trackTitle(r))} · ${esc(formatDuration(r.durationMinutes))}</span>
          <span class="lmu-solo-card-cta">${r.eventId ? 'Ouvrir la fiche Endurance (inscriptions) →' : 'Voir dans le calendrier Endurance →'}</span>
        </span>
      </a>`;
    }).join('');

    return `<section class="lmu-solo-team-box">
      <div class="lmu-solo-team-head">
        <div>
          <div class="lmu-solo-card-tags">
            <span class="lmu-solo-rank-pill is-platinum">Championnat Équipe</span>
            <span class="lmu-solo-live-pill">Inscriptions dans le calendrier Endurance</span>
          </div>
          <h3>${esc(team.name)} · ${team.rounds?.length || 0} manches d’endurance</h3>
          <p class="lmu-solo-rules">${esc([srText, sessions, tyresText].filter(Boolean).join(' · '))}</p>
        </div>
        ${renderCategories(team.categories)}
      </div>
      ${groups.length ? `<div class="lmu-solo-team-slots">${renderParisGroupsMarkup(groups)}</div>` : ''}
      <div class="lmu-solo-team-grid">${roundsMarkup}</div>
    </section>`;
  }).join('');
}

function renderRaceDetail(race, rankKey, badgeLabel, weekStart) {
  const panoCls = endurancePanoramaClass({circuit:race.circuit}, 'lmu');
  const srText = translateRequirement(race.requirement, rankKey === 'bronze' ? 'SR Bronze' : rankKey === 'silver' ? 'SR Argent' : rankKey === 'gold' ? 'SR Or' : 'Solo');
  const setupText = translateSetup(race.setup);
  const assistsText = translateAssists(race.assists);
  const limitsText = translateTrackLimits(race.trackLimits || race.trackLimitsRaw);
  const fuelText = translateFuel(race.fuelNote || race.fuelRaw);
  const warmersText = race.tyreWarmers === true ? 'Activées' : race.tyreWarmers === false ? 'Désactivées' : '';
  const weatherLabel = race.weather === 'rain' ? 'Pluie' : race.weather === 'mixed' ? 'Variable' : race.weather === 'dry' ? 'Sec' : '';
  const weatherFull = [weatherLabel, race.weatherNote].filter(Boolean).join(' · ');
  const scheduleMarkup = badgeLabel === 'Hebdo'
    ? formatWeeklyScheduleFr(race, weekStart)
    : `<span class="lmu-solo-slot-pill"><strong>Cadence</strong><span>${esc(translateCadence('', race.every) || 'Départs réguliers')}</span></span>`;

  return `<div class="lmu-solo-detail-wrap">
    <button type="button" class="secondary-button lmu-solo-back" data-lmu-back>← Retour aux courses de la semaine</button>
    <article class="lmu-solo-detail is-${rankKey}">
      <header class="lmu-solo-detail-hero${panoCls}">
        <div class="lmu-solo-detail-copy">
          <div class="lmu-solo-card-tags">
            <span class="lmu-solo-rank-pill is-${rankKey}">LMU · ${esc(badgeLabel)} Solo</span>
            <span class="lmu-solo-sr-pill">${esc(srText)}</span>
            <span class="lmu-solo-readonly-pill">Lecture seule · sans inscription</span>
          </div>
          <h2 class="lmu-solo-detail-title">${esc(race.name)}</h2>
          <p class="lmu-solo-detail-track">${esc(trackTitle(race))} · <strong>${esc(formatDuration(race.durationMinutes))}</strong></p>
          ${renderCategories(race.categories)}
        </div>
        ${race.circuit ? `<div class="lmu-solo-detail-map">${circuitVisual(race.circuit, 'lmu')}</div>` : ''}
      </header>
      <div class="lmu-solo-detail-body">
        <section class="lmu-solo-detail-section">
          <h3>Horaires (heure de Paris)</h3>
          <div class="lmu-solo-slots">${scheduleMarkup}</div>
        </section>
        <section class="lmu-solo-detail-section">
          <h3>Paramètres & règlement de la course</h3>
          <div class="lmu-solo-spec-grid">
            ${infoChip('grid', 'Grille par split', translateSplitSize('', race.grid))}
            ${infoChip('tyres', 'Pneus disponibles', race.tyres ? `${race.tyres} pneus` : '')}
            ${infoChip('trackLimits', 'Limites de piste', limitsText || 'Normales')}
            ${infoChip('fairShare', 'Réglages', setupText || 'Officiel')}
            ${warmersText ? infoChip('tyres', 'Couvertures chauffantes', warmersText) : ''}
            ${assistsText ? infoChip('fairShare', 'Aides au pilotage', assistsText) : ''}
            ${weatherFull ? infoChip(race.weather || 'weather', 'Météo prévue', weatherFull) : ''}
          </div>
          ${fuelText ? `<p class="lmu-solo-fuel-box"><strong>Carburant / Énergie :</strong> ${esc(fuelText)}</p>` : ''}
        </section>
      </div>
    </article>
  </div>`;
}

function renderChampDetail(series, season) {
  const rounds = Array.isArray(series.rounds) ? series.rounds : [];
  const cur = pickCurrentRound(rounds) || rounds[0] || {};
  const panoCls = endurancePanoramaClass({circuit:cur.circuit}, 'lmu');
  const srText = translateRequirement(series.requirement, 'SR requis');
  const srRank = rankFromRequirement(series.requirement, 'platinum');
  const groups = parisScheduleGroups(series, cur.weekStart || season?.startDate);
  const sessionsFr = translateSessionLengths(series.sessionLengths);
  const fuelFr = translateFuel(series.fuelRaw || series.fuelNote);
  const limitsFr = translateTrackLimits(series.trackLimitsRaw || series.trackLimits);
  const rangeStr = seasonRangeText(season);

  const roundsHtml = rounds.map(r => {
    const st = r.weekStart ? weekStatus(r.weekStart) : '';
    const isCurrent = st === 'En cours';
    const isPast = st === 'Passée';
    const previewCls = endurancePreviewClass({circuit:r.circuit}, 'lmu');
    return `<div class="lmu-solo-round-row${isCurrent ? ' is-current' : isPast ? ' is-past' : ''}${previewCls}">
      <div class="lmu-solo-round-row-inner">
        <div class="lmu-solo-round-head">
          <span class="lmu-solo-round-num">Manche ${r.weekNumber || '?'}</span>
          <span class="lmu-solo-round-dates">${esc(roundDateRange(r.weekStart))}</span>
          ${isCurrent ? '<span class="lmu-solo-live-pill">En cours</span>' : isPast ? '<span class="lmu-solo-past-pill">Terminée</span>' : ''}
        </div>
        <strong class="lmu-solo-round-circuit">${esc(trackTitle(r))}</strong>
        <span class="lmu-solo-round-dur">${esc(formatDuration(r.durationMinutes || series.durationMinutes))}</span>
      </div>
    </div>`;
  }).join('');

  return `<div class="lmu-solo-detail-wrap">
    <button type="button" class="secondary-button lmu-solo-back" data-lmu-back>← Retour aux championnats${season?.season ? ` · Saison ${season.season}` : ''}</button>
    <article class="lmu-solo-detail is-platinum">
      <header class="lmu-solo-detail-hero${panoCls}">
        <div class="lmu-solo-detail-copy">
          <div class="lmu-solo-card-tags">
            <span class="lmu-solo-rank-pill is-platinum">Saison ${esc(season?.season || '?')} · RaceControl Pro / Pro+</span>
            <span class="lmu-solo-sr-pill is-${srRank}">${esc(srText)}</span>
            ${cur.weekNumber ? `<span class="lmu-solo-live-pill">Manche ${cur.weekNumber}/${series.totalRounds || rounds.length}</span>` : ''}
          </div>
          <h2 class="lmu-solo-detail-title">${esc(series.name)}</h2>
          <p class="lmu-solo-detail-track">Course de <strong>${esc(formatDuration(series.durationMinutes))}</strong> · ${series.totalRounds || rounds.length} manches${rangeStr ? ` ${esc(rangeStr)}` : ''}</p>
          ${renderCategories(series.categories)}
        </div>
        ${cur.circuit ? `<div class="lmu-solo-detail-map">${circuitVisual(cur.circuit, 'lmu')}</div>` : ''}
      </header>
      <div class="lmu-solo-detail-body">
        <section class="lmu-solo-detail-section">
          <h3>Créneaux hebdomadaires (heure de Paris)</h3>
          ${renderParisGroupsMarkup(groups)}
          ${sessionsFr ? `<p class="lmu-solo-rules">${esc(sessionsFr)}</p>` : ''}
        </section>
        <section class="lmu-solo-detail-section">
          <h3>Règlement officiel du championnat</h3>
          <div class="lmu-solo-spec-grid">
            ${infoChip('fairShare', 'Réglages', translateSetup(series.setup) || 'Réglages ouverts')}
            ${infoChip('tyres', 'Pneus (qualifs + course)', translateTyresRaw(series.tyresRaw, series.tyres))}
            ${infoChip('trackLimits', 'Limites de piste', limitsFr)}
            ${infoChip('grid', 'Taille de grille', translateSplitSize(series.splitSize))}
            ${series.attempts ? infoChip('fairShare', 'Tentatives par manche', `${series.attempts} tentatives`) : ''}
            ${series.dropRounds ? infoChip('fairShare', 'Manches joker', `${series.dropRounds} manches joker`) : ''}
          </div>
          ${fuelFr ? `<p class="lmu-solo-fuel-box"><strong>Carburant / Énergie :</strong> ${esc(fuelFr)}</p>` : ''}
        </section>
        <section class="lmu-solo-detail-section">
          <h3>Calendrier complet de la saison (${rounds.length} manches)</h3>
          <div class="lmu-solo-rounds-grid">${roundsHtml}</div>
        </section>
      </div>
    </article>
  </div>`;
}

function buildWeeklyRaceIndex(week) {
  const index = new Map();
  if (!week) return index;
  for (const key of ['bronze', 'silver', 'gold']) {
    const races = week.daily?.[key]?.races || [];
    races.forEach((race, i) => index.set(`${key}:${i}`, {race, rank:key, badgeLabel:'Daily'}));
  }
  (week.weekly || []).forEach((race, i) => {
    const rank = rankFromRequirement(race.requirement, 'silver');
    index.set(`weekly:${i}`, {race, rank, badgeLabel:'Hebdo'});
  });
  return index;
}

function renderWeeklyTab(weeks) {
  const populatedWeeks = weeks.filter(hasWeeklyContent);
  const availableWeeks = populatedWeeks.length ? populatedWeeks : weeks;
  if (!selectedWeek || !availableWeeks.some(w => w.weekStart === selectedWeek)) {
    selectedWeek = pickDefaultWeek(availableWeeks);
  }
  const active = availableWeeks.find(w => w.weekStart === selectedWeek) || availableWeeks[0];
  if (!active || !hasWeeklyContent(active)) {
    return `<div class="lmu-solo-empty-card">
      <p><strong>Aucune course Daily ou Hebdomadaire Solo n’est encore synchronisée.</strong></p>
      <p>Les championnats de la saison complète sont déjà consultables dans l’onglet <strong>Championnats</strong> ci-dessus. Pour afficher aussi les courses Daily (Bronze / Argent / Or) et Hebdomadaires, un gestionnaire de plateforme peut activer le salon Discord suivi LMU ou utiliser le copier-coller dans <strong>Administration → Plateforme → Synchronisation LMU</strong>.</p>
    </div>`;
  }

  const weekButtons = availableWeeks.map(w => {
    const st = weekStatus(w.weekStart);
    return `<button type="button" class="lmu-solo-chip" data-lmu-week="${esc(w.weekStart)}" aria-pressed="${w.weekStart === active.weekStart}">${esc(weekLabel(w.weekStart))}${st ? ` <small>${esc(st)}</small>` : ''}</button>`;
  }).join('');

  const tierButtons = [
    ['all', 'Toutes'],
    ['bronze', 'Débutant (Bronze)'],
    ['silver', 'Intermédiaire (Argent)'],
    ['gold', 'Avancé (Or)'],
    ['weekly', 'Hebdo Solo']
  ].map(([k, label]) =>
    `<button type="button" class="lmu-solo-chip is-tier-${k}" data-lmu-tier="${k}" aria-pressed="${tierFilter === k}">${esc(label)}</button>`
  ).join('');

  const blocks = [];
  const tiers = [
    ['bronze', 'Débutant · SR Bronze', active.daily?.bronze],
    ['silver', 'Intermédiaire · SR Argent', active.daily?.silver],
    ['gold', 'Avancé · SR Or', active.daily?.gold]
  ];
  for (const [key, title, group] of tiers) {
    if (!group?.races?.length) continue;
    if (tierFilter !== 'all' && tierFilter !== key) continue;
    const cadence = translateCadence(group.cadence);
    const rules = formatTierRules(group);
    blocks.push(`<section class="lmu-solo-section">
      <div class="lmu-solo-section-head">
        <h2><span class="lmu-solo-tier-dot is-${key}" aria-hidden="true"></span>${esc(title)}${cadence ? `<span class="lmu-solo-cadence">${esc(cadence)}</span>` : ''}</h2>
        ${rules ? `<p class="lmu-solo-rules">${esc(rules)}</p>` : ''}
      </div>
      <div class="lmu-solo-grid">${group.races.map((race, i) => renderRaceCard(race, key, 'Daily', active.weekStart, `${key}:${i}`)).join('')}</div>
    </section>`);
  }

  if (tierFilter === 'all' || tierFilter === 'weekly') {
    const list = active.weekly || [];
    blocks.push(`<section class="lmu-solo-section">
      <div class="lmu-solo-section-head">
        <h2><span class="lmu-solo-tier-dot is-silver" aria-hidden="true"></span>Courses hebdomadaires (Solo)</h2>
        <p class="lmu-solo-rules">Créneaux officiels convertis à l’heure de Paris · lecture seule</p>
      </div>
      ${list.length
        ? `<div class="lmu-solo-grid">${list.map((race, i) => renderRaceCard(race, rankFromRequirement(race.requirement, 'silver'), 'Hebdo', active.weekStart, `weekly:${i}`)).join('')}</div>`
        : '<p class="lmu-solo-empty">Aucune course hebdomadaire Solo annoncée sur cette semaine.</p>'}
    </section>`);
  }

  return `<div class="lmu-solo-toolbar">
      <div class="lmu-solo-weeks" role="group" aria-label="Semaines disponibles">${weekButtons}</div>
      <div class="lmu-solo-tiers" role="group" aria-label="Niveau Safety Rating">${tierButtons}</div>
    </div>
    <div class="lmu-solo-content">${blocks.join('') || '<p class="lmu-solo-empty">Aucune course pour ce filtre.</p>'}</div>`;
}

function renderChampionshipsTab(season) {
  const soloSeries = season?.soloChampionships || [];
  const teamSeries = season?.teamChampionships || [];
  if (!soloSeries.length && !teamSeries.length) {
    return `<div class="lmu-solo-empty-card">
      <p><strong>Aucun championnat de saison n’est encore synchronisé.</strong></p>
      <p>Un gestionnaire de plateforme peut lancer la synchronisation LMU dans <strong>Administration → Plateforme</strong>.</p>
    </div>`;
  }
  const rangeStr = seasonRangeText(season);
  return `<section class="lmu-solo-season-banner is-platinum">
      <div>
        <h2>Championnats en ligne${season.season ? ` · Saison ${esc(season.season)}` : ''}</h2>
        <p class="lmu-solo-rules">${rangeStr ? `Saison complète ${esc(rangeStr)} · ` : ''}Clique sur un championnat Solo pour ouvrir ses 8 manches et son règlement complet.</p>
      </div>
      <span class="lmu-solo-rank-pill is-platinum">${soloSeries.length} série${soloSeries.length > 1 ? 's' : ''} Solo${teamSeries.length ? ` · ${teamSeries.length} Équipe` : ''}</span>
    </section>
    ${soloSeries.length ? `<section class="lmu-solo-section">
      <div class="lmu-solo-section-head">
        <h2><span class="lmu-solo-tier-dot is-platinum" aria-hidden="true"></span>Championnats Solo (saison complète)</h2>
        <p class="lmu-solo-rules">RaceControl Pro / Pro+ · horaires convertis à l’heure de Paris</p>
      </div>
      <div class="lmu-solo-grid is-champs">${soloSeries.map((s, idx) => renderSoloChampCard(s, season, idx)).join('')}</div>
    </section>` : ''}
    ${renderTeamChampSection(teamSeries, season)}`;
}

function draw() {
  if (state.page !== 'lmu-solo') return;
  const weeks = data?.weeks || [];
  const season = data?.season || null;
  const updated = data?.updatedAt ? `Mis à jour le ${fullDateFmt.format(data.updatedAt)}` : '';
  state.lmuSoloTab = activeTab;

  let body = '';
  if (loading && !data) {
    body = '<p class="lmu-solo-empty" role="status">Chargement des courses Solo LMU…</p>';
  } else if (loadError) {
    body = `<p class="lmu-solo-empty" role="alert">${esc(loadError)}</p>`;
  } else if (detailView) {
    if (detailView.kind === 'race') {
      body = renderRaceDetail(detailView.race, detailView.rank, detailView.badgeLabel, selectedWeek);
    } else if (detailView.kind === 'champ') {
      body = renderChampDetail(detailView.series, season);
    }
  } else if (activeTab === 'championships') {
    body = renderChampionshipsTab(season);
  } else {
    body = renderWeeklyTab(weeks);
  }

  const tabsMarkup = detailView ? '' : `<div class="lmu-solo-tabs" role="tablist" aria-label="Sections Courses Solo LMU">
      <button type="button" role="tab" class="lmu-solo-tab" data-lmu-tab="weekly" aria-selected="${activeTab === 'weekly'}">Courses de la semaine</button>
      <button type="button" role="tab" class="lmu-solo-tab is-platinum" data-lmu-tab="championships" aria-selected="${activeTab === 'championships'}">Championnats${season?.season ? ` · Saison ${esc(season.season)}` : ''}</button>
    </div>`;

  app.innerHTML = `<section class="lmu-solo-page">
    <header class="lmu-solo-head">
      <div>
        <span class="lmu-solo-kicker"><span class="lmu-solo-sim-tag">LMU</span><span>Module d’information · Lecture seule · Heure de Paris</span></span>
        <h1 class="lmu-solo-title">Courses Solo LMU</h1>
        <p class="lmu-solo-sub">${updated ? `${esc(updated)} · ` : ''}Courses de la semaine (Bronze / Argent / Or) et Championnats officiels en français.</p>
      </div>
    </header>
    ${tabsMarkup}
    ${body}
  </section>`;
  notifyRender('lmu-solo');
}

export async function renderLmuWeeklySolo({tab = ''} = {}) {
  state.page = 'lmu-solo';
  if (tab === 'championships' || tab === 'weekly') {
    activeTab = tab;
    detailView = null;
  }
  loading = true;
  loadError = '';
  draw();
  try {
    data = await api('/api/lmu/weekly-solo');
    // Si aucune course Daily/Weekly n'est encore synchronisée mais que la saison Championnats est prête, ouvrir directement Championnats par défaut.
    if (!tab && !detailView && activeTab === 'weekly' && !(data.weeks || []).some(hasWeeklyContent) && data.season?.soloChampionships?.length) {
      activeTab = 'championships';
    }
  } catch (error) {
    loadError = error?.message || 'Impossible de charger les courses Solo LMU.';
  } finally {
    loading = false;
    draw();
  }
}

document.addEventListener('click', event => {
  if (state.page !== 'lmu-solo') return;
  const tabBtn = event.target.closest('[data-lmu-tab]');
  if (tabBtn) {
    activeTab = tabBtn.dataset.lmuTab === 'championships' ? 'championships' : 'weekly';
    detailView = null;
    draw();
    return;
  }
  const backBtn = event.target.closest('[data-lmu-back]');
  if (backBtn) {
    detailView = null;
    draw();
    return;
  }
  const weekBtn = event.target.closest('[data-lmu-week]');
  if (weekBtn) {
    selectedWeek = weekBtn.dataset.lmuWeek || '';
    draw();
    return;
  }
  const tierBtn = event.target.closest('[data-lmu-tier]');
  if (tierBtn) {
    tierFilter = tierBtn.dataset.lmuTier || 'all';
    draw();
    return;
  }
  const raceBtn = event.target.closest('[data-lmu-open-race]');
  if (raceBtn) {
    const weeks = data?.weeks || [];
    const active = weeks.find(w => w.weekStart === selectedWeek) || weeks[0];
    const index = buildWeeklyRaceIndex(active);
    const found = index.get(raceBtn.dataset.lmuOpenRace);
    if (found) {
      detailView = {kind:'race', ...found};
      draw();
      app.scrollIntoView({block:'start'});
    }
    return;
  }
  const champBtn = event.target.closest('[data-lmu-open-champ]');
  if (champBtn) {
    const series = (data?.season?.soloChampionships || [])[Number(champBtn.dataset.lmuOpenChamp)];
    if (series) {
      detailView = {kind:'champ', series};
      draw();
      app.scrollIntoView({block:'start'});
    }
  }
});
