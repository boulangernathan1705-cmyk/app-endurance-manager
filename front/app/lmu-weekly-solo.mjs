// Module « Courses Solo LMU » (activable par communauté, lecture seule, sans inscription).
// Identité Solo (refonte du 21/12) : lignes de course, règles en tableau, fiches avec bandeau coupé en biais.

import {app, state, activeGame, api, esc, badge, circuitLabel, circuitVisual, notifyRender} from './core.mjs';
import {enduranceArtworkClass, enduranceArtwork, endurancePanoramaClass, endurancePreviewClass} from '../endurance-card.mjs';
import {RACE_WEATHERS, RACE_SKIES} from '../../shared/catalog.mjs';
import {RACE_INFO_ICONS} from './race-info.mjs';
import {eventHref} from '../event-links.mjs';

import {raceTopic,roundTopic} from '../../shared/feedback-topics.mjs';
import {roundStartsFromRules, LMU_ROUND_OPENS_MINUTES} from '../../shared/lmu-schedule.mjs';
import {topicReviewMarkup,mountTopicReviews} from './event-review.mjs';

const DAY_MS = 86_400_000;
const dayFmt = new Intl.DateTimeFormat('fr-FR', {day:'numeric', month:'short', timeZone:'Europe/Paris'});
const compactDateFmt = new Intl.DateTimeFormat('fr-FR', {day:'numeric', month:'short', year:'numeric', timeZone:'Europe/Paris'});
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
  if (/lineup\s+bronze\s*2/i.test(s)) return s
    .replace(/Lineup\s+Bronze\s*2\s*SR/i, 'Équipage SR Bronze 2')
    .replace(/player\s+(?:SR\s*)?B2(?:\s*SR)?\b/gi, 'pilote SR Bronze 2')
    .replace(/no\s+Rookie\s+or\s+Warning\s+badges/gi, 'sans badge débutant ni avertissement')
    .replace(/no\s+Rookie\s+badges/gi, 'sans badge débutant')
    .replace(/no\s+Warning\s+badges/gi, 'sans badge avertissement');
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
const empty = text => `<p class="lmu-solo-empty">${esc(text)}</p>`;
const countLabel = (n, singular, plural) => `${n} ${n === 1 ? singular : plural}`;
const duration = item => formatDuration(item?.durationMinutes);
const textValue = value => String(value ?? '').trim();
const photo = item => `<span class="solo-art">${enduranceArtwork(item, 'lmu')}</span>`;
const rankStyle = rank => `style="--solo-rank:${RANK_TOKEN[rank] || RANK_TOKEN.weekly}"`;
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
  ['fuel','Énergie', item => translateFuel(item.fuelRaw || item.fuelNote)]
];
// Short values for the rules table: the label says what it is, the value stays big and short.
const SHORT_RULES = {
  setup: v => v.replace(/^Réglages /,''),
  assists: v => v === 'Aucune aide' ? 'Aucune' : v.replace(/^Aides /,''),
  warmers: v => /^Sans/.test(v) ? 'Non' : 'Oui',
  tyres: v => v.replace(/ pneus$/,''),
  fuel: v => v.replace(/^Limite VE : (\d+) %$/,'$1 % VE')
};
const shared = races => races.length === 1
  ? raceFacts.filter(([, , read]) => read(races[0]))
  : raceFacts.filter(([, , read]) => { const values = races.map(read); return values[0] && values.every(value => value === values[0]); });
function rulesTable(facts, item, label = 'Règles') {
  return `<div class="solo-rules" role="list" aria-label="${esc(label)}">${facts.map(([id,name,read]) => `<span role="listitem"><small>${esc(name)}</small><b>${esc(cap((SHORT_RULES[id] || (v => v))(read(item))))}</b></span>`).join('')}</div>`;
}
function scheduleTable(rows, missing) {
  return `<div class="solo-rules solo-starts">${rows.map(r => `<span><small>${esc(r.dayLabel)}</small><b>${esc(r.times.join(' · '))}</b></span>`).join('') || `<span><b>${esc(missing)}</b></span>`}</div>`;
}
const dayOnly = label => label.replace(/\s+\S+\.?$/,'');
function cadence(race, group, weekStart, hebdo) {
  if (hebdo) {
    // Count only dated starts: a cadence alone (« toutes les heures ») is never turned into a number.
    const rows = weeklyScheduleRows(race,weekStart), dated = parisStartsByDay(race.starts).length > 0;
    const n = dated ? rows.reduce((t,r) => t+r.times.length,0) : 0;
    return {label:'Cette semaine', value: n ? countLabel(n,'départ','départs') : '—', sub: rows.map(r => dated ? `${dayOnly(r.dayLabel)} ${r.times.join(', ')}` : `${r.dayLabel} : ${r.times.join(', ')}`).join(' · ')};
  }
  const text = dailyCadence(race,group), every = text.match(/^Toutes les (.+)$/);
  return every ? {label:'Départ toutes les', value:every[1]} : text ? {label:'Départs', value:text} : {label:'Fréquence non renseignée', value:'—'};
}
// Race and championship cards use the calendar card (Nathan 21/12): photo cut on a diagonal, LMU identity,
// length or round in the pill, rules on one line; the outline takes the colour of the SR needed to race.
function calCard({item, attrs, rank, kind, extra = '', sr, pill, name, track, list, meta, when, after = ''}) {
  const cats = (list || []).map(c => badge(c,'lmu',{compact:true})).join('');
  return `<button type="button" class="week-block calendar-universal-card is-endurance is-lmu solo-card${extra}${endurancePreviewClass(item || {},'lmu')}" ${rankStyle(rank)} ${attrs}>
    ${enduranceArtwork(item || {},'lmu')}
    <span class="week-block-body">
      <span class="calendar-card-top"><span class="calendar-card-identity"><span class="calendar-card-type"><span class="endurance-card-identity"><b>LMU</b> <span>${esc(kind)}</span></span></span>${sr ? `<span class="solo-card-sr">${esc(sr)}</span>` : ''}</span><b class="endurance-card-duration endurance-card-duration-pill">${esc(pill)}</b></span>
      <span class="calendar-card-main"><span class="week-block-title"><span class="week-block-name">${esc(name)}</span><span class="week-block-circuit">${esc(track)}</span></span>
      ${cats ? `<span class="calendar-card-detail"><span class="calendar-card-categories">${cats}</span></span>` : ''}${meta.length ? `<span class="calendar-list-meta solo-card-facts">${meta.map(t => `<span>${esc(t)}</span>`).join('')}</span>` : ''}</span>
      <span class="week-endurance-schedule"><span class="week-block-plan solo-card-cadence">${when}</span></span>
      ${after ? `<span class="week-block-facts"><span class="calendar-card-count solo-card-next">${after}</span></span>` : ''}
    </span></button>`;
}
const whenMarkup = (label, value, sub = '') => `<small>${esc(label)}</small><b>${esc(value)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}`;
function raceCard(race, key, group, weekStart, rank, common = []) {
  const hebdo = key.startsWith('weekly:');
  const c = cadence(race,group,weekStart,hebdo);
  return calCard({item:race, attrs:`data-lmu-open-race="${esc(key)}"`, rank, kind:hebdo ? 'Hebdo' : 'Daily',
    sr:translateRequirement(race.requirement,RANK_LABEL[rank] || ''), pill:duration(race), name:translateRaceName(race.name || race.title), track:trackTitle(race), list:race.categories,
    meta:raceFacts.filter(([id]) => !common.some(([sharedId]) => sharedId === id)).map(([, , read]) => read(race)).filter(Boolean),
    when:whenMarkup(c.label,c.value,c.sub)});
}
function tabs() {
  return `<div class="solo-tabs" role="group" aria-label="Affichage">${[['weekly','Daily / Hebdo'],['championships','Championnats']].map(([key,label]) => `<button type="button" data-lmu-tab="${key}" aria-pressed="${activeTab === key}">${label}</button>`).join('')}</div>`;
}
const pill = (attr, key, label, current, color = 'var(--em-accent)') => `<button type="button" class="solo-tier" style="--solo-rank:${color}" ${attr}="${key}" aria-pressed="${current === key}"><i aria-hidden="true"></i>${esc(label)}</button>`;
function weekLabel(weeks, idx) {
  const st = weekStatus(weeks[idx].weekStart);
  if (st === 'En cours') return 'Cette semaine';
  if (st === 'Passée') return 'Semaine passée';
  return idx > 0 && weekStatus(weeks[idx-1].weekStart) === 'En cours' ? 'Semaine prochaine' : 'À venir';
}
function weeklyTop(weeks, active) {
  const idx = weeks.indexOf(active);
  const step = (symbol, target, aria) => `<button type="button" class="solo-step" data-lmu-week="${esc(target?.weekStart || '')}" aria-label="${aria}" ${target ? '' : 'disabled'}>${symbol}</button>`;
  const count = key => key === 'weekly' ? (active.weekly?.length || 0) : (active.daily?.[key]?.races?.length || 0);
  const tiers = [['all','Tout'],['bronze','Bronze'],['silver','Argent'],['gold','Or'],['weekly','Hebdo']].filter(([key]) => key === 'all' || count(key));
  return `<div class="solo-top">${tabs()}
    <div class="solo-week" role="group" aria-label="Changer de semaine">${step('‹',weeks[idx-1],'Semaine précédente')}<span><b>${esc(weekLabel(weeks,idx))}</b><small>${esc(roundDateRange(active.weekStart))}</small></span>${step('›',weeks[idx+1],'Semaine suivante')}</div>
    <div class="solo-tiers" role="group" aria-label="Filtrer par niveau">${tiers.map(([key,label]) => pill('data-lmu-tier',key,label,tierFilter,key === 'all' ? undefined : RANK_TOKEN[key])).join('')}</div></div>`;
}
const levelHead = (title, sr, count, noun = ['course','courses']) => `<div class="solo-level-head"><h2>${esc(title)}</h2>${sr ? `<span class="solo-sr">${esc(sr)}</span>` : ''}<small>${countLabel(count,...noun)}</small></div>`;
function renderWeekly(weeks) {
  const available = weeks.filter(w => Number.isFinite(Date.parse(w.weekStart+'T12:00:00Z'))).sort((a,b) => a.weekStart.localeCompare(b.weekStart));
  if (!available.some(w => w.weekStart === selectedWeek)) selectedWeek = pickDefaultWeek(available);
  const active = available.find(w => w.weekStart === selectedWeek);
  if (!active) return `<div class="solo-top">${tabs()}</div>`+empty('Aucun programme Solo annoncé.');
  const sections = [];
  for (const [rank,label] of LEVELS) {
    const group = active.daily?.[rank], races = group?.races || [];
    if (!races.length || (tierFilter !== 'all' && tierFilter !== rank)) continue;
    const common = shared(races);
    sections.push(`<section class="solo-section" ${rankStyle(rank)}>${levelHead(label,RANK_LABEL[rank],races.length)}${common.length ? rulesTable(common,races[0],'Règles communes') : ''}<div class="solo-race-grid event-agenda tdz-agenda">${races.map((r,i) => raceCard(r,`${rank}:${i}`,group,active.weekStart,rank,common)).join('')}</div></section>`);
  }
  const hebdo = (tierFilter === 'all' || tierFilter === 'weekly') ? (active.weekly || []) : [];
  if (hebdo.length) sections.push(`<section class="solo-section" ${rankStyle('weekly')}>${levelHead('Hebdo','',hebdo.length)}<div class="solo-race-grid event-agenda tdz-agenda">${hebdo.map((r,i) => raceCard(r,`weekly:${i}`,null,active.weekStart,rankFromRequirement(r.requirement,'weekly'))).join('')}</div></section>`);
  return weeklyTop(available,active)+`<div class="solo-list">${sections.join('') || empty(hasWeeklyContent(active) ? 'Aucune course pour ce filtre.' : 'Aucune course annoncée pour cette semaine.')}</div>`;
}
function buildWeeklyRaceIndex(week) {
  const index = new Map();
  if (!week) return index;
  for (const [rank] of LEVELS) (week.daily?.[rank]?.races || []).forEach((race,i) => index.set(`${rank}:${i}`,{race,rank,group:week.daily[rank],hebdo:false}));
  (week.weekly || []).forEach((race,i) => index.set(`weekly:${i}`,{race,rank:rankFromRequirement(race.requirement,'weekly'),hebdo:true}));
  return index;
}
function back(label) { return `<div class="solo-back"><button type="button" class="secondary-button solo-action" data-lmu-back>← ${esc(label)}</button></div>`; }
// Shared by both detail pages: circuit panorama cut on a diagonal, kicker, big title.
function hero(item, kicker, title, extra, withMap = true) {
  const map = withMap && item.circuit ? circuitVisual(item.circuit,false) : '';
  return `<div class="solo-hero endurance-pano endurance-sim-lmu${enduranceArtworkClass(item,'lmu')}"><div class="solo-hero-copy"><span class="solo-sr">${esc(kicker)}</span><h1>${esc(title)}</h1>${extra}</div>${map ? `<div class="solo-hero-map">${map}</div>` : ''}</div>`;
}
const stats = list => `<div class="solo-stats">${list.map(([label,value,hot]) => `<span${hot ? ' class="is-hot"' : ''}><small>${esc(label)}</small><b>${esc(value)}</b></span>`).join('')}</div>`;
const block = (title, content, note = '') => `<section class="solo-block"><h2 class="solo-block-title">${esc(title)}${note ? ` <small>${esc(note)}</small>` : ''}</h2>${content}</section>`;
function sessionMinutes(item) {
  const raw = textValue(item.sessionLengths);
  return {
    practice: item.practiceMinutes ?? raw.match(/(\d+)\s*min\s*practice/i)?.[1],
    quali: item.qualifyingMinutes ?? raw.match(/(\d+)\s*min\s*(?:private\s+)?quali/i)?.[1]
  };
}
function raceDetail({race,rank,group,hebdo}) {
  const sr = translateRequirement(race.requirement, RANK_LABEL[rank] || 'Solo');
  const c = cadence(race,group,selectedWeek,hebdo);
  const {practice,quali} = sessionMinutes(race);
  const list = [['Course',duration(race)],[c.label,c.value,true],['Accès',sr]];
  if (practice != null) list.push(['Essais',formatDuration(practice)]);
  if (quali != null) list.push(['Qualifs',formatDuration(quali)]);
  const facts = raceFacts.filter(([, , read]) => read(race));
  const starts = hebdo ? block('Départs de la semaine',scheduleTable(weeklyScheduleRows(race,selectedWeek),'Horaires non renseignés'),'Heure de Paris') : '';
  const rules = block('Règlement',(facts.length ? rulesTable(facts,race,'Règlement') : empty('Règlement non renseigné.'))+(weather(race) ? `<p class="solo-weather-line">${weatherMarkup(race)}</p>` : ''));
  return back('Retour aux courses')+`<div class="solo-detail" ${rankStyle(rank)}>
    ${hero(race,`${sr} · ${hebdo ? 'Hebdo' : 'Daily'}`,translateRaceName(race.name || race.title),`<span class="solo-track">${esc(trackTitle(race))}</span>${categories(race.categories)}`)}
    ${stats(list)}${starts}${rules}</div>`+topicReviewMarkup(raceTopic(selectedWeek,hebdo?'weekly':rank,race));
}
function championshipEntries(season) {
  return ['solo','team'].flatMap(kind => (season?.[kind === 'solo' ? 'soloChampionships' : 'teamChampionships'] || []).map((series,index) => ({series,kind,id:`${kind}:${index}`})));
}
function getRounds(series) {
  // weekNumber is the season week (team calendars skip weeks): labels use the round's place in the list.
  return (series.rounds || []).map((round,index) => ({opensMinutes:series.opensMinutes,...round,key: String(round.weekNumber ?? round.weekStart ?? index),week:round.weekNumber ?? index+1}))
    .sort((a,b) => a.week-b.week).map((round,index) => ({...round,number:index+1}));
}
// A championship round opens on its first day at the season start hour (1400 UTC) and lasts seven days, so its
// last « next day » starts, on the following Tuesday morning, still belong to it (Daily/Hebdo keep weekStatus).
function soloRoundStatus(round, now = Date.now()) {
  const start = Date.parse(`${round.weekStart}T00:00:00Z`) + (Number.isFinite(round.opensMinutes) ? round.opensMinutes : LMU_ROUND_OPENS_MINUTES)*60_000;
  if (!Number.isFinite(start)) return '';
  return now < start ? 'À venir' : now < start + 7*DAY_MS ? 'En cours' : 'Passée';
}
function roundStatus(round,kind) {
  if (kind === 'solo') return soloRoundStatus(round) || 'Date non renseignée';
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
  return {current,next,focus};
}
// A team round is « en cours » from the end of the previous race (Nathan 21/12), like a Solo round during its week.
function roundState(round, kind, st) {
  if (round.key === st.current?.key) return 'current';
  if (round.key === st.next?.key) return kind === 'team' && !st.current ? 'current' : 'next';
  return roundStatus(round,kind) === 'Passée' ? 'past' : '';
}
const ROUND_WORD = {current:'en cours', next:'prochaine', past:'terminée'};
function champAttrs(entry,round) { return `data-lmu-open-champ="${esc(entry.id)}"${round ? ` data-lmu-round="${esc(round.key)}"` : ''}`; }
const SHORT_TRACK = {le:'Le Mans', road:'Road Atlanta', cota:'COTA', paul:'Paul Ricard', watkins:'Watkins Glen', long:'Long Beach', laguna:'Laguna Seca', bahrain:'Bahrain', barcelona:'Barcelona', daytona:'Daytona', fuji:'Fuji', imola:'Imola', indianapolis:'Indianapolis', interlagos:'Interlagos', lusail:'Lusail', monza:'Monza', portimao:'Portimão', sebring:'Sebring', silverstone:'Silverstone', spa:'Spa'};
// Short name for the round cells, keeping the layout: « Watkins Glen (Short) », « Spa (Endurance) ».
const shortTrack = r => {
  const k = String(r?.circuit || '').split('-')[0], title = trackTitle(r);
  if (!SHORT_TRACK[k] || circuitLabel(r.circuit,'lmu') === 'Circuit à préciser') return title;
  const layout = title.match(/\s(\([^)]*\))$/)?.[1];
  return `${SHORT_TRACK[k]}${layout ? ` ${layout}` : ''}`;
};
const monthFmt = new Intl.DateTimeFormat('fr-FR',{month:'short',timeZone:'Europe/Paris'});
const dayNumFmt = new Intl.DateTimeFormat('fr-FR',{day:'numeric',timeZone:'Europe/Paris'});
function shortRange(weekStart) {
  const a = Date.parse(`${weekStart}T12:00:00Z`);
  if (!Number.isFinite(a)) return '';
  const b = a + 6*DAY_MS;
  return monthFmt.format(a) === monthFmt.format(b) ? `${dayNumFmt.format(a)}–${dayNumFmt.format(b)} ${monthFmt.format(b)}` : `${dayFmt.format(a)} – ${dayFmt.format(b)}`;
}
const teamWhen = r => parisStartsByDay(r.starts).map(row => `${row.dayLabel} · ${row.times.join(', ')}`).join(' / ') || 'Horaires à venir';
const roundWhen = (round, kind) => kind === 'team' ? teamWhen(round) : shortRange(round.weekStart);
function roundCell(entry, round, st, selected = null) {
  const status = roundState(round,entry.kind,st);
  return `<button type="button" title="${esc(trackTitle(round))}" class="solo-round${status ? ` is-${status}` : ''}${selected && selected.key === round.key ? ' is-selected' : ''}" ${champAttrs(entry,round)}${selected ? ` aria-pressed="${selected.key === round.key}"` : ''}>${photo(round)}<span class="solo-round-text"><small>Manche ${esc(round.number)}${status ? ` · ${ROUND_WORD[status]}` : ''}</small><b>${esc(shortTrack(round))}</b><i>${esc(roundWhen(round,entry.kind))}</i></span></button>`;
}
const NEXT_ICON = '<svg class="calendar-count-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4h18v18H3zM16 2v4M8 2v4M3 10h18"/></svg>';
function champCard(entry) {
  const s = entry.series, rounds = getRounds(s), st = champState(rounds,entry.kind);
  const rank = rankFromRequirement(s.requirement,'platinum');
  const focus = st.current || st.next || st.focus;
  // The list shows the round in progress and the next one only (Nathan 21/12): all rounds are on the championship page.
  const after = focus ? rounds[rounds.indexOf(focus)+1] : null;
  const live = focus && roundState(focus,entry.kind,st) === 'current';
  const state = !focus ? 'Aucune manche annoncée' : !st.current && !st.next ? 'Saison terminée' : live ? 'En cours' : 'Prochaine';
  const when = !focus ? '' : entry.kind === 'team' ? teamWhen(focus) : live ? `Jusqu'au ${dayFmt.format(Date.parse(`${focus.weekStart}T12:00:00Z`)+6*DAY_MS)}` : shortRange(focus.weekStart);
  const length = focus?.durationMinutes || s.durationMinutes; // a round may be longer than the series' default
  const meta = [length ? `Course ${formatDuration(length)}` : '', translateSetup(s.setup), s.tyres ? `${s.tyres} pneus` : '', s.attempts ? countLabel(s.attempts,'tentative','tentatives') : '', s.dropRounds ? countLabel(s.dropRounds,'manche joker','manches joker') : ''].filter(Boolean);
  return calCard({item:focus, attrs:champAttrs(entry,focus), rank, extra:' lmu-champ', kind:`Championnat ${entry.kind === 'solo' ? 'Solo' : 'Équipe'}`,
    sr:translateRequirement(s.requirement,RANK_LABEL[rank]), pill:focus ? `Manche ${focus.number}/${rounds.length}` : '—', name:s.name, track:focus ? shortTrack(focus) : '', list:s.categories, meta,
    when:`<b class="solo-card-state">${esc(state)}</b>${when ? `<small>${esc(when)}</small>` : ''}`,
    after:focus ? `${NEXT_ICON}${after ? `Ensuite : ${esc(shortTrack(after))}` : 'Dernière manche'}` : ''});
}
function renderChampionships(season) {
  const all = championshipEntries(season);
  const entries = all.filter(e => champFilter === 'all' || e.kind === champFilter);
  const kinds = [['all','Tout'],['solo','Solo'],['team','Équipe']].filter(([k]) => k === 'all' || all.some(e => e.kind === k));
  const top = `<div class="solo-top">${tabs()}<div class="solo-week"><span><b>${season?.season ? `Saison ${esc(season.season)}` : 'Saison'}</b><small>${esc(seasonRangeText(season))}</small></span></div>
    <div class="solo-tiers" role="group" aria-label="Filtrer les championnats">${kinds.map(([k,l]) => pill('data-lmu-champ-filter',k,l,champFilter)).join('')}</div></div>`;
  const notes = {solo:'Une semaine par manche, du mardi au lundi.', team:'Horaires fixes, heure de Paris.'};
  const sections = [['solo','Solo'],['team','Équipe']].map(([kind,title]) => [kind,title,entries.filter(e => e.kind === kind)]).filter(([, , list]) => list.length)
    .map(([kind,title,list]) => `<section class="solo-section" ${rankStyle('weekly')}>${levelHead(title,'',list.length,['championnat','championnats'])}<p class="solo-note">${notes[kind]}</p><div class="solo-race-grid solo-champ-grid event-agenda tdz-agenda">${list.map(champCard).join('')}</div></section>`);
  return top+`<div class="solo-list">${sections.join('') || empty('Aucun championnat annoncé pour ce filtre.')}</div>`;
}
// Championship page in the Endurance page style (Nathan 21/12): same header, starts in day columns, rounds on the right.
const longDayFmt = new Intl.DateTimeFormat('fr-FR',{weekday:'long',timeZone:'Europe/Paris'});
const longDateNoYear = new Intl.DateTimeFormat('fr-FR',{day:'numeric',month:'long',timeZone:'Europe/Paris'});
const shortDayFmt = new Intl.DateTimeFormat('fr-FR',{weekday:'short',timeZone:'Europe/Paris'});
function roundStarts(series, round, solo) {
  if (!solo) return (round.starts || []).filter(Number.isFinite);
  const rules = Array.isArray(series.scheduleRules) && series.scheduleRules.length ? series.scheduleRules : parseFallbackScheduleRules(series.scheduleRaw);
  return roundStartsFromRules(rules,round.weekStart,series.opensMinutes);
}
function startsPlanning(starts) {
  const days = new Map();
  for (const ts of starts) { const key = parisDayKeyFmt.format(new Date(ts)); if (!days.has(key)) days.set(key,[]); days.get(key).push(ts); }
  if (!days.size) return `<p class="lmu-solo-empty">Horaires à venir</p>`;
  const cols = [...days.values()];
  // Table rows like the Endurance page: each start of a day on its own row, never drawn on top of each other.
  return `<section class="departure-planning is-table solo-planning" style="--days:${cols.length};--rows:${Math.max(...cols.map(list => list.length))}" aria-label="Départs de la manche"><div class="planning-scroll"><div class="planning-days">${cols.map(list => `<section class="planning-day is-active"><div class="planning-day-head"><span class="planning-day-name"><strong>${esc(cap(longDayFmt.format(list[0])))}</strong><span>${esc(longDateNoYear.format(list[0]))}</span></span><small>${countLabel(list.length,'départ','départs')}</small></div>${list.map((ts,i) => `<div class="planning-start is-compact solo-plan-start" style="--row:${i+2}"><span class="planning-start-head"><strong><span class="planning-start-word">Départ </span>${esc(formatClockParis(ts))}</strong></span></div>`).join('')}</section>`).join('')}</div></div></section>`;
}
function roundDateBlock(round, solo, starts) {
  const a = solo ? Date.parse(`${round.weekStart}T12:00:00Z`) : starts[0], b = solo ? a + 6*DAY_MS : starts.at(-1);
  if (!Number.isFinite(a)) return '';
  const same = parisDayKeyFmt.format(new Date(a)) === parisDayKeyFmt.format(new Date(b));
  if (same) return `<span class="race-date"><small>${esc(shortDayFmt.format(a))}</small><strong>${esc(dayNumFmt.format(a))}</strong><small>${esc(monthFmt.format(a))}</small></span>`;
  const sameMonth = monthFmt.format(a) === monthFmt.format(b);
  return `<span class="race-date is-range"><small>${esc(shortDayFmt.format(a))} → ${esc(shortDayFmt.format(b))}</small><strong>${esc(sameMonth ? `${dayNumFmt.format(a)}–${dayNumFmt.format(b)}` : `${dayFmt.format(a)} – ${dayFmt.format(b)}`)}</strong>${sameMonth ? `<small>${esc(monthFmt.format(b))}</small>` : ''}</span>`;
}
function champDetail(entry, season, selectedKey) {
  const {series,kind} = entry, rounds = getRounds(series), st = champState(rounds,kind);
  const round = rounds.find(r => r.key === selectedKey) || st.current || st.next || st.focus;
  const rank = rankFromRequirement(series.requirement,'platinum');
  const solo = kind === 'solo';
  const item = {...series,...round,durationMinutes:round?.durationMinutes || series.durationMinutes};
  const status = round ? roundState(round,kind,st) : '';
  const label = round ? `Manche ${round.number}/${rounds.length}${status === 'current' ? ' en cours' : status === 'past' ? ' terminée' : status === 'next' ? ' · prochaine' : ''}` : 'Aucune manche annoncée';
  const {practice,quali} = sessionMinutes(series);
  const starts = round ? roundStarts(series,round,solo) : [];
  const chip = (icon, value, tip) => `<span class="race-info-chip" data-tip="${esc(tip)}" aria-label="${esc(tip)}">${icon ? RACE_INFO_ICONS[icon] : ''}<b>${esc(value)}</b></span>`;
  const text = (name, value) => value ? `<span class="race-info-chip solo-text-chip"><span>${esc(name)}</span><b>${esc(value)}</b></span>` : '';
  const short = id => { const fact = raceFacts.find(([key]) => key === id); const v = fact?.[2](id === 'tyres' || id === 'fuel' ? item : series); return v ? cap((SHORT_RULES[id] || (x => x))(v)) : ''; };
  const chips = [
    text('Course',duration(item)), practice != null ? text('Essais',formatDuration(practice)) : '', quali != null ? text('Qualifs',formatDuration(quali)) : '',
    short('limits') ? chip('trackLimits',short('limits'),'Limites de piste') : '', short('tyres') ? chip('tyres',short('tyres'),'Pneus') : '', short('grid') ? chip('grid',short('grid'),'Grille') : '',
    text('Réglages',short('setup')), text('Aides',short('assists')), text('Couvertures',short('warmers')), text('Énergie',short('fuel')),
    series.attempts != null ? text('Tentatives',String(series.attempts)) : '', series.dropRounds != null ? text('Manches joker',String(series.dropRounds)) : ''
  ].join('');
  const art = round || {};
  const header = `<div class="event-header event-header-compact race-header event-type-official is-endurance-detail endurance-sim-lmu${endurancePanoramaClass(art,'lmu')} solo-champ-header" ${rankStyle(rank)}><div class="endurance-detail-hero">${enduranceArtwork(art,'lmu')}${art.circuit ? circuitVisual(art.circuit) : ''}<div class="race-card-top endurance-detail-content"><div class="race-head"><div class="endurance-detail-meta">${round ? roundDateBlock(round,solo,starts) : ''}<span class="race-badges"><span class="event-type-badge solo-round-badge">${esc(label)}</span><span class="event-type-badge solo-sr-badge">${esc(translateRequirement(series.requirement,RANK_LABEL[rank]))} · ${solo ? 'Solo' : 'Équipe'}</span></span></div><h1 class="event-title event-name">${esc(series.name)}</h1><span class="race-meta">${esc(round ? trackTitle(round) : '')}</span>${categories(series.categories)}<span class="race-info-chips">${chips}</span></div></div></div></div>`;
  const teamLink = !solo && round?.eventId ? `<a class="secondary-button solo-action solo-primary" href="${esc(eventHref('lmu',round.eventId))}">Ouvrir la fiche Endurance →</a>` : '';
  const main = `<h2 class="solo-block-title">${solo ? 'Départs de la manche' : 'Départs'} <small>Heure de Paris</small></h2>${startsPlanning(starts)}${teamLink}`;
  const side = `<section class="solo-block"><h2 class="solo-block-title">Les ${rounds.length} manches <small>Choisis une manche pour la voir</small></h2><div class="solo-rounds">${rounds.map(r => roundCell(entry,r,st,round || {})).join('')}</div></section>`;
  const review = round ? (solo ? topicReviewMarkup(roundTopic(season,series,round)) : topicReviewMarkup('',{eventId:round.eventId})) : '';
  return back('Retour aux championnats')+header+`<div class="solo-detail" ${rankStyle(rank)}><div class="solo-champ-layout"><div class="solo-champ-main">${main}</div><aside class="solo-champ-side">${side}</aside></div></div>`+review;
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
  else if (detailView?.kind === 'race') body = raceDetail(detailView);
  else if (detailView?.kind === 'champ') {
    const entry = championshipEntries(season).find(e => e.id === detailView.id);
    body = entry ? champDetail(entry,season,detailView.round) : renderChampionships(season);
  } else body = activeTab === 'championships' ? renderChampionships(season) : renderWeekly(weeks);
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
    if (label) { const next = [...app.querySelectorAll('.solo-step')].find(b => b.getAttribute('aria-label') === label && !b.disabled); (next || app.querySelector('.solo-step:not(:disabled)'))?.focus(); }
    return;
  }
  if (d.lmuTier) { tierFilter = d.lmuTier; draw(); focusControl(`[data-lmu-tier="${tierFilter}"]`); return; }
  if (d.lmuChampFilter) { champFilter = d.lmuChampFilter; draw(); focusControl(`[data-lmu-champ-filter="${champFilter}"]`); }
});

