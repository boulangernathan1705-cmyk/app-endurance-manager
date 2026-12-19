// Module « Courses Solo LMU » (activable par communauté, lecture seule, sans inscription).
// Réutilise la DA et les composants natifs de la liste du Calendrier (.tdz-agenda, .week-block.calendar-universal-card)
// et du bandeau de fiche Endurance (.endurance-detail-hero), avec accents Bronze / Argent / Or / Platine.

import {app, state, activeGame, api, esc, badge, circuitLabel, circuitVisual, notifyRender} from './core.mjs';
import {enduranceArtwork, enduranceCardDuration, enduranceCardIdentity, enduranceHeader, endurancePanoramaClass, endurancePreviewClass} from '../endurance-card.mjs';
import {RACE_INFO_ICONS} from './race-info.mjs';
import {eventHref} from '../event-links.mjs';

const DAY_MS = 86_400_000;
const dayFmt = new Intl.DateTimeFormat('fr-FR', {day:'numeric', month:'short', timeZone:'Europe/Paris'});
const longDateFmt = new Intl.DateTimeFormat('fr-FR', {day:'numeric', month:'long', year:'numeric', timeZone:'Europe/Paris'});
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
let detailView = null; // null | {kind:'race', race, rank, badgeLabel} | {kind:'champ', series}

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

function hasWeeklyContent(week) {
  if (!week) return false;
  const dailyCount = ['bronze', 'silver', 'gold'].reduce((n, k) => n + (week.daily?.[k]?.races?.length || 0), 0);
  return dailyCount > 0 || (week.weekly?.length || 0) > 0;
}

function pickDefaultWeek(weeks) {
  if (!weeks.length) return '';
  const now = Date.now();
  const populated = weeks.filter(hasWeeklyContent);
  const pool = populated.length ? populated : weeks;
  return pool.find(w => weekStatus(w.weekStart, now) === 'En cours')?.weekStart
    || pool.find(w => weekStatus(w.weekStart, now) === 'À venir')?.weekStart
    || pool.at(-1).weekStart;
}

function trackTitle(item) {
  if (item?.circuit) {
    const label = circuitLabel(item.circuit, 'lmu');
    if (label && label !== item.circuit && label !== 'Circuit à préciser') return label;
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
  if (/lineup\s+bronze\s*2/i.test(s)) return 'Équipage SR Bronze 2';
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
  if (s === 'high' || /high\s+assists/.test(s)) return 'Aides élevées';
  if (s === 'low' || /low\s+assists/.test(s)) return 'Aides faibles';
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

function canonicalTrackLimits(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s.includes('strict')) return 'strict';
  if (s.includes('normal') || s.includes('default')) return 'normal';
  return '';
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
  return s;
}

function translateCadence(raw, every) {
  const token = String(every || '').trim();
  if (token) return `Toutes les ${token.replace(/\s*(min|m|h|hr)$/i, (_, unit) => /^h/i.test(unit) ? ' h' : ' min')}`;
  const s = String(raw || '').trim();
  if (!s) return '';
  return s.replace(/^(?:starts\s+)?every\s+/i, 'Toutes les ').replace(/Toutes les\s*/i, 'Toutes les ').replace(/(\d+)\s*(min|m|h)\b/gi, (_, n, unit) => n + (unit.toLowerCase() === 'h' ? ' h' : ' min'));
}

function translateRaceName(raw) {
  return String(raw || '')
    .replace(/\bFixed\b/g, 'Fixe')
    .replace(/\bWEC Weekly\b/gi, 'WEC Hebdo')
    .trim();
}

function commonValue(races, read) {
  const values = races.map(read);
  return values.length && values.every(value => value === values[0]) ? values[0] : '';
}

function dailyCadence(race, group) {
  return translateCadence('', race.every) || (!/\//.test(group?.cadence || '') ? translateCadence(group?.cadence) : '');
}

function tierCommon(group) {
  const races = group.races || [];
  return {
    cadence:commonValue(races, race => dailyCadence(race, group)),
    assists:commonValue(races, race => translateAssists(race.assists)),
    warmers:commonValue(races, race => race.tyreWarmers === true ? 'Couvertures chauffantes activées' : race.tyreWarmers === false ? 'Sans couvertures chauffantes' : '')
  };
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
  return grouped.map(g => ({dayLabel:g.days.join(' & '), times:g.times}));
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

function weeklyScheduleRows(race, weekStart) {
  const dated = parisStartsByDay(race.starts);
  if (dated.length) return dated;
  const days = Array.isArray(race.scheduleDays) && race.scheduleDays.length
    ? race.scheduleDays.map(d => WEEKDAY_FR_SHORT[d]).filter(Boolean).join(', ')
    : '';
  const cadenceRaw = String(race.cadence || race.scheduleSummary || '').trim();
  if (!cadenceRaw) return [];
  let cadenceFr = '';
  const everyFrom = cadenceRaw.match(/every\s+(\d+)\s*h\s+from\s+(\d{2}):?(\d{2})/i);
  if (everyFrom) {
    const anchor = Date.parse(`${weekStart || '2026-12-15'}T${everyFrom[2]}:${everyFrom[3]}:00Z`);
    const parisStart = Number.isFinite(anchor) ? formatClockParis(anchor) : `${everyFrom[2]}h${everyFrom[3]}`;
    cadenceFr = `toutes les ${everyFrom[1]} h dès ${parisStart}`;
  } else if (/every\s+hour/i.test(cadenceRaw)) {
    cadenceFr = 'toutes les heures';
  } else {
    const everyM = cadenceRaw.match(/every\s+(\d+)\s*(?:min|m)\b/i)?.[1];
    cadenceFr = everyM ? `toutes les ${everyM} min` : cadenceRaw;
  }
  return [{dayLabel:days || 'Créneaux', times:[cadenceFr]}];
}

function renderCalendarScheduleLine(groups, fallbackText = '') {
  const rows = groups?.length ? groups : fallbackText ? [{dayLabel:'', times:[fallbackText]}] : [];
  if (!rows.length) return '';
  return `<span class="week-endurance-schedule lmu-solo-schedule"><span class="week-block-plan">${rows.map(g =>
    `<span class="lmu-solo-schedule-row">${g.dayLabel ? `<strong>${esc(g.dayLabel)}</strong>` : ''}<span>${esc(g.times.join(' · '))}</span></span>`
  ).join('')}</span></span>`;
}

function renderSlotPills(groups, fallbackText = '') {
  if (Array.isArray(groups) && groups.length) {
    return groups.map(g =>
      `<span class="lmu-solo-slot-pill"><strong>${esc(g.dayLabel)}</strong><span>${esc(g.times.join(' · '))}</span></span>`
    ).join('');
  }
  if (!fallbackText) return '';
  return `<span class="lmu-solo-slot-pill"><strong>Cadence</strong><span>${esc(fallbackText)}</span></span>`;
}

function renderCalendarCategories(categories) {
  const list = Array.isArray(categories) ? categories : [];
  if (!list.length) return '';
  return `<span class="calendar-card-detail"><span class="calendar-card-categories" title="${esc(list.join(' · '))}">${list.map(cat => badge(cat, 'lmu', {compact:true})).join('')}</span></span>`;
}

function infoChip(iconKey, label, value) {
  if (!value) return '';
  const iconSvg = RACE_INFO_ICONS[iconKey] || '';
  return `<div class="lmu-solo-spec">
    <span class="lmu-solo-spec-label">${iconSvg}<span>${esc(label)}</span></span>
    <strong class="lmu-solo-spec-value">${esc(value)}</strong>
  </div>`;
}

function buildEventLike(item, fallbackDuration = null) {
  const trackLimits = canonicalTrackLimits(item.trackLimits || item.trackLimitsRaw);
  const grid = item.grid || Number(String(item.splitSize || '').match(/\b(\d{1,3})\b/)?.[1]) || undefined;
  const details = {};
  if (trackLimits) details.trackLimits = trackLimits;
  if (item.tyres) details.tyres = item.tyres;
  if (grid && grid >= 1 && grid <= 120) details.grid = grid;
  if (item.weather) details.weather = item.weather;
  if (item.weatherNote) details.weatherNote = item.weatherNote;
  return {
    name:translateRaceName(item.name || item.title || ''),
    circuit:item.circuit || '',
    durationMinutes:item.durationMinutes || fallbackDuration || 0,
    official:true,
    format:'solo',
    details
  };
}

// Carte course Daily / Hebdo : exactement le même gabarit .week-block.calendar-universal-card que le Calendrier.
function renderRaceCard(race, rankKey, badgeLabel, weekStart, indexKey, group = null, common = {}) {
  const ev = buildEventLike(race);
  const previewCls = endurancePreviewClass(ev, 'lmu');
  const srText = translateRequirement(race.requirement, rankKey === 'bronze' ? 'SR Bronze' : rankKey === 'silver' ? 'SR Argent' : rankKey === 'gold' ? 'SR Or' : 'Solo');
  const daily = badgeLabel === 'Daily';
  const baseSr = {bronze:'SR Bronze', silver:'SR Argent', gold:'SR Or'}[rankKey];
  const cadenceText = dailyCadence(race, group);
  const weeklyGroups = daily ? [] : weeklyScheduleRows(race, weekStart);
  const individualRules = daily ? [
    translateAssists(race.assists) !== common.assists ? translateAssists(race.assists) : '',
    (race.tyreWarmers === true ? 'Couvertures chauffantes activées' : race.tyreWarmers === false ? 'Sans couvertures chauffantes' : '') !== common.warmers
      ? (race.tyreWarmers === true ? 'Couvertures chauffantes activées' : race.tyreWarmers === false ? 'Sans couvertures chauffantes' : '') : ''
  ].filter(Boolean) : [];
  const rankTag = !daily || srText !== baseSr ? `<span class="lmu-solo-sr-tag is-${rankKey}">${esc(srText)}</span>` : '';

  return `<button type="button" class="week-block calendar-universal-card is-endurance is-lmu${previewCls} lmu-solo-card is-${rankKey}" data-lmu-open-race="${esc(indexKey)}">
    ${enduranceArtwork(ev, 'lmu')}
    <span class="week-block-body">
      <span class="calendar-card-top">
        <span class="calendar-card-identity">
          ${rankTag}
        </span>
        ${enduranceCardDuration(ev)}
      </span>
      <span class="calendar-card-main">
        <span class="week-block-title">
          <span class="week-block-name">${esc(ev.name)}</span>
          <span class="week-block-circuit">${esc(trackTitle(race))}</span>
        </span>
        ${renderCalendarCategories(race.categories)}
        ${individualRules.length ? `<span class="lmu-solo-fact-note">${esc(individualRules.join(' · '))}</span>` : ''}
      </span>
      ${renderCalendarScheduleLine(weeklyGroups, cadenceText !== common.cadence ? cadenceText : '')}
    </span>
  </button>`;
}

function pickCurrentRound(rounds, now = Date.now()) {
  if (!Array.isArray(rounds) || !rounds.length) return null;
  return rounds.find(r => weekStatus(r.weekStart, now) === 'En cours')
    || rounds.find(r => weekStatus(r.weekStart, now) === 'À venir')
    || rounds.at(-1);
}

// Carte Championnat Solo : même gabarit .week-block.calendar-universal-card (accent Platine).
function renderSoloChampCard(series, season, idx) {
  const rounds = Array.isArray(series.rounds) ? series.rounds : [];
  const cur = pickCurrentRound(rounds) || rounds[0] || {};
  const status = cur.weekStart ? weekStatus(cur.weekStart) : '';
  const ev = buildEventLike({...series, circuit:cur.circuit, durationMinutes:cur.durationMinutes || series.durationMinutes});
  const previewCls = endurancePreviewClass(ev, 'lmu');
  const srText = translateRequirement(series.requirement, 'SR requis');
  const srRank = rankFromRequirement(series.requirement, 'platinum');
  const groups = parisScheduleGroups(series, cur.weekStart || season?.startDate);
  const total = series.totalRounds || rounds.length;
  return `<button type="button" class="week-block calendar-universal-card is-endurance is-lmu${previewCls} lmu-solo-card is-platinum" data-lmu-open-champ="${idx}">
    ${enduranceArtwork(ev, 'lmu')}
    <span class="week-block-body">
      <span class="calendar-card-top">
        <span class="calendar-card-identity">
          <span class="lmu-solo-rank-pill is-platinum">${status === 'En cours' ? '<i class="lmu-solo-live-dot" aria-hidden="true"></i>' : ''}${cur.weekNumber && total ? `Manche ${cur.weekNumber}/${total}` : 'Championnat'}</span>
          <span class="lmu-solo-sr-tag is-${srRank}">${esc(srText)}</span>
        </span>
        ${enduranceCardDuration(ev)}
      </span>
      <span class="calendar-card-main">
        <span class="week-block-title">
          <span class="week-block-name">${esc(series.name)}</span>
          <span class="week-block-circuit">${esc(trackTitle(cur))}</span>
          ${cur.weekStart ? `<span class="lmu-solo-round-date">${esc(roundDateRange(cur.weekStart))}</span>` : ''}
        </span>
        ${renderCalendarCategories(series.categories)}
      </span>
      ${renderCalendarScheduleLine(groups)}
      <span class="week-block-facts">
        <span class="lmu-solo-card-cta">Voir le championnat →</span>
      </span>
    </span>
  </button>`;
}

// Section Championnat Équipe dans l'onglet Championnats : cartes natives liant directement vers la fiche Endurance.
function renderTeamChampSection(teamList, season) {
  if (!Array.isArray(teamList) || !teamList.length) return '';
  return teamList.map(team => {
    const groups = parisScheduleGroups(team, team.rounds?.[0]?.weekStart || season?.startDate);
    const sessions = translateSessionLengths(team.sessionLengths);
    const srText = translateRequirement(team.requirement);
    const tyresText = translateTyresRaw(team.tyresRaw);
    const roundsMarkup = (team.rounds || []).map((r, i) => {
      const ev = {name:r.title || trackTitle(r), circuit:r.circuit, durationMinutes:r.durationMinutes || 0, official:true, format:'endurance'};
      const previewCls = endurancePreviewClass(ev, 'lmu');
      const st = r.weekStart ? weekStatus(r.weekStart) : '';
      const firstStart = Array.isArray(r.starts) && r.starts.length ? r.starts[0] : null;
      const dateStr = firstStart ? cap(parisShortDayDateFmt.format(new Date(firstStart))) : roundDateRange(r.weekStart);
      const href = r.eventId ? eventHref('lmu', r.eventId) : '/lmu/#accueil';
      const roundStarts = parisStartsByDay(r.starts);
      return `<a class="week-block calendar-universal-card is-endurance is-lmu${previewCls} lmu-solo-card is-platinum" href="${esc(href)}">
        ${enduranceArtwork(ev, 'lmu')}
        <span class="week-block-body">
          <span class="calendar-card-top">
            <span class="calendar-card-identity">
              <span class="lmu-solo-rank-pill is-platinum">${st === 'En cours' ? '<i class="lmu-solo-live-dot" aria-hidden="true"></i>' : ''}Manche ${i + 1}/${team.rounds.length}</span>
              <span class="calendar-card-type">${enduranceCardIdentity(ev, 'lmu')}</span>
              <span class="lmu-solo-sr-tag is-platinum">${esc(dateStr)}</span>
            </span>
            ${enduranceCardDuration(ev)}
          </span>
          <span class="calendar-card-main">
            <span class="week-block-title">
              <span class="week-block-name">${esc(ev.name)}</span>
              <span class="week-block-circuit">${esc(trackTitle(r))}</span>
            </span>
            ${renderCalendarCategories(team.categories)}
          </span>
          ${renderCalendarScheduleLine(roundStarts.length ? roundStarts : groups)}
          <span class="week-block-facts">
            <span class="lmu-solo-fact-note">Inscriptions sur le calendrier Endurance</span>
            <span class="lmu-solo-card-cta">${r.eventId ? 'Fiche Endurance →' : 'Calendrier →'}</span>
          </span>
        </span>
      </a>`;
    }).join('');

    return `<section class="tdz-agenda-day lmu-solo-group is-platinum">
      <h2 class="tdz-agenda-date">
        <span class="lmu-solo-group-title"><span class="lmu-solo-tier-dot is-platinum" aria-hidden="true"></span>${esc(team.name)} · Équipe</span>
        <small class="lmu-solo-cadence is-platinum">${team.rounds?.length || 0} manches</small>
        ${srText || sessions || tyresText ? `<small class="lmu-solo-rules">${esc([srText, sessions, tyresText].filter(Boolean).join(' · '))}</small>` : ''}
      </h2>
      <div class="event-list tdz-agenda-cards">${roundsMarkup}</div>
    </section>`;
  }).join('');
}

// Fiche détaillée en lecture seule : bandeau natif Endurance (.endurance-detail-hero + circuitVisual).
function renderRaceDetail(race, rankKey, badgeLabel, weekStart, group = null) {
  const ev = buildEventLike(race);
  const panoCls = endurancePanoramaClass(ev, 'lmu');
  const srText = translateRequirement(race.requirement, rankKey === 'bronze' ? 'SR Bronze' : rankKey === 'silver' ? 'SR Argent' : rankKey === 'gold' ? 'SR Or' : 'Solo');
  const setupText = translateSetup(race.setup);
  const assistsText = translateAssists(race.assists);
  const limitsText = translateTrackLimits(race.trackLimits || race.trackLimitsRaw);
  const fuelText = translateFuel(race.fuelNote || race.fuelRaw);
  const warmersText = race.tyreWarmers === true ? 'Activées' : race.tyreWarmers === false ? 'Désactivées' : '';
  const weatherLabel = race.weather === 'rain' ? 'Pluie' : race.weather === 'mixed' ? 'Variable' : race.weather === 'dry' ? 'Sec' : '';
  const weatherFull = [weatherLabel, race.weatherNote].filter(Boolean).join(' · ');
  const weeklyGroups = badgeLabel === 'Hebdo' ? weeklyScheduleRows(race, weekStart) : [];
  const cadenceFallback = dailyCadence(race, group) || 'Horaires non renseignés';
  const detailContent = `<div class="race-card-top endurance-detail-content"><div class="race-head">
      <div class="endurance-detail-meta">
        <span class="race-badges">
          <span class="lmu-solo-rank-pill is-${rankKey}">${esc(badgeLabel)}</span>
          <span class="lmu-solo-sr-tag is-${rankKey}">${esc(srText)}</span>
        </span>
      </div>
      <h1 class="event-title event-name">${esc(ev.name)}</h1>
      <span class="race-meta">${esc(trackTitle(race))}</span>
      ${renderCalendarCategories(race.categories)}
    </div></div>`;

  return `<div class="lmu-solo-detail-wrap">
    <button type="button" class="secondary-button lmu-solo-back" data-lmu-back>← Retour</button>
    <div class="event-header event-header-compact race-header is-endurance-detail endurance-sim-lmu${panoCls} lmu-solo-detail-header is-${rankKey}">
      <div class="endurance-detail-hero">
        ${enduranceHeader(ev, 'lmu')}
        ${race.circuit ? circuitVisual(race.circuit, false) : ''}
        ${panoCls ? detailContent : ''}
      </div>
      ${panoCls ? '' : detailContent}
    </div>
    <section class="lmu-solo-detail-panel is-${rankKey}">
      <div class="lmu-solo-detail-section">
        <h3>Horaires (heure de Paris)</h3>
        <div class="lmu-solo-slots">${renderSlotPills(weeklyGroups, cadenceFallback)}</div>
      </div>
      <div class="lmu-solo-detail-section">
        <h3>Paramètres & règlement</h3>
        <div class="lmu-solo-spec-grid">
          ${infoChip('grid', 'Grille par split', translateSplitSize(race.splitSize, race.grid))}
          ${infoChip('tyres', 'Pneus disponibles', race.tyres ? `${race.tyres} pneus` : '')}
          ${infoChip('trackLimits', 'Limites de piste', limitsText)}
          ${infoChip('fairShare', 'Réglages', setupText)}
          ${warmersText ? infoChip('tyres', 'Couvertures chauffantes', warmersText) : ''}
          ${assistsText ? infoChip('fairShare', 'Aides au pilotage', assistsText) : ''}
          ${weatherFull ? infoChip(race.weather || 'weather', 'Météo prévue', weatherFull) : ''}
          ${infoChip('fairShare', 'Carburant / Énergie', fuelText)}
        </div>
      </div>
    </section>
  </div>`;
}

function renderChampDetail(series, season) {
  const rounds = Array.isArray(series.rounds) ? series.rounds : [];
  const cur = pickCurrentRound(rounds) || rounds[0] || {};
  const ev = buildEventLike({...series, circuit:cur.circuit, durationMinutes:cur.durationMinutes || series.durationMinutes});
  const panoCls = endurancePanoramaClass(ev, 'lmu');
  const srText = translateRequirement(series.requirement, 'SR requis');
  const srRank = rankFromRequirement(series.requirement, 'platinum');
  const groups = parisScheduleGroups(series, cur.weekStart || season?.startDate);
  const sessionsFr = translateSessionLengths(series.sessionLengths);
  const fuelFr = translateFuel(series.fuelRaw || series.fuelNote);
  const limitsFr = translateTrackLimits(series.trackLimitsRaw || series.trackLimits);
  const rangeStr = seasonRangeText(season);
  const total = series.totalRounds || rounds.length;

  const detailContent = `<div class="race-card-top endurance-detail-content"><div class="race-head">
      <div class="endurance-detail-meta">
        <span class="race-badges">
          <span class="lmu-solo-rank-pill is-platinum">Saison ${esc(season?.season || '?')} · Pro / Pro+</span>
          <span class="lmu-solo-sr-tag is-${srRank}">${esc(srText)}</span>

        </span>
      </div>
      <h1 class="event-title event-name">${esc(series.name)}</h1>
      ${rangeStr ? `<span class="race-meta">${esc(rangeStr)}</span>` : ''}
      ${cur.circuit || cur.trackRaw ? `<span class="race-meta">${esc(trackTitle(cur))}</span>` : ''}
      ${renderCalendarCategories(series.categories)}
    </div></div>`;

  const roundsHtml = rounds.map(r => {
    const st = r.weekStart ? weekStatus(r.weekStart) : '';
    const isCurrent = st === 'En cours';
    const isPast = st === 'Passée';
    const roundEv = {name:`Manche ${r.weekNumber || '?'} · ${trackTitle(r)}`, circuit:r.circuit, durationMinutes:r.durationMinutes || series.durationMinutes, official:true, format:'solo'};
    const previewCls = endurancePreviewClass(roundEv, 'lmu');
    return `<div class="week-block calendar-universal-card is-endurance is-lmu${previewCls} lmu-solo-card is-platinum lmu-solo-round-card${isCurrent ? ' is-current' : isPast ? ' is-past' : ''}">
      ${enduranceArtwork(roundEv, 'lmu')}
      <span class="week-block-body">
        <span class="calendar-card-top">
          <span class="calendar-card-identity">
            <span class="lmu-solo-rank-pill is-platinum">${isCurrent ? '<i class="lmu-solo-live-dot" aria-hidden="true"></i>' : ''}Manche ${r.weekNumber || '?'}/${total}</span>
            <span class="lmu-solo-sr-tag is-platinum">${esc(roundDateRange(r.weekStart))}</span>
            ${isPast ? '<span class="lmu-solo-past-pill">Terminée</span>' : ''}
          </span>
          ${enduranceCardDuration(roundEv)}
        </span>
        <span class="calendar-card-main">
          <span class="week-block-title">
            <span class="week-block-name">${esc(trackTitle(r))}</span>
          </span>
        </span>
      </span>
    </div>`;
  }).join('');

  return `<div class="lmu-solo-detail-wrap">
    <button type="button" class="secondary-button lmu-solo-back" data-lmu-back>← Retour aux championnats${season?.season ? ` · S${season.season}` : ''}</button>
    <div class="event-header event-header-compact race-header is-endurance-detail endurance-sim-lmu${panoCls} lmu-solo-detail-header is-platinum">
      <div class="endurance-detail-hero">
        ${enduranceHeader(ev, 'lmu')}
        ${cur.circuit ? circuitVisual(cur.circuit, false) : ''}
        ${panoCls ? detailContent : ''}
      </div>
      ${panoCls ? '' : detailContent}
    </div>
    <section class="lmu-solo-detail-panel is-platinum">
      ${rounds.length ? `<div class="lmu-solo-progress">
        <strong>${cur.weekNumber ? `Manche ${cur.weekNumber}/${total || rounds.length} · ${esc(weekStatus(cur.weekStart))}` : 'Calendrier de la saison'}</strong>
        <div class="lmu-solo-progress-track" aria-hidden="true">${rounds.map(r => `<span class="is-${weekStatus(r.weekStart) === 'Passée' ? 'completed' : weekStatus(r.weekStart) === 'En cours' ? 'active' : 'future'}"></span>`).join('')}</div>
      </div>` : ''}
      <div class="lmu-solo-detail-section">
        <h3>Créneaux hebdomadaires (heure de Paris)</h3>
        <div class="lmu-solo-slots">${renderSlotPills(groups)}</div>
        ${sessionsFr ? `<p class="lmu-solo-rules">${esc(sessionsFr)}</p>` : ''}
      </div>
      <div class="lmu-solo-detail-section">
        <h3>Règlement officiel</h3>
        <div class="lmu-solo-spec-grid">
          ${infoChip('fairShare', 'Réglages', translateSetup(series.setup))}
          ${infoChip('tyres', 'Pneus (qualifs + course)', translateTyresRaw(series.tyresRaw, series.tyres))}
          ${infoChip('trackLimits', 'Limites de piste', limitsFr)}
          ${infoChip('grid', 'Taille de grille', translateSplitSize(series.splitSize))}
          ${series.attempts != null ? infoChip('fairShare', 'Tentatives par manche', String(series.attempts)) : ''}
          ${series.dropRounds != null ? infoChip('fairShare', 'Manches joker', String(series.dropRounds)) : ''}
          ${infoChip('fairShare', 'Carburant / Énergie', fuelFr)}
        </div>
      </div>
    </section>
    <div class="event-agenda tdz-agenda lmu-solo-agenda">
      <section class="tdz-agenda-day lmu-solo-group is-platinum">
        <h2 class="tdz-agenda-date">
          <span class="lmu-solo-group-title"><span class="lmu-solo-tier-dot is-platinum" aria-hidden="true"></span>Calendrier de la saison</span>
        </h2>
        <div class="event-list tdz-agenda-cards">${roundsHtml}</div>
      </section>
    </div>
  </div>`;
}

function buildWeeklyRaceIndex(week) {
  const index = new Map();
  if (!week) return index;
  for (const key of ['bronze', 'silver', 'gold']) {
    const races = week.daily?.[key]?.races || [];
    races.forEach((race, i) => index.set(`${key}:${i}`, {race, rank:key, badgeLabel:'Daily', group:week.daily[key]}));
  }
  (week.weekly || []).forEach((race, i) => {
    const rank = rankFromRequirement(race.requirement, 'silver');
    index.set(`weekly:${i}`, {race, rank, badgeLabel:'Hebdo'});
  });
  return index;
}

function renderWeeklyTab(weeks) {
  const populatedWeeks = weeks.filter(hasWeeklyContent);
  const availableWeeks = [...(populatedWeeks.length ? populatedWeeks : weeks)].sort((a,b) => a.weekStart.localeCompare(b.weekStart));
  if (!selectedWeek || !availableWeeks.some(w => w.weekStart === selectedWeek)) {
    selectedWeek = pickDefaultWeek(availableWeeks);
  }
  const active = availableWeeks.find(w => w.weekStart === selectedWeek) || availableWeeks[0];
  if (!active || !hasWeeklyContent(active)) {
    return `<div class="lmu-solo-empty-card">
      <p><strong>Aucune course Daily ou Hebdomadaire Solo synchronisée pour l’instant.</strong></p>
      <p>Les championnats sont disponibles dans l’onglet <strong>Championnats</strong> ci-dessus.</p>
    </div>`;
  }

  const idx = availableWeeks.indexOf(active);
  const arrow = (direction, target, label) => `<button type="button" class="secondary-button week-step" data-lmu-week="${esc(target?.weekStart || '')}" aria-label="${label}" ${target ? '' : 'disabled'}>${direction}</button>`;
  const defaultWeek = pickDefaultWeek(availableWeeks);
  const currentLabel = weekStatus(defaultWeek) === 'En cours' ? 'Aujourd’hui' : 'Semaine de référence';
  const weekButtons = `<div class="week-nav lmu-solo-weeks" role="group" aria-label="Semaines disponibles">
    ${arrow('‹', availableWeeks[idx-1], 'Semaine précédente')}
    <span class="week-label" aria-live="polite">${esc(roundDateRange(active.weekStart))}<small>${esc(weekStatus(active.weekStart))}</small></span>
    ${arrow('›', availableWeeks[idx+1], 'Semaine suivante')}
    <button type="button" class="secondary-button lmu-solo-today" data-lmu-week="${esc(defaultWeek)}" ${selectedWeek === defaultWeek ? 'disabled' : ''}>${currentLabel}</button>
  </div>`;

  const tierButtons = [
    ['all', 'Toutes'],
    ['bronze', 'Bronze'],
    ['silver', 'Argent'],
    ['gold', 'Or'],
    ['weekly', 'Hebdo']
  ].map(([k, label]) =>
    `<button type="button" class="event-filter-button lmu-solo-chip is-tier-${k}" data-lmu-tier="${k}" aria-pressed="${tierFilter === k}">${esc(label)}</button>`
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
    const common = tierCommon(group);
    const cadence = common.cadence;
    const rules = [common.assists, common.warmers].filter(Boolean).join(' · ');
    blocks.push(`<section class="tdz-agenda-day lmu-solo-group is-${key}">
      <h2 class="tdz-agenda-date">
        <span class="lmu-solo-group-title"><span class="lmu-solo-tier-dot is-${key}" aria-hidden="true"></span>${esc(title)}</span>
        ${cadence ? `<small class="lmu-solo-cadence is-${key}">${esc(cadence)}</small>` : ''}
        ${rules ? `<small class="lmu-solo-rules">${esc(rules)}</small>` : ''}
      </h2>
      <div class="event-list tdz-agenda-cards">${group.races.map((race, i) => renderRaceCard(race, key, 'Daily', active.weekStart, `${key}:${i}`, group, common)).join('')}</div>
    </section>`);
  }

  if (tierFilter === 'all' || tierFilter === 'weekly') {
    const list = active.weekly || [];
    blocks.push(`<section class="tdz-agenda-day lmu-solo-group is-silver">
      <h2 class="tdz-agenda-date">
        <span class="lmu-solo-group-title"><span class="lmu-solo-tier-dot is-silver" aria-hidden="true"></span>Courses hebdomadaires</span>
      </h2>
      ${list.length
        ? `<div class="event-list tdz-agenda-cards">${list.map((race, i) => renderRaceCard(race, rankFromRequirement(race.requirement, 'silver'), 'Hebdo', active.weekStart, `weekly:${i}`)).join('')}</div>`
        : '<p class="lmu-solo-empty">Aucune course hebdomadaire Solo cette semaine.</p>'}
    </section>`);
  }

  return `<div class="lmu-solo-toolbar">
      ${weekButtons}
      <div class="lmu-solo-tiers" role="group" aria-label="Niveau Safety Rating">${tierButtons}</div>
    </div>
    <p class="lmu-solo-meta-strip">Heure de Paris</p>
    <div class="event-agenda tdz-agenda lmu-solo-agenda">${blocks.join('') || '<p class="lmu-solo-empty">Aucune course pour ce filtre.</p>'}</div>`;
}

function renderChampionshipsTab(season) {
  const soloSeries = season?.soloChampionships || [];
  const teamSeries = season?.teamChampionships || [];
  if (!soloSeries.length && !teamSeries.length) {
    return `<div class="lmu-solo-empty-card">
      <p><strong>Aucun championnat de saison synchronisé pour l’instant.</strong></p>
    </div>`;
  }
  return `<p class="lmu-solo-meta-strip">Heure de Paris</p><div class="event-agenda tdz-agenda lmu-solo-agenda">
    ${soloSeries.length ? `<section class="tdz-agenda-day lmu-solo-group is-platinum">
      <h2 class="tdz-agenda-date">
        <span class="lmu-solo-group-title"><span class="lmu-solo-tier-dot is-platinum" aria-hidden="true"></span>Championnats Solo</span>
        <small class="lmu-solo-cadence is-platinum">RaceControl Pro / Pro+</small>
      </h2>
      <div class="event-list tdz-agenda-cards">${soloSeries.map((s, idx) => renderSoloChampCard(s, season, idx)).join('')}</div>
    </section>` : ''}
    ${renderTeamChampSection(teamSeries, season)}
  </div>`;
}

function draw() {
  if (state.page !== 'lmu-solo') return;
  const weeks = data?.weeks || [];
  const season = data?.season || null;
  state.lmuSoloTab = activeTab;

  let body = '';
  if (loading && !data) {
    body = '<p class="lmu-solo-empty" role="status">Chargement des courses Solo LMU…</p>';
  } else if (loadError) {
    body = `<p class="lmu-solo-empty" role="alert">${esc(loadError)}</p>`;
  } else if (detailView) {
    if (detailView.kind === 'race') {
      body = renderRaceDetail(detailView.race, detailView.rank, detailView.badgeLabel, selectedWeek, detailView.group);
    } else if (detailView.kind === 'champ') {
      body = renderChampDetail(detailView.series, season);
    }
  } else if (activeTab === 'championships') {
    body = renderChampionshipsTab(season);
  } else {
    body = renderWeeklyTab(weeks);
  }

  const metaParts = [];
  if (activeTab === 'championships' && season) {
    const rangeStr = seasonRangeText(season);
    if (rangeStr) metaParts.push(`Saison ${season.season || ''} ${rangeStr}`.trim());
  }

  // Jamais de balise <header> dans #app (le CSS global associe <header> à la bannière principale du site).
  const topBar = detailView ? '' : `<div class="page-head home-head lmu-solo-head">
      <h1 class="page-title">SOLO LMU</h1>
      <div class="cal-view lmu-solo-tabs" role="tablist" aria-label="Courses Solo LMU">
        <button type="button" role="tab" class="event-filter-button lmu-solo-tab" data-lmu-tab="weekly" aria-selected="${activeTab === 'weekly'}" aria-pressed="${activeTab === 'weekly'}">Semaine</button>
        <button type="button" role="tab" class="event-filter-button lmu-solo-tab is-platinum" data-lmu-tab="championships" aria-selected="${activeTab === 'championships'}" aria-pressed="${activeTab === 'championships'}">Championnats${season?.season ? ` S${esc(season.season)}` : ''}</button>
      </div>
      ${metaParts.length ? `<p class="lmu-solo-meta-strip">${esc(metaParts.join(' · '))}</p>` : ''}
    </div>`;

  app.innerHTML = `<section class="lmu-solo-page">
    ${topBar}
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
    if (activeGame !== 'lmu') return;
    if (!tab && !detailView && activeTab === 'weekly') {
      const hasAnyWeekly = (data?.weeks || []).some(hasWeeklyContent);
      const hasChamps = Boolean(data?.season?.soloChampionships?.length || data?.season?.teamChampionships?.length);
      if (!hasAnyWeekly && hasChamps) activeTab = 'championships';
    }
  } catch (error) {
    loadError = error?.message || 'Impossible de charger les courses Solo LMU.';
  } finally {
    loading = false;
    if (state.page === 'lmu-solo') draw();
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', event => {
    if (state.page !== 'lmu-solo') return;
    const tabBtn = event.target.closest?.('[data-lmu-tab]');
    if (tabBtn) {
      activeTab = tabBtn.dataset.lmuTab === 'championships' ? 'championships' : 'weekly';
      detailView = null;
      draw();
      return;
    }
    const backBtn = event.target.closest?.('[data-lmu-back]');
    if (backBtn) {
      detailView = null;
      draw();
      window.scrollTo?.({top:0, behavior:'instant'});
      return;
    }
    const raceBtn = event.target.closest?.('[data-lmu-open-race]');
    if (raceBtn) {
      const weeks = data?.weeks || [];
      const active = weeks.find(w => w.weekStart === selectedWeek) || weeks[0];
      const found = buildWeeklyRaceIndex(active).get(raceBtn.dataset.lmuOpenRace);
      if (found) {
        detailView = {kind:'race', ...found};
        draw();
        window.scrollTo?.({top:0, behavior:'instant'});
      }
      return;
    }
    const champBtn = event.target.closest?.('[data-lmu-open-champ]');
    if (champBtn) {
      const idx = Number(champBtn.dataset.lmuOpenChamp);
      const series = data?.season?.soloChampionships?.[idx];
      if (series) {
        detailView = {kind:'champ', series};
        draw();
        window.scrollTo?.({top:0, behavior:'instant'});
      }
      return;
    }
    const weekBtn = event.target.closest?.('[data-lmu-week]');
    if (weekBtn && !weekBtn.disabled) {
      selectedWeek = weekBtn.dataset.lmuWeek || '';
      const label = weekBtn.getAttribute('aria-label');
      draw();
      if (label) {
        const next = [...app.querySelectorAll('.week-step')].find(button => button.getAttribute('aria-label') === label && !button.disabled);
        (next || app.querySelector('.week-step:not(:disabled)'))?.focus();
      }
      return;
    }
    const tierBtn = event.target.closest?.('[data-lmu-tier]');
    if (tierBtn) {
      tierFilter = tierBtn.dataset.lmuTier || 'all';
      draw();
    }
  });
}
