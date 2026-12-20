// Module « Courses Solo LMU » (activable par communauté, lecture seule, sans inscription).
// V5 : programme, synthèse course, cartes saison et fiche manche. Composants/visuels du site, données réelles.

import {app, state, activeGame, api, esc, badge, circuitLabel, circuitVisual, notifyRender} from './core.mjs';
import {enduranceArtworkClass, enduranceArtwork, enduranceCardDuration, endurancePanoramaClass} from '../endurance-card.mjs';
import {RACE_WEATHERS, RACE_SKIES} from '../../shared/catalog.mjs';
import {RACE_INFO_ICONS} from './race-info.mjs';
import {eventHref} from '../event-links.mjs';

import {raceTopic,roundTopic} from '../../shared/feedback-topics.mjs';
import {topicReviewMarkup,mountTopicReviews} from './event-review.mjs';

const DAY_MS = 86_400_000;
const dayFmt = new Intl.DateTimeFormat('fr-FR', {day:'numeric', month:'short', timeZone:'Europe/Paris'});
const compactDateFmt = new Intl.DateTimeFormat('fr-FR', {day:'numeric', month:'short', year:'numeric', timeZone:'Europe/Paris'});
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
let detailView = null;
let champFilter = 'all';
let returnScroll = 0;
let returnSelector = '';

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
  if (Number.isFinite(s) && Number.isFinite(e)) return `${compactDateFmt.format(s)} – ${compactDateFmt.format(e)}`;
  if (Number.isFinite(s)) return `À partir du ${compactDateFmt.format(s)}`;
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
  const pool = weeks;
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
  if (/lineup\s+bronze\s*2/i.test(s)) return s.replace(/Lineup Bronze 2 SR/i, 'Équipage SR Bronze 2');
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
  return cap(raw);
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
  // Translate only known phrases; keep every other source clause (notably per-round exceptions).
  return String(raw || '').trim()
    .replace(/(\d+)\s*%\s*VE(?:\s*LIMIT)?/gi, 'Limite VE : $1 %')
    .replace(/(\d+)\s*L\b/gi, '$1 L')
    .replace(/fuel\s*tank/gi, 'réservoir')
    .replace(/1x\s*(?:scalars?\s*)?\(default\)/gi, 'Consommation et usure 1×')
    .replace(/\b1x\b/gi, '1×')
    .replace(/for all rounds apart from Le Mans/gi, 'pour toutes les manches sauf Le Mans');
}

function translateTyresRaw(raw, singleTyres, durationMinutes) {
  if (singleTyres != null) return `${singleTyres} pneus`;
  const s = String(raw || '').trim();
  const byDuration = [...s.matchAll(/(\d+)\s*h(?:\s*race)?\s*:\s*(\d{1,2})/gi)];
  if (byDuration.length) {
    // Older synchronized data may only contain the season's duration table.
    // Never display quotas for other rounds or invent a quota for an unknown duration.
    const match = byDuration.find(m => Number(m[1]) * 60 === Number(durationMinutes));
    return match ? `${match[2]} pneus` : '';
  }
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


function dailyCadence(race, group) {
  return translateCadence('', race.every) || (!/\//.test(group?.cadence || '') ? translateCadence(group?.cadence) : '');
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

  const anchorMs = Date.parse(`${anchorDateIso || ''}T00:00:00Z`);
  if (!Number.isFinite(anchorMs)) return [];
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
  for (const ts of [...new Set(starts.filter(ts => typeof ts === 'number' && Number.isFinite(ts)))].sort((a, b) => a - b)) {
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
    const anchor = Date.parse(`${weekStart || ''}T${everyFrom[2]}:${everyFrom[3]}:00Z`);
    const parisStart = Number.isFinite(anchor) ? formatClockParis(anchor) : `${everyFrom[2]}h${everyFrom[3]} UTC`;
    cadenceFr = `toutes les ${everyFrom[1]} h dès ${parisStart}`;
  } else if (/every\s+hour/i.test(cadenceRaw)) {
    cadenceFr = 'toutes les heures';
  } else {
    const everyM = cadenceRaw.match(/every\s+(\d+)\s*(?:min|m)\b/i)?.[1];
    cadenceFr = everyM ? `toutes les ${everyM} min` : cadenceRaw;
  }
  return [{dayLabel:days ? days+' (jours UTC)' : 'Créneaux', times:[cadenceFr]}];
}



const RANK_TOKEN = {bronze:'var(--em-rank-bronze)', silver:'var(--em-rank-silver)', gold:'var(--em-rank-gold)', platinum:'var(--em-rank-platinum)', weekly:'var(--em-accent)'};
const RANK_LABEL = {bronze:'SR Bronze', silver:'SR Argent', gold:'SR Or', platinum:'SR Platine'};
const LEVELS = [['bronze','Débutant'], ['silver','Intermédiaire'], ['gold','Avancé']];
const CLOCK_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
const empty = text => `<p class="lmu-solo-empty">${esc(text)}</p>`;
const countLabel = (n, singular, plural) => `${n} ${n === 1 ? singular : plural}`;
const button = (label, attrs, primary = false) => `<button type="button" class="secondary-button solo-action${primary ? ' solo-primary' : ''}" ${attrs}>${esc(label)}</button>`;
const duration = item => formatDuration(item?.durationMinutes);
const textValue = value => String(value ?? '').trim();
const photo = item => `<span class="solo-art">${enduranceArtwork(item, 'lmu')}</span>`;
const rankTag = (rank, label) => `<span class="solo-rank" style="--solo-rank:${RANK_TOKEN[rank] || RANK_TOKEN.weekly}">${esc(label)}</span>`;
const categories = list => Array.isArray(list) && list.length
  ? `<span class="solo-categories" aria-label="${esc(list.join(', '))}">${list.map(c => badge(c,'lmu',{compact:true})).join('')}</span>` : '';
const weather = item => {
  const conditions = RACE_WEATHERS[item.weather] || textValue(item.weather);
  const sky = RACE_SKIES[item.sky] || textValue(item.sky);
  return [...new Set([conditions, sky, textValue(item.weatherNote)].filter(Boolean))].join(' · ');
};
const weatherMarkup = item => weather(item) ? `<span class="solo-weather">${RACE_INFO_ICONS[item.sky === 'clear' ? 'dry' : item.weather === 'dry' ? 'weather' : item.weather] || RACE_INFO_ICONS.weather}${esc(weather(item))}</span>` : '';
const warmers = item => item.tyreWarmers === true ? 'Couvertures chauffantes' : item.tyreWarmers === false ? 'Sans couvertures chauffantes' : '';
const raceFacts = [
  ['setup','Réglages', item => translateSetup(item.setup)],
  ['assists','Aides', item => translateAssists(item.assists)],
  ['warmers','Couvertures', warmers],
  ['grid','Grille', item => translateSplitSize(item.splitSize,item.grid)],
  ['tyres','Pneus', item => translateTyresRaw(item.tyresRaw,item.tyres,item.durationMinutes)],
  ['limits','Limites de piste', item => translateTrackLimits(item.trackLimitsRaw || item.trackLimits)],
  ['fuel','Carburant / énergie', item => translateFuel(item.fuelRaw || item.fuelNote)]
];
function commonFacts(races) {
  if (races.length < 2) return [];
  return raceFacts.filter(([, , read]) => {
    const values = races.map(read);
    return values[0] && values.every(value => value === values[0]);
  });
}
function renderScheduleRows(rows) {
  return rows.length ? `<div class="solo-slots">${rows.map(row => `<div class="solo-slot"><b>${esc(row.dayLabel)}</b><span>${row.times.map(time => `<span class="solo-time">${esc(time)}</span>`).join('')}</span></div>`).join('')}</div>` : empty('Horaires non renseignés');
}
function cardSchedule(race, group, weekStart, hebdo) {
  if (!hebdo) return `<span class="solo-cadence">${CLOCK_ICON}<b>${esc(dailyCadence(race,group) || 'Fréquence non renseignée')}</b></span>`;
  const rows = weeklyScheduleRows(race,weekStart);
  return `<span class="solo-cadence solo-hebdo">${CLOCK_ICON}<span>${rows.length ? rows.map(row => `<span><b>${esc(row.dayLabel)}</b> ${esc(row.times.join(' · '))}</span>`).join('') : 'Horaires non renseignés'}</span></span>`;
}
function raceCard(race,key,group,weekStart,rank,common = []) {
  const hebdo = key.startsWith('weekly:');
  const facts = raceFacts.filter(([id]) => !common.some(([shared]) => shared === id)).map(([, , read]) => read(race)).filter(Boolean);
  return `<button type="button" class="lmu-solo-card solo-race-card" data-lmu-open-race="${esc(key)}">
    ${photo(race)}<span class="solo-race-body">
      <span class="solo-card-top">${rankTag(rank,translateRequirement(race.requirement,hebdo ? 'Hebdo' : RANK_LABEL[rank]))}${enduranceCardDuration(race)}</span>
      <strong class="solo-race-name">${esc(translateRaceName(race.name || race.title))}</strong>
      <span class="solo-track">${esc(trackTitle(race))}</span>
      ${categories(race.categories)}
      ${cardSchedule(race,group,weekStart,hebdo)}
      ${weatherMarkup(race)}
      ${facts.length ? `<span class="solo-card-facts">${facts.map(esc).join(' · ')}</span>` : ''}
    </span></button>`;
}
function filters(items, current, attr, label) {
  return `<div class="event-filter solo-filters" role="group" aria-label="${esc(label)}">${items.map(([key,name]) => `<button type="button" class="event-filter-button" ${attr}="${key}" aria-pressed="${current === key}">${esc(name)}</button>`).join('')}</div>`;
}
function siteHead(extra='') {
  return `<div class="page-head solo-head"><h1 class="page-title">COURSES SOLO</h1>
    <div class="cal-view solo-tabs" role="group" aria-label="Affichage">
      <button type="button" class="event-filter-button" data-lmu-tab="weekly" aria-pressed="${activeTab === 'weekly'}">Daily / Hebdo</button>
      <button type="button" class="event-filter-button" data-lmu-tab="championships" aria-pressed="${activeTab === 'championships'}">Championnats</button>
    </div>${extra}</div>`;
}
function siteWeekNav(weeks, active) {
  const idx = weeks.indexOf(active);
  const st = weekStatus(active.weekStart);
  const label = st === 'En cours' ? 'Cette semaine' : st === 'À venir' && idx > 0 && weekStatus(weeks[idx - 1].weekStart) === 'En cours' ? 'La semaine prochaine' : 'Semaine du ' + dayFmt.format(Date.parse(active.weekStart+'T12:00:00Z'));
  const step = (symbol, target, aria) => `<button type="button" class="secondary-button week-step" data-lmu-week="${esc(target?.weekStart || '')}" aria-label="${aria}" ${target ? '' : 'disabled'}>${symbol}</button>`;
  const current = weeks.find(w => weekStatus(w.weekStart) === 'En cours')?.weekStart;
  return `<div class="solo-week-nav" role="group" aria-label="Changer de semaine">${step('‹',weeks[idx-1],'Semaine précédente')}<span class="solo-week-label"><b>${esc(label)}</b><small>${esc(roundDateRange(active.weekStart))}</small></span>${step('›',weeks[idx+1],'Semaine suivante')}${current && active.weekStart !== current ? button('Revenir à cette semaine',`data-lmu-week="${esc(current)}"`) : ''}</div>`;
}
function renderWeeklySite(weeks) {
  const available = weeks.filter(w => Number.isFinite(Date.parse(w.weekStart+'T12:00:00Z'))).sort((a,b) => a.weekStart.localeCompare(b.weekStart));
  if (!available.some(w => w.weekStart === selectedWeek)) selectedWeek = pickDefaultWeek(available);
  const active = available.find(w => w.weekStart === selectedWeek);
  if (!active) return siteHead()+empty('Aucun programme Solo annoncé.');
  const controls = filters([['all','Tout'],['bronze','Bronze'],['silver','Argent'],['gold','Or'],['weekly','Hebdo']],tierFilter,'data-lmu-tier','Filtrer par niveau');
  const sections = [];
  for (const [rank,label] of LEVELS) {
    const group = active.daily?.[rank], races = group?.races || [];
    if (!races.length || (tierFilter !== 'all' && tierFilter !== rank)) continue;
    const common = commonFacts(races);
    sections.push(`<section class="solo-section" style="--solo-rank:${RANK_TOKEN[rank]}"><div class="solo-section-head"><h2>${esc(label)}</h2><small>${countLabel(races.length,'course','courses')}</small></div>
      ${common.length ? `<div class="solo-common"><b>Règles communes</b>${common.map(([,label,read]) => `<span><small>${esc(label)}</small> ${esc(read(races[0]).replace(/^Réglages /,'').replace(/^Aides /,''))}</span>`).join('')}</div>` : ''}
      <div class="solo-race-grid">${races.map((r,i) => raceCard(r,`${rank}:${i}`,group,active.weekStart,rank,common)).join('')}</div></section>`);
  }
  if ((tierFilter === 'all' || tierFilter === 'weekly') && active.weekly?.length) sections.push(`<section class="solo-section" style="--solo-rank:${RANK_TOKEN.weekly}"><div class="solo-section-head"><h2>Hebdo</h2><small>${countLabel(active.weekly.length,'course','courses')}</small></div><div class="solo-race-grid">${active.weekly.map((r,i) => raceCard(r,`weekly:${i}`,null,active.weekStart,rankFromRequirement(r.requirement,'weekly'))).join('')}</div></section>`);
  return siteHead(siteWeekNav(available,active))+`<div class="solo-toolbar">${controls}</div>`+(sections.join('') || empty(hasWeeklyContent(active) ? 'Aucune course pour ce filtre.' : 'Aucune course annoncée pour cette semaine.'));
}
function buildWeeklyRaceIndex(week) {
  const index = new Map();
  if (!week) return index;
  for (const [rank] of LEVELS) (week.daily?.[rank]?.races || []).forEach((race,i) => index.set(`${rank}:${i}`,{race,rank,group:week.daily[rank],hebdo:false}));
  (week.weekly || []).forEach((race,i) => index.set(`weekly:${i}`,{race,rank:rankFromRequirement(race.requirement,'weekly'),hebdo:true}));
  return index;
}
function hero(item,title,track,chips,cats) {
  const map = item.circuit ? circuitVisual(item.circuit,false) : '';
  return `<div class="solo-hero endurance-pano endurance-sim-lmu${enduranceArtworkClass(item,'lmu')}">
    <div class="solo-hero-copy"><span class="solo-hero-tags">${chips}${enduranceCardDuration(item)}</span><h1>${esc(title)}</h1><span class="solo-track">${esc(track)}</span>${categories(cats)}</div>
    ${map ? `<div class="solo-hero-map">${map}</div>` : ''}
  </div>`;
}
function panel(title,content) { return `<section class="solo-panel"><h2>${esc(title)}</h2>${content}</section>`; }
function rules(item, championship = false, mode='all') {
  const fields = raceFacts.map(([id,label,read]) => ({id,label,value:read(item)}));
  if (championship) fields.push({label:'Tentatives par manche',value:item.attempts != null ? String(item.attempts) : ''},{label:'Manches joker',value:item.dropRounds != null ? String(item.dropRounds) : ''});
  fields.push({id:'weather',label:'Météo prévue',value:weather(item)},{label:'Accès',value:translateRequirement(item.requirement)});
  const roundFields=['tyres','fuel','weather'];
  const known = fields.filter(f => f.value !== '' && (mode==='all'||(mode==='round'?roundFields.includes(f.id):!roundFields.includes(f.id))));
  return known.length ? `<dl class="solo-rule-grid">${known.map(f => `<div class="solo-rule${f.id === 'fuel' || f.id === 'weather' || f.value.length > 65 ? ' solo-rule-wide' : ''}"><dt>${esc(f.label)}</dt><dd>${f.id === 'weather' ? weatherMarkup(item) : esc(f.value)}</dd></div>`).join('')}</dl>` : empty('Règlement non renseigné.');
}
function sessionFormat(item) {
  const raw = textValue(item.sessionLengths);
  const prac = item.practiceMinutes ?? raw.match(/(\d+)\s*min\s*practice/i)?.[1];
  const quali = item.qualifyingMinutes ?? raw.match(/(\d+)\s*min\s*(?:private\s+)?quali/i)?.[1];
  const items = [['Essais',prac != null ? formatDuration(prac) : ''],[/private\s+quali/i.test(raw) ? 'Qualifs privées' : 'Qualifications',quali != null ? formatDuration(quali) : ''],['Course',duration(item)]];
  return `<div class="solo-format">${items.filter(([,v]) => v && v !== '—').map(([label,v]) => `<div><small>${esc(label)}</small><b>${esc(v)}</b></div>`).join('') || '<span>Durées non renseignées</span>'}</div>`+(raw && !prac && !quali ? `<p class="solo-note">${esc(translateSessionLengths(raw))}</p>` : '');
}
function back(label) { return `<div class="solo-back">${button('← '+label,'data-lmu-back')}</div>`; }
function siteRaceDetail({race,rank,group,hebdo}) {
  const sr = translateRequirement(race.requirement, RANK_LABEL[rank] || 'Solo');
  const schedule = hebdo ? renderScheduleRows(weeklyScheduleRows(race,selectedWeek)) : `<div class="solo-frequency"><strong>${esc(dailyCadence(race,group) || 'Fréquence non renseignée')}</strong><small>Course quotidienne · ${esc(roundDateRange(selectedWeek))}</small></div>`;
  return back('Retour aux courses')+hero(race,translateRaceName(race.name || race.title),trackTitle(race),rankTag(rank,sr)+rankTag('weekly',hebdo?'Hebdo':'Daily'),race.categories)
    +`<div class="solo-detail-grid"><div class="solo-detail-stack">${panel('Départs',schedule+(hebdo ? '<p class="solo-note">Horaires de Paris</p>' : ''))}${panel('Format de course',sessionFormat(race))}</div>${panel('Règlement',rules(race))}</div>`+topicReviewMarkup(raceTopic(selectedWeek,hebdo?'weekly':rank,race));
}
function championshipEntries(season) {
  return ['solo','team'].flatMap(kind => (season?.[kind === 'solo' ? 'soloChampionships' : 'teamChampionships'] || []).map((series,index) => ({series,kind,id:`${kind}:${index}`})));
}
function getRounds(series) {
  return (series.rounds || []).map((round,index) => ({...round,key: String(round.weekNumber ?? round.weekStart ?? index),number:round.weekNumber ?? index+1})).sort((a,b) => a.number-b.number);
}
function roundStatus(round,kind) {
  if (kind === 'solo') return weekStatus(round.weekStart) || 'Date non renseignée';
  const starts = (round.starts || []).filter(t => typeof t === 'number' && Number.isFinite(t));
  if (!starts.length) return 'Horaires non renseignés';
  const now = Date.now();
  if (now < Math.min(...starts)) return 'À venir';
  return now > Math.max(...starts)+(round.durationMinutes || 0)*60000 ? 'Passée' : 'En cours';
}
function champState(rounds,kind) {
  const current = rounds.find(r => roundStatus(r,kind) === 'En cours');
  const next = rounds.find(r => roundStatus(r,kind) === 'À venir');
  const focus = current || next || rounds.find(r => roundStatus(r,kind) === 'Horaires non renseignés') || rounds.at(-1);
  return {current,next,focus,past:rounds.filter(r => roundStatus(r,kind) === 'Passée').length};
}
function champStatus(round,kind,next) {
  const status = roundStatus(round,kind);
  return status === 'À venir' && round.key === next?.key ? 'Prochaine' : status;
}
function statusTag(status) {
  return `<span class="solo-status${status === 'En cours' ? ' is-current' : status === 'Prochaine' ? ' is-next' : ''}">${esc(status)}</span>`;
}
function roundDuration(round,series) { return formatDuration(round?.durationMinutes || series.durationMinutes); }
function roundDates(round,kind) {
  if (kind === 'team') {
    const rows = parisStartsByDay(round.starts);
    if (rows.length) return rows.map(row => row.dayLabel).join(' · ');
  }
  return roundDateRange(round.weekStart) || 'Date non renseignée';
}
function champAttrs(entry,round) { return `data-lmu-open-champ="${esc(entry.id)}"${round ? ` data-lmu-round="${esc(round.key)}"` : ''}`; }
function progress(entry,rounds,info) {
  return `<div class="solo-progress"><div><b>${info.past}/${rounds.length} manches terminées</b><small>${info.current ? 'Manche '+info.current.number+' en cours' : info.next ? 'Prochaine manche '+info.next.number : rounds.length && info.past === rounds.length ? 'Saison terminée' : ''}</small></div><span class="solo-progress-bar" aria-hidden="true">${rounds.map(r => `<i class="${roundStatus(r,entry.kind) === 'Passée' ? 'is-past' : r.key === info.current?.key ? 'is-current' : r.key === info.next?.key ? 'is-next' : ''}"></i>`).join('')}</span></div>`;
}
function peek(entry,round,label) {
  if (!round) return '';
  return `<button type="button" class="solo-peek" ${champAttrs(entry,round)}><small>${esc(label)} · Manche ${esc(round.number)}</small><b>${esc(trackTitle(round))}</b><span>${esc(roundDates(round,entry.kind))} · ${esc(roundDuration(round,entry.series))}</span></button>`;
}
function champCard(entry) {
  const {series,kind} = entry, rounds = getRounds(series), info = champState(rounds,kind);
  const rank = rankFromRequirement(series.requirement,'platinum');
  const focus = info.focus || {};
  return `<article class="lmu-champ solo-champ-card" data-kind="${kind}">
    <div class="solo-champ-banner endurance-pano endurance-sim-lmu${enduranceArtworkClass(focus,'lmu')}"><div class="solo-hero-tags">${rankTag(rank,translateRequirement(series.requirement,RANK_LABEL[rank]))}${rankTag('weekly',kind === 'solo' ? 'Solo' : 'Équipe')}</div><h2>${esc(series.name)}</h2>${categories(series.categories)}</div>
    <div class="solo-champ-body">${progress(entry,rounds,info)}
      <div class="solo-peeks">${peek(entry,info.current,'En cours')}${peek(entry,info.next,'Prochaine')}${!info.current && !info.next && info.focus ? peek(entry,info.focus,champStatus(info.focus,kind,info.next)) : ''}</div>
      ${!rounds.length ? empty('Aucune manche annoncée.') : ''}
      ${button('Voir le championnat →',champAttrs(entry,info.focus),true)}
    </div></article>`;
}
function renderChampsSite(season) {
  const entries = championshipEntries(season).filter(e => champFilter === 'all' || e.kind === champFilter);
  return siteHead(`<div class="solo-season-meta"><b>${season?.season ? 'Saison '+esc(season.season) : 'Championnats'}</b><small>${esc(seasonRangeText(season))}</small></div>`)+`<div class="solo-toolbar solo-champ-toolbar">${filters([['all','Tout'],['solo','Solo'],['team','Équipe']],champFilter,'data-lmu-champ-filter','Filtrer les championnats')}</div>`
    +(entries.length ? `<div class="solo-champ-grid">${entries.map(champCard).join('')}</div>` : empty('Aucun championnat annoncé pour ce filtre.'));
}
function roundRow(entry,r,selected,info) {
  const status = champStatus(r,entry.kind,info.next);
  return `<button type="button" class="solo-round-row${selected?.key === r.key ? ' is-selected' : ''}" ${champAttrs(entry,r)} aria-pressed="${selected?.key === r.key}">
    <span class="solo-round-number">M${esc(r.number)}</span>${photo(r)}<span class="solo-round-name"><b>${esc(trackTitle(r))}</b><small>${esc(roundDates(r,entry.kind))} · ${esc(roundDuration(r,entry.series))}</small></span>${statusTag(status)}<span aria-hidden="true" class="solo-chevron">›</span></button>`;
}
function siteChampDetail(entry,season,selectedKey) {
  const {series,kind} = entry, rounds = getRounds(series), info = champState(rounds,kind);
  const round = rounds.find(r => r.key === selectedKey) || info.focus;
  const rank = rankFromRequirement(series.requirement,'platinum');
  const item = {...series,...round,durationMinutes:round?.durationMinutes || series.durationMinutes};
  const slots = !round ? [] : kind === 'team' ? parisStartsByDay(round.starts) : parisScheduleGroups(series,round.weekStart || season?.startDate);
  const href = kind === 'team' && round?.eventId ? eventHref('lmu',round.eventId) : '';
  const roundCaption = round ? `Manche ${round.number} · ${trackTitle(round)}` : 'Aucune manche annoncée';
  const idx=rounds.indexOf(round);
  const step=(r,label)=>`<button type="button" class="secondary-button week-step" ${r?champAttrs(entry,r):'disabled'} aria-label="${label}">${label==='Manche précédente'?'‹':'›'}</button>`;
  const quick=rounds.length?`<div class="solo-round-quick" role="group" aria-label="Choisir la manche">${step(rounds[idx-1],'Manche précédente')}${rounds.map(r=>`<button type="button" class="secondary-button" ${champAttrs(entry,r)} aria-pressed="${r.key===round?.key}">${esc(r.number)}</button>`).join('')}${step(rounds[idx+1],'Manche suivante')}</div>`:'';
  const currentButton = info.current && round?.key !== info.current.key ? button('Revenir à la manche actuelle',champAttrs(entry,info.current)) : '';
  const teamLink = kind === 'team' ? href ? `<a class="secondary-button solo-action solo-primary" href="${esc(href)}">Ouvrir la fiche Endurance →</a>` : '<p class="solo-note">Fiche Endurance pas encore disponible.</p>' : '';
  return back('Retour aux championnats')+hero(item,series.name,roundCaption,rankTag(rank,translateRequirement(series.requirement,RANK_LABEL[rank]))+rankTag('weekly',kind === 'solo' ? 'Championnat Solo' : 'Championnat Équipe'),series.categories)
    +`<div class="solo-round-focus"><div><small>${round ? esc(roundDates(round,kind)) : ''}</small></div>${round ? statusTag(champStatus(round,kind,info.next)) : ''}${currentButton}${quick}</div>
      <div class="solo-detail-grid"><div class="solo-detail-stack">${panel('Départs',renderScheduleRows(slots)+(slots.length ? '<p class="solo-note">Horaires de Paris</p>' : '')+teamLink)}${panel('Format de la manche',sessionFormat(item))}</div><div class="solo-detail-stack">${panel('Règlement de la manche',rules(item,false,'round'))}${panel('Règlement du championnat',rules(series,true,'global'))}</div></div>
      <section class="solo-panel solo-season-panel"><div class="solo-section-head"><h2>Calendrier de la saison${season?.season ? ' '+esc(season.season) : ''}</h2><small>${countLabel(rounds.length,'manche','manches')}</small></div>${progress(entry,rounds,info)}<div class="solo-round-list">${rounds.map(r => roundRow(entry,r,round,info)).join('') || empty('Aucune manche annoncée.')}</div></section>`+(round?(kind==='team'?topicReviewMarkup('',{eventId:round.eventId}):topicReviewMarkup(roundTopic(season,series,round))):'');
}
function draw() {
  if (state.page !== 'lmu-solo') return;
  const weeks = data?.weeks || [], season = data?.season || null;
  state.lmuSoloTab = activeTab;
  state.lmuSoloTarget = '';
  if(detailView?.kind==='race')state.lmuSoloTarget=raceTopic(selectedWeek,detailView.hebdo?'weekly':detailView.rank,detailView.race);
  if(detailView?.kind==='champ'){
   const entry=championshipEntries(season).find(e=>e.id===detailView.id);
   if(entry){const rounds=getRounds(entry.series),round=rounds.find(r=>r.key===detailView.round)||champState(rounds,entry.kind).focus;
    if(round)state.lmuSoloTarget=JSON.stringify([entry.kind,roundTopic(season,entry.series,round)]);
   }
  }
  let body;
  if (loading && !data) body = '<p class="lmu-solo-empty" role="status">Chargement des courses Solo LMU…</p>';
  else if (loadError) body = `<p class="lmu-solo-empty" role="alert">${esc(loadError)}</p>`;
  else if (detailView?.kind === 'race') body = siteRaceDetail(detailView);
  else if (detailView?.kind === 'champ') {
    const entry = championshipEntries(season).find(e => e.id === detailView.id);
    body = entry ? siteChampDetail(entry,season,detailView.round) : renderChampsSite(season);
  } else body = activeTab === 'championships' ? renderChampsSite(season) : renderWeeklySite(weeks);
  app.innerHTML = `<div class="lmu-solo-page">${body}</div>`;
  mountTopicReviews(app);
  if(!loading)notifyRender('lmu-solo');
}
export async function renderLmuWeeklySolo({tab = '', target=''} = {}) {
  state.page = 'lmu-solo';
  if (tab === 'championships' || tab === 'weekly') { activeTab = tab; detailView = null; }
  loading = true;
  loadError = '';
  draw();
  try {
    data = await api('/api/lmu/weekly-solo');
    if (activeGame !== 'lmu') return;
    if(target){
     for(const week of data?.weeks||[])for(const found of buildWeeklyRaceIndex(week).values()){
      if(raceTopic(week.weekStart,found.hebdo?'weekly':found.rank,found.race)===target){selectedWeek=week.weekStart;activeTab='weekly';detailView={kind:'race',...found};}
     }
     for(const entry of championshipEntries(data?.season))for(const round of getRounds(entry.series)){
      if(JSON.stringify([entry.kind,roundTopic(data.season,entry.series,round)])===target){activeTab='championships';detailView={kind:'champ',id:entry.id,round:round.key};}
     }
    }
    if (!tab && !detailView && activeTab === 'weekly' && !(data?.weeks || []).some(hasWeeklyContent) && championshipEntries(data?.season).length) activeTab = 'championships';
  } catch (error) { loadError = error?.message || 'Impossible de charger les courses Solo LMU.'; }
  finally { loading = false; if (state.page === 'lmu-solo') draw(); }
}
function remember(selector) {
  returnScroll = window.scrollY || 0;
  returnSelector = selector;
}
function toTop() { window.scrollTo?.({top:0,behavior:'instant'}); }
function focusControl(selector) { app.querySelector(selector)?.focus({preventScroll:true}); }
if (typeof document !== 'undefined') document.addEventListener('click',event => {
  if (state.page !== 'lmu-solo') return;
  const target = event.target.closest?.('[data-lmu-tab],[data-lmu-back],[data-lmu-open-race],[data-lmu-open-champ],[data-lmu-week],[data-lmu-tier],[data-lmu-champ-filter]');
  if (!target || target.disabled) return;
  const d = target.dataset;
  if (d.lmuTab) {
    activeTab = d.lmuTab === 'championships' ? 'championships' : 'weekly';
    detailView = null; draw(); focusControl(`[data-lmu-tab="${activeTab}"]`); return;
  }
  if ('lmuBack' in d) {
    detailView = null; draw(); window.scrollTo?.({top:returnScroll,behavior:'instant'});
    if (returnSelector) focusControl(returnSelector); return;
  }
  if (d.lmuOpenRace) {
    const week = data?.weeks?.find(w => w.weekStart === selectedWeek);
    const found = buildWeeklyRaceIndex(week).get(d.lmuOpenRace);
    if (found) {
      remember(`[data-lmu-open-race="${d.lmuOpenRace}"]`); detailView = {kind:'race',...found}; draw(); toTop(); focusControl('[data-lmu-back]');
    }
    return;
  }
  if (d.lmuOpenChamp) {
    const entry = championshipEntries(data?.season).find(e => e.id === d.lmuOpenChamp);
    if (entry) {
      if (!detailView) remember(`[data-lmu-open-champ="${d.lmuOpenChamp}"]`);
      detailView = {kind:'champ',id:entry.id,round:d.lmuRound}; draw(); toTop(); focusControl('[data-lmu-back]');
    }
    return;
  }
  if (d.lmuWeek) {
    selectedWeek = d.lmuWeek; const label = target.getAttribute('aria-label'); draw();
    if (label) { const next = [...app.querySelectorAll('.week-step')].find(b => b.getAttribute('aria-label') === label && !b.disabled); (next || app.querySelector('.week-step:not(:disabled)'))?.focus(); }
    return;
  }
  if (d.lmuTier) { tierFilter = d.lmuTier; draw(); focusControl(`[data-lmu-tier="${tierFilter}"]`); return; }
  if (d.lmuChampFilter) { champFilter = d.lmuChampFilter; draw(); focusControl(`[data-lmu-champ-filter="${champFilter}"]`); }
});

