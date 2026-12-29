// Pure parsers for official Le Mans Ultimate schedules (followed Discord announcements,
// lemansultimate.com articles, official Season forum threads, and manual paste fallback).
// Only Team Special Events and Team Championships ever map to calendar endurance events;
// Daily, Weekly Solo, and Solo Championships stay strictly in the read-only weekly solo view.

import type {Row} from './types.ts';
import {catalogForGame} from '../shared/catalog.ts';
import {roundStartsFromRules, LMU_ROUND_OPENS_MINUTES} from '../shared/lmu-schedule.ts';

const DAY_MS = 86_400_000;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WEEKDAYS: Record<string, number> = {sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6};

const stripTags = (html: string) =>
  String(html || '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '\n')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|h[1-6]|tr|section|article|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&ndash;|&#8211;/gi, '–')
    .replace(/&mdash;|&#8212;/gi, '—')
    .replace(/&rsquo;|&#8217;/gi, '’')
    .replace(/&quot;/gi, '"')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/\r\n?/g, '\n');

const cleanMarkdown = (text: string) =>
  String(text || '')
    .replace(/<a?:[a-zA-Z0-9_]+:\d+>/g, ' ')
    .replace(/(?<!\d):[a-zA-Z0-9_+-]{2,}:(?!\d)/g, ' ')
    .replace(/[*_`~]/g, '')
    .replace(/[\u200b\ufeff]/g, '')
    .replace(/\r\n?/g, '\n');

const stripLinePrefix = (line: string) =>
  String(line || '')
    .replace(/^\s*(?:>+\s*)?(?:#+\s*|[-•*]\s+)?/, '')
    .trim();

const stripLeadingDecor = (line: string) =>
  stripLinePrefix(line)
    .replace(/^[^\p{L}\p{N}]+/u, '')
    .trim();

const normalize = (value: unknown) =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const slug = (value: unknown) =>
  normalize(value)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);

const parisParts = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Paris',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
});

export function parisDeparture(startsAt: number, tbd = false) {
  const parts = Object.fromEntries(parisParts.formatToParts(new Date(startsAt)).map(p => [p.type, p.value]));
  return {date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}`, startsAt, ...(tbd ? {tbd: true} : {})};
}

// Track names + layouts -> LMU circuit ids in shared/catalog.ts (specific variants first).
const LMU_TRACK_PATTERNS: [RegExp, string][] = [
  [/bahrain.*endurance/, 'bahrain-endurance'],
  [/bahrain.*outer/, 'bahrain-outer'],
  [/bahrain.*paddock/, 'bahrain-paddock'],
  [/bahrain/, 'bahrain'],
  [/barcelona|catalunya/, 'barcelona'],
  [/(?:circuit of the americas|\bcota\b).*national/, 'cota-national'],
  [/circuit of the americas|\bcota\b/, 'cota'],
  [/daytona/, 'daytona'],
  [/fuji.*classic/, 'fuji-classic'],
  [/fuji/, 'fuji'],
  [/imola.*elms/, 'imola-elms'],
  [/imola|enzo e dino ferrari/, 'imola'],
  [/indianapolis|\bindy\b/, 'indianapolis'],
  [/interlagos|jose carlos pace/, 'interlagos'],
  [/laguna\s*seca/, 'laguna-seca'],
  [/(?:le\s*mans|sarthe).*mulsanne/, 'le-mans-mulsanne'],
  [/le\s*mans|sarthe/, 'le-mans'],
  [/long\s*beach/, 'long-beach'],
  [/(?:lusail|qatar).*short/, ''], // Qatar Short is not an endurance layout in LMU_CIRCUITS.
  [/lusail|qatar/, 'lusail'],
  [/monza.*(?:curva\s*grande|\bcg\b)/, 'monza-curva-grande'],
  [/monza/, 'monza'],
  [/paul\s*ricard.*1a[\s-]*v2.*short/, 'paul-ricard-1a-v2-short'],
  [/paul\s*ricard.*1a[\s-]*v2/, 'paul-ricard'],
  [/paul\s*ricard.*3a/, 'paul-ricard-3a'],
  [/paul\s*ricard.*1a\b/, 'paul-ricard-1a'],
  [/paul\s*ricard/, 'paul-ricard'],
  [/(?:portimao|algarve).*elms/, 'portimao-elms'],
  [/portimao|algarve/, 'portimao'],
  [/road\s*atlanta/, 'road-atlanta'],
  [/sebring.*school/, 'sebring-school'],
  [/sebring/, 'sebring'],
  [/silverstone.*wec/, 'silverstone-wec'],
  [/silverstone.*national/, 'silverstone-national'],
  [/silverstone.*international/, 'silverstone-international'],
  [/silverstone/, 'silverstone'],
  [/spa(?:[\s-]*francorchamps)?.*endurance/, 'spa-endurance'],
  [/spa(?:[\s-]*francorchamps)?.*elms/, 'spa-elms'],
  [/spa(?:[\s-]*francorchamps)?/, 'spa'],
  [/watkins\s*glen.*short|\bthe\s+glen\b.*short/, 'watkins-glen-short'],
  [/watkins\s*glen|\bthe\s+glen\b/, 'watkins-glen']
];

export function matchLmuCircuit(raw: any) {
  const spaced = String(raw || '').replace(/([a-z])([A-Z])/g, '$1 $2');
  const norm = normalize(spaced);
  if (!norm || /\btba\b|\btbd\b/.test(norm)) return '';
  for (const [pattern, id] of LMU_TRACK_PATTERNS) {
    if (pattern.test(norm)) return id;
  }
  return '';
}

export function matchLmuCategories(raw: any, context = '') {
  const text = normalize(`${raw || ''}`);
  if (/\ball\s+(?:car\s+)?classes\b/.test(text)) return Object.keys(catalogForGame('lmu').categories);
  const ctx = normalize(`${context || ''}`);
  const found: string[] = [];
  const add = (cat: string) => {
    if (!found.includes(cat)) found.push(cat);
  };
  if (/\bhypercar\b|\bhyper\b|\blmh\b|\blmdh\b/.test(text)) add('Hypercar');
  if (/lmp2\s*\(\s*elms\s*\)|elms\s+lmp2/.test(text)) add('LMP2 ELMS');
  if (/lmp2\s*\(\s*wec\s*\)|wec\s+lmp2/.test(text)) add('LMP2 WEC');
  if (/\blmp2\b/.test(text) && !found.includes('LMP2 ELMS') && !found.includes('LMP2 WEC')) {
    add(/\belms\b|\blmp3\b/.test(text) || /\belms\b/.test(ctx) ? 'LMP2 ELMS' : 'LMP2 WEC');
  }
  if (/\blmp3\b/.test(text)) add('LMP3');
  if (/\blmgt3\b|\bgt3\b/.test(text)) add('GT3');
  if (/\blmgte\b|\bgte\b/.test(text)) add('GTE');
  if (/garage\s*56|nascar|camaro\s*zl1|\bzl1\b|\binnovative\b/.test(text)) add('Innovative');
  return found;
}

function parseMonthIndex(token: string) {
  const norm = normalize(token).slice(0, 3);
  return MONTHS.indexOf(norm);
}

// A date without a year takes the year closest to `near` (the publication date): a calendar published in December
// for January lands in the next year, never in the past one. Without `near`, the fallback year is used.
function datedUtc(month: number, day: number, year: number | null, fallbackYear: number | null, near: number | null) {
  if (year) return Date.UTC(year, month, day);
  if (near != null && Number.isFinite(near)) {
    const base = new Date(near).getUTCFullYear();
    return [base - 1, base, base + 1]
      .map(y => Date.UTC(y, month, day))
      .reduce((best, ms) => (Math.abs(ms - near) < Math.abs(best - near) ? ms : best));
  }
  return fallbackYear ? Date.UTC(fallbackYear, month, day) : null;
}

export function parseDateUtc(raw: any, fallbackYear: number | null = null, {near = null}: {near?: number | null} = {}) {
  const s = String(raw || '').trim();
  let m = s.match(/(\d{1,2})(?:\s*(?:st|nd|rd|th))?\s+([A-Za-z]+)(?:\s+(20\d{2}))?/i);
  if (m) {
    const day = Number(m[1]),
      month = parseMonthIndex(m[2]),
      year = m[3] ? Number(m[3]) : null;
    if (month >= 0 && day >= 1 && day <= 31) {
      const ms = datedUtc(month, day, year, fallbackYear, near);
      if (ms != null) return ms;
    }
  }
  m = s.match(/([A-Za-z]+)\s+(\d{1,2})(?:\s*(?:st|nd|rd|th))?,?\s+(20\d{2})/i);
  if (m) {
    const day = Number(m[2]),
      month = parseMonthIndex(m[1]),
      year = Number(m[3]);
    if (month >= 0 && day >= 1 && day <= 31) return Date.UTC(year, month, day);
  }
  m = s.match(/(\d{1,2})\/(\d{1,2})(?:\/(20\d{2}|\d{2}))?/);
  if (m) {
    const day = Number(m[1]),
      month = Number(m[2]) - 1;
    const year = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : null;
    if (month >= 0 && month < 12 && day >= 1 && day <= 31) return datedUtc(month, day, year, fallbackYear, near);
  }
  return null;
}

export function isoDateUtc(ms: number) {
  return new Date(ms).toISOString().slice(0, 10);
}

function parseDurationMinutes(text: string) {
  const s = normalize(text);
  let m = s.match(/\b(\d+)\s*h\s*(\d{1,2})\s*m\b/);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  m = s.match(/\b(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b/);
  if (m) return Math.round(Number(m[1]) * 60);
  m = s.match(/\b(\d{2,4})\s*(?:min(?:utes?)?|m)\b(?:\s*races?)?/);
  if (m) return Number(m[1]);
  return null;
}

function parseHourMinute(token: string) {
  const s = String(token || '').trim();
  const m = s.match(/^(\d{2}):?(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]),
    min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return {h, min};
}

function resolveDayInWeek(weekStartMs: number, dayIndex: number) {
  const startDow = new Date(weekStartMs).getUTCDay();
  const offset = (dayIndex - startDow + 7) % 7;
  return weekStartMs + offset * DAY_MS;
}

function parseUtcDaysAndTimes(line: string, weekStartMs: number) {
  const raw = String(line || '')
    .replace(/^UTC\s*Days\s*&?\s*Times\s*:\s*/i, '')
    .trim();
  const atIndex = raw.indexOf('@');
  if (atIndex < 0) return {starts: [], cadence: '', summary: raw};
  const dayPart = raw.slice(0, atIndex),
    timePart = raw.slice(atIndex + 1).trim();
  const days: number[] = [];
  for (const m of normalize(dayPart).matchAll(/\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*\b/g)) {
    const idx = WEEKDAYS[m[1]];
    if (idx != null && !days.includes(idx)) days.push(idx);
  }
  if (/every\s+/i.test(timePart)) {
    return {starts: [], cadence: timePart, days, summary: raw};
  }
  const times = [];
  for (const m of timePart.matchAll(/\b(\d{2}:?\d{2})\b/g)) {
    const hm = parseHourMinute(m[1]);
    if (hm) times.push(hm);
  }
  const starts = [];
  if (Number.isFinite(weekStartMs) && days.length && times.length) {
    for (const dayIdx of days) {
      const dayUtc = resolveDayInWeek(weekStartMs, dayIdx);
      for (const {h, min} of times) starts.push(dayUtc + h * 3_600_000 + min * 60_000);
    }
  }
  return {starts: [...new Set(starts)].sort((a, b) => a - b), cadence: '', days, summary: raw};
}

function skyFromWeatherText(weather: string, raw = '') {
  const norm = normalize(`${weather || ''} ${raw || ''}`);
  if (/storm|thunder|orage/.test(norm)) return 'overcastStorm';
  if (/heavy\s*rain|forte\s*pluie/.test(norm)) return 'overcastHeavyRain';
  if (/light\s*rain|pluie\s*legere/.test(norm)) return 'overcastLightRain';
  if (/\brain\b|wet|pluie/.test(norm)) return 'overcastRain';
  if (/drizzle|shower|bruine/.test(norm)) return 'cloudyDrizzle';
  if (/changeable|mixed|variable|partly\s*cloud|chance\s+of\s+rain/.test(norm)) return 'partlyCloudy';
  if (/mostly\s*cloud/.test(norm)) return 'mostlyCloudy';
  if (/overcast|couvert/.test(norm)) return 'overcast';
  if (/light\s*cloud|cloud|nuage/.test(norm)) return 'lightClouds';
  if (/clear|sunny|\bdry\b|degage|ensoleille/.test(norm)) return 'clear';
  return '';
}

// Unknown weather stays unknown: no slots at all rather than an invented clear sky.
function uniformWeatherSlots(sky: string): {weatherSlots?: string[]} {
  return sky ? {weatherSlots: [sky, sky, sky, sky, sky]} : {};
}

function parseWeatherInfo(lines: string[]) {
  const joined = lines.join(' · ');
  const norm = normalize(joined);
  if (!norm) return {};
  let weather = '';
  if (/storm|heavy\s*rain|\brain\b|wet/.test(norm)) weather = 'rain';
  else if (/drizzle|shower|changeable|mixed|variable|chance of rain/.test(norm)) weather = 'mixed';
  else if (/clear|sunny|dry|overcast|cloud/.test(norm)) weather = 'dry';
  const sky = skyFromWeatherText(weather, joined);
  const raceLine = lines.find(l => /race\s+start\s+time/i.test(l)) || lines[0] || '';
  const startTime = raceLine.match(/in-game:\s*([0-9:]{1,5}\s*(?:am|pm)?)/i)?.[1]?.trim() || '';
  const tempLow = raceLine.match(/temp\s*low:\s*(\d+)\s*c/i)?.[1];
  const tempHigh = raceLine.match(/temp\s*high:\s*(\d+)\s*c/i)?.[1];
  const tempSingle = raceLine.match(/temp\s*:\s*(\d+)\s*c/i)?.[1] || raceLine.match(/temp\s+(\d+)\s*c/i)?.[1];
  const bits = [];
  if (tempLow && tempHigh) bits.push(`${tempLow}–${tempHigh} °C`);
  else if (tempSingle) bits.push(`${tempSingle} °C`);
  if (startTime) bits.push(`départ ${startTime} jeu`);
  const weatherNote = bits.join(' · ').slice(0, 60);
  return {...(weather ? {weather} : {}), ...(sky ? {sky} : {}), ...(weatherNote ? {weatherNote} : {})};
}

function parseRaceEntryLine(line: string, defaults: Row = {}) {
  const cleanLine = stripLinePrefix(line);
  const colon = cleanLine.indexOf(':');
  if (colon < 1) return null;
  let rawTitle = cleanLine.slice(0, colon).trim();
  const rest = cleanLine.slice(colon + 1).trim();
  if (!rest || /^starts\s+every/i.test(rawTitle) || /^utc\s+days/i.test(rawTitle) || /^(?:qualifying|race)\s+start\s+time/i.test(rawTitle))
    return null;
  const bracket = rawTitle.match(/\[([^\]]+)\]/);
  const requirement = bracket ? bracket[1].replace(/\s+/g, ' ').trim() : '';
  const name = rawTitle
    .replace(/\[[^\]]*\]/g, '')
    .replace(/^[^\p{L}\p{N}]+/u, '')
    .replace(/[^\p{L}\p{N})]+$/u, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!name) return null;
  const parts = rest
    .split(',')
    .map(p => p.trim())
    .filter(Boolean);
  const trackRaw = parts[0] || '';
  const circuit = matchLmuCircuit(trackRaw);
  const categories = matchLmuCategories(rest, name);
  const grid = Number(rest.match(/\b(\d{1,3})\s*car\s*splits?\b/i)?.[1]) || defaults.grid || null;
  const durationMinutes = parseDurationMinutes(rest) || defaults.durationMinutes || null;
  const tyres = Number(rest.match(/\btyres?\s*:\s*(\d{1,2})\b/i)?.[1]) || defaults.tyres || null;
  const setup = /\bfixed\s*setup\b/i.test(rest) ? 'Fixe' : /\bopen\s*setup\b/i.test(rest) ? 'Ouvert' : defaults.setup || '';
  const tyreWarmers = /\bno\s*tyre\s*warmers?\b/i.test(rest)
    ? false
    : /\btyre\s*warmers?\s*enabled\b/i.test(rest)
      ? true
      : (defaults.tyreWarmers ?? null);
  const trackLimits = /track\s*limits?\s*disabled/i.test(rest)
    ? 'Désactivées'
    : /strict/i.test(rest)
      ? 'strict'
      : defaults.trackLimits || '';
  const fuelNotes = [...rest.matchAll(/\(([^)]*(?:fuel|ve|nrg)[^)]*)\)|\b(\d+%\s*VE(?:\/NRG)?)/gi)]
    .map(m => (m[1] || m[2] || '').trim())
    .filter(Boolean);
  return {
    name,
    requirement,
    trackRaw,
    circuit,
    categories,
    grid,
    durationMinutes,
    tyres,
    setup,
    tyreWarmers,
    trackLimits,
    fuelNote: [...new Set(fuelNotes)].join(' · '),
    every: defaults.every || ''
  };
}

export function parseDiscordWeeklyMessage(rawText: string, {publishedAt = Date.now(), messageId = '', source = 'discord'} = {}) {
  const cleaned = cleanMarkdown(rawText);
  const lines = cleaned.split('\n').map(stripLinePrefix).filter(Boolean);
  const headerLine = lines.find(l => /(?:daily\s+)?race\s+schedule\s+from\s*:/i.test(l) || /race\s*control\s+events?\s+schedule/i.test(l));
  if (!headerLine) return null;
  const fallbackYear = new Date(publishedAt).getUTCFullYear();
  const datePart = headerLine
    .replace(/^.*?(?:from\s*:|\(from\s+)/i, '')
    .replace(/\).*$/, '')
    .trim();
  const weekStartMs = parseDateUtc(datePart, fallbackYear, {near: publishedAt});
  if (weekStartMs == null || !Number.isFinite(weekStartMs)) return null;
  const weekStart = isoDateUtc(weekStartMs);

  const daily: Record<string, Row> = {
    bronze: {tier: 'Beginner', sr: 'Bronze SR', rules: '', cadence: '', races: []},
    silver: {tier: 'Intermediate', sr: 'Silver SR', rules: '', cadence: '', races: []},
    gold: {tier: 'Advanced', sr: 'Gold SR', rules: '', cadence: '', races: []}
  };
  const weekly: Row[] = [];
  const specialEvents: Row[] = [];

  let section = '';
  let defaults: Row = {};
  // The Solo sections the message has, even empty (« None this week »): only those replace the saved week.
  const sections = new Set();
  let saidEmpty = false;
  let pendingEntry: Row | null = null;
  let pendingKind = '';
  let pendingWeather: string[] = [];

  const flushPending = () => {
    if (!pendingEntry) return;
    const weather = parseWeatherInfo(pendingWeather);
    if (pendingKind === 'special') {
      specialEvents.push({...pendingEntry, ...weather});
    } else if (pendingKind === 'weekly') {
      weekly.push({...pendingEntry, ...weather});
    }
    pendingEntry = null;
    pendingKind = '';
    pendingWeather = [];
  };

  for (const line of lines) {
    if (line === headerLine) continue;
    const heading = stripLeadingDecor(line);
    if (/^beginner\b/i.test(heading)) {
      flushPending();
      section = 'bronze';
      sections.add(section);
      defaults = {};
      continue;
    }
    if (/^intermediate\b/i.test(heading)) {
      flushPending();
      section = 'silver';
      sections.add(section);
      defaults = {};
      continue;
    }
    if (/^advanced\b/i.test(heading)) {
      flushPending();
      section = 'gold';
      sections.add(section);
      defaults = {};
      continue;
    }
    if (/^weekly\s+races?\b/i.test(heading)) {
      flushPending();
      section = 'weekly';
      sections.add(section);
      defaults = {};
      continue;
    }
    if (/^special\s+events?\b/i.test(heading)) {
      flushPending();
      section = /\bsolo\b/i.test(heading) ? 'special-solo' : 'special';
      defaults = {};
      continue;
    }

    if (section === 'bronze' || section === 'silver' || section === 'gold') {
      if (/^starts\s+every\b/i.test(heading)) {
        const every = heading.match(/starts\s+every\s+([0-9]+\s*(?:min|m|h|hr))/i)?.[1] || '';
        const grid = Number(heading.match(/\b(\d{1,3})\s*car\s*splits?\b/i)?.[1]) || defaults.grid || null;
        // « starts every 20min, 30m races »: the first number is the frequency, never the race length.
        const durationMinutes =
          parseDurationMinutes(heading.replace(/starts\s+every\s+\d+\s*(?:min|m|h|hr)\b/i, '')) || defaults.durationMinutes || null;
        const tyres = Number(heading.match(/\btyres?\s*:\s*(\d{1,2})\b/i)?.[1]) || defaults.tyres || null;
        const tyreWarmers = /\bno\s*tyre\s*warmers?\b/i.test(heading)
          ? false
          : /\btyre\s*warmers?\s*enabled\b/i.test(heading)
            ? true
            : (defaults.tyreWarmers ?? null);
        const assists = /\bhigh\s+assists?\b/i.test(heading)
          ? 'high'
          : /\blow\s+assists?\b/i.test(heading)
            ? 'low'
            : /\bno\s+assists?\b/i.test(heading)
              ? 'none'
              : defaults.assists || '';
        defaults = {...defaults, every, grid, durationMinutes, tyres, tyreWarmers, assists};
        if (!daily[section].cadence) daily[section].cadence = every ? `Toutes les ${every}` : heading;
        else if (every && !daily[section].cadence.includes(every)) daily[section].cadence += ` / ${every}`;
        if (!daily[section].rules) daily[section].rules = heading;
        continue;
      }
      const parsed = parseRaceEntryLine(line, defaults);
      if (parsed) daily[section].races.push({...parsed, assists: defaults.assists || ''});
      continue;
    }

    if (section === 'weekly' || section === 'special' || section === 'special-solo') {
      if (/^utc\s+days\s*&?\s*times\s*:/i.test(heading)) {
        if (pendingEntry) {
          const schedule = parseUtcDaysAndTimes(heading, weekStartMs);
          pendingEntry.starts = schedule.starts;
          pendingEntry.scheduleSummary = schedule.summary;
          pendingEntry.scheduleDays = schedule.days;
          pendingEntry.cadence = schedule.cadence;
        }
        continue;
      }
      if (/^(?:qualifying|race)\s+start\s+time/i.test(heading)) {
        if (pendingEntry) pendingWeather.push(heading);
        continue;
      }
      if (/^none\s+this\s+week/i.test(heading)) {
        saidEmpty = true;
        continue;
      }
      // Continuation line of a wrapped Discord race description (e.g. "Classes, 54 car splits, 360m races...")
      if (pendingEntry && !line.includes(':') && /\b(?:car\s*splits?|races?|setup|tyres?|classes)\b/i.test(line)) {
        const merged = parseRaceEntryLine(`${pendingEntry._rawHead}: ${pendingEntry._rawRest} ${line}`, defaults);
        if (merged) {
          pendingEntry = {
            ...(pendingEntry as Row),
            ...merged,
            _rawHead: pendingEntry._rawHead,
            _rawRest: `${pendingEntry._rawRest} ${line}`
          };
        }
        continue;
      }
      const colon = line.indexOf(':');
      if (colon > 0) {
        const entry = parseRaceEntryLine(line, defaults);
        if (entry) {
          flushPending();
          const isTeamSpecial = section === 'special' && (!entry.durationMinutes || entry.durationMinutes >= 120);
          pendingKind = isTeamSpecial ? 'special' : 'weekly';
          pendingEntry = {
            ...entry,
            starts: [],
            scheduleSummary: '',
            cadence: '',
            _rawHead: line.slice(0, colon),
            _rawRest: line.slice(colon + 1)
          };
        }
      }
    }
  }
  flushPending();

  const teamEvents = specialEvents
    .filter(ev => ev.circuit && ev.categories.length && ev.durationMinutes >= 60)
    .map(ev => {
      const cleanName = ev.name;
      const details: Row = {
        fairShare: true,
        trackLimits: ev.trackLimits === 'strict' || ev.trackLimits === 'normal' ? ev.trackLimits : 'normal',
        ...uniformWeatherSlots(ev.sky || skyFromWeatherText(ev.weather, ev.weatherNote))
      };
      if (ev.grid) details.grid = ev.grid;
      if (ev.tyres) details.tyres = ev.tyres;
      if (ev.weatherNote) details.weatherNote = ev.weatherNote;
      const hasTimes = ev.starts.length > 0 && ev.starts.length <= 30;
      const fallbackStart = resolveDayInWeek(weekStartMs, 0) + 22 * 3_600_000;
      return {
        externalId: `lmu:special:${weekStart}:${ev.circuit}`,
        identity: `lmu:special:${weekStart}:${ev.circuit}`,
        kind: 'special',
        source,
        messageId,
        weekStart,
        input: {
          name: cleanName,
          format: 'endurance',
          eventType: 'special',
          circuit: ev.circuit,
          durationMinutes: Math.min(1440, Math.max(60, Math.round(ev.durationMinutes / 5) * 5)),
          categories: ev.categories,
          driverChangeRequired: true,
          schedulePending: !hasTimes,
          details,
          departures: hasTimes ? ev.starts.map((t: number) => parisDeparture(t)) : [parisDeparture(fallbackStart, true)]
        },
        metadata: {
          source,
          weekStart,
          ...(messageId ? {messageId} : {}),
          hasExactTimes: hasTimes,
          startAuthority: hasTimes ? 3 : 1,
          requirement: ev.requirement || ''
        }
      };
    });

  const totalSolo = daily.bronze.races.length + daily.silver.races.length + daily.gold.races.length + weekly.length;
  if (!totalSolo && !teamEvents.length && !saidEmpty) return null;

  const stripInternal = (list: Row[]) => list.map(({_rawHead, _rawRest, ...item}) => item);
  return {
    kind: 'discord-weekly',
    weekStart,
    weekStartMs,
    publishedAt,
    messageId,
    source,
    teamEvents,
    weeklySolo: {
      weekStart,
      source,
      publishedAt,
      daily,
      weekly: stripInternal(weekly),
      sections: [...sections]
    }
  };
}

// The publication date written in an article page (WordPress meta or <time>), or null.
function articlePublishedAt(html: string) {
  const raw =
    String(html || '').match(/<meta[^>]+property=["']article:published_time["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
    String(html || '').match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']article:published_time["']/i)?.[1] ||
    String(html || '').match(/<time[^>]+datetime=["']([^"']+)["']/i)?.[1];
  const ms = raw ? Date.parse(raw) : NaN;
  return Number.isFinite(ms) ? ms : null;
}

// Parses lemansultimate.com quarterly Special Events calendar articles ("w/c 15/12 – 6 Hours Watkins Glen – Hypercar, WEC LMP2, LMGT3").
export function parseSpecialEventsArticle(htmlOrText: string, {url = '', publishedAt = Date.now()} = {}) {
  const text = /<[a-z]/i.test(htmlOrText) ? stripTags(htmlOrText) : cleanMarkdown(htmlOrText);
  const lines = text
    .split('\n')
    .map(l => stripLinePrefix(l).replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  // The year: the one in the title, else the closest to the article's own date (a Q1 calendar published in
  // December is for the next year), else to the sync date.
  const titleYear = Number(text.match(/special\s+events?\s+calendar[^\n]{0,40}\b(20\d{2})\b/i)?.[1]) || null;
  const near = articlePublishedAt(htmlOrText) || publishedAt;
  const events = [];
  const skipped = [];
  const weeks = [];
  let previousWeekMs = null;

  for (const line of lines) {
    const m = line.match(/^w\/c\s*(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)\s*[–—-]\s*(.+)$/i);
    if (!m) continue;
    const rawDate = m[1],
      rest = m[2];
    let weekStartMs = parseDateUtc(rawDate, titleYear, titleYear ? {} : {near});
    if (weekStartMs == null || !Number.isFinite(weekStartMs)) continue;
    // The lines follow each other: with the title's year, a date far before the previous one is in the next year.
    if (titleYear && previousWeekMs != null && weekStartMs < previousWeekMs - 60 * DAY_MS && rawDate.split('/').length < 3) {
      const d = new Date(weekStartMs);
      weekStartMs = Date.UTC(d.getUTCFullYear() + 1, d.getUTCMonth(), d.getUTCDate());
    }
    previousWeekMs = weekStartMs;
    // w/c is normally Monday; align Tuesday weekStart used by Discord schedule (+1 day if Monday).
    const dow = new Date(weekStartMs).getUTCDay();
    const tuesdayMs = dow === 1 ? weekStartMs + DAY_MS : weekStartMs;
    const weekStart = isoDateUtc(tuesdayMs);
    weeks.push(weekStart);

    const segments = rest
      .split(/\s*[–—-]\s*/)
      .map(s => s.trim())
      .filter(Boolean);
    let titlePart = segments[0] || '',
      classPart = segments.slice(1).join(' ');
    if (!classPart && titlePart.includes(',')) {
      const idx = titlePart.indexOf(',');
      classPart = titlePart.slice(idx + 1).trim();
      titlePart = titlePart.slice(0, idx).trim();
    }
    const circuit = matchLmuCircuit(titlePart);
    const durationMinutes = parseDurationMinutes(titlePart);
    const categories = matchLmuCategories(classPart || rest, titlePart);
    if (!circuit || !durationMinutes || !categories.length) {
      skipped.push({line, reason: !circuit ? 'circuit' : !durationMinutes ? 'duration' : 'categories'});
      continue;
    }
    // Use Sunday 22:00 UTC as the TBA horizon so the weekend event stays upcoming until Discord publishes exact times.
    const sundayUtc = resolveDayInWeek(tuesdayMs, 0) + 22 * 3_600_000;
    events.push({
      externalId: `lmu:special:${weekStart}:${circuit}`,
      identity: `lmu:special:${weekStart}:${circuit}`,
      kind: 'special',
      source: 'lemansultimate',
      weekStart,
      input: {
        name: titlePart.replace(/\s+/g, ' ').trim(),
        format: 'endurance',
        eventType: 'special',
        circuit,
        durationMinutes: Math.min(1440, Math.max(60, Math.round(durationMinutes / 5) * 5)),
        categories,
        driverChangeRequired: true,
        schedulePending: true,
        details: {fairShare: true, trackLimits: 'normal'},
        departures: [parisDeparture(sundayUtc, true)]
      },
      metadata: {
        source: 'lemansultimate',
        url,
        weekStart,
        hasExactTimes: false,
        startAuthority: 1
      }
    });
  }
  return {kind: 'special-calendar', url, events, skipped, weeks};
}

function parseTyresByDuration(raw: any) {
  const map: Record<number, number> = {};
  for (const m of String(raw || '').matchAll(/(\d+)\s*h(?:\s*race)?\s*:\s*(\d{1,2})/gi)) {
    map[Number(m[1]) * 60] = Number(m[2]);
  }
  const single = String(raw || '').match(/^\s*(\d{1,2})\b/);
  return {byMinutes: map, defaultTyres: single ? Number(single[1]) : null};
}

function parseSeasonStartSessions(line: string) {
  // Example: "Saturday: 0100, 1200, 1800 UTC" or "Tuesday, Saturday: 1500, 1700 | Wednesday, Sunday (next day UTC): 0100"
  const raw = String(line || '')
    .replace(/^Sessions?\s+start\s*(?:\(UTC\))?\s*:\s*/i, '')
    .trim();
  const segments = raw
    .split('|')
    .map(s => s.trim())
    .filter(Boolean);
  const rules = [];
  for (const seg of segments) {
    const colon = seg.indexOf(':');
    if (colon < 1) continue;
    const dayPart = seg.slice(0, colon),
      timePart = seg.slice(colon + 1);
    const days: number[] = [];
    for (const m of normalize(dayPart).matchAll(/\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*\b/g)) {
      const idx = WEEKDAYS[m[1]];
      if (idx != null && !days.includes(idx)) days.push(idx);
    }
    const times = [];
    for (const m of timePart.matchAll(/\b(\d{2}:?\d{2})\b/g)) {
      const hm = parseHourMinute(m[1]);
      if (hm) times.push(hm);
    }
    if (days.length && times.length) rules.push({days, times});
  }
  return {raw, rules};
}

// Parses official Season Online Championships (forum thread on community.lemansultimate.com or lemansultimate.com article).
export function parseChampionshipSeason(htmlOrText: string, {url = '', publishedAt = Date.now()} = {}) {
  const text = /<[a-z]/i.test(htmlOrText) ? stripTags(htmlOrText) : cleanMarkdown(htmlOrText);
  const lines = text
    .split('\n')
    .map(l => stripLinePrefix(l).replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const full = lines.join('\n');

  const seasonNum =
    Number(
      full.match(/Online\s+Championships?\s*(?::\s*)?Season\s+(\d+)/i)?.[1] ||
        full.match(/Season\s+(\d+)\s+(?:of\s+Le\s+Mans\s+Ultimate\s+)?Online\s+Championships?/i)?.[1]
    ) || null;

  // « starts: 15th Dec 2026 1400 UTC »: each round opens at that hour on its first day.
  const opensRaw = full.match(/Season\s+\d+\s+starts\s*:\s*[^,\n]+?\s(\d{2}):?(\d{2})\s*UTC/i);
  const opensMinutes =
    opensRaw && Number(opensRaw[1]) < 24 && Number(opensRaw[2]) < 60
      ? Number(opensRaw[1]) * 60 + Number(opensRaw[2])
      : LMU_ROUND_OPENS_MINUTES;
  const startMatch =
    full.match(/Season\s+\d+\s+starts\s*:\s*([^,\n]+?)(?:\s+\d{4}\s*UTC)?(?:,|\s+ends)/i) ||
    full.match(/gets\s+underway\s+(?:[A-Za-z]+\s+)?(\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]+(?:\s+20\d{2})?)/i) ||
    full.match(/kicks\s+off\s+(\d{1,2}\s+[A-Za-z]+\s+20\d{2})/i);
  const endMatch = full.match(/ends\s*:\s*([^\n]+)/i);
  const fallbackYear = new Date(publishedAt).getUTCFullYear();
  const seasonStartMs = startMatch ? parseDateUtc(startMatch[1], fallbackYear, {near: publishedAt}) : null;
  let seasonEndMs = endMatch ? parseDateUtc(endMatch[1], seasonStartMs ? new Date(seasonStartMs).getUTCFullYear() : fallbackYear) : null;
  // A season over the new year (December → February) ends in the next year.
  if (
    Number.isFinite(seasonStartMs) &&
    Number.isFinite(seasonEndMs) &&
    seasonEndMs! < seasonStartMs! &&
    !/\b20\d{2}\b/.test(endMatch![1])
  ) {
    const end = new Date(seasonEndMs!);
    seasonEndMs = Date.UTC(end.getUTCFullYear() + 1, end.getUTCMonth(), end.getUTCDate());
  }
  if (seasonStartMs == null || !Number.isFinite(seasonStartMs)) return null;

  const blocks = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/^Car\s+Class\s*:/i.test(lines[i])) continue;
    // Walk backwards 1-3 lines to find the championship title.
    let title = '';
    for (let k = i - 1; k >= Math.max(0, i - 3); k--) {
      const cand = lines[k];
      if (!cand || /^(?:NB:|Like|Reactions|Status|RaceControl\s+Pro|FREE\s+Online|Online\s+Championships?\s+Season)/i.test(cand)) continue;
      if (cand.length > 90) continue;
      title = cand;
      break;
    }
    if (!title) continue;
    const blockLines = [lines[i]];
    let j = i + 1;
    while (j < lines.length) {
      if (/^Car\s+Class\s*:/i.test(lines[j])) {
        blockLines.pop();
        break;
      }
      if (/^(?:Like|Reactions:|Status\b|Online\s+Championships?\s+Season\s+\d+\s+starts)/i.test(lines[j])) break;
      blockLines.push(lines[j]);
      if (/^Week\s+1\s*:/i.test(lines[j])) {
        j++;
        break;
      }
      j++;
    }
    blocks.push({title, lines: blockLines});
  }
  if (!blocks.length) return null;

  const teamEvents = [];
  const teamChampionships = [];
  const soloChampionships = [];

  for (const block of blocks) {
    const isTeam = /^TEAM\s+CHAMPIONSHIP\s*:/i.test(block.title);
    const cleanTitle = block.title.replace(/^TEAM\s+CHAMPIONSHIP\s*:\s*/i, '').trim();
    const field = (prefix: RegExp) => {
      const found = block.lines.find(l => prefix.test(l));
      return found ? found.replace(prefix, '').trim() : '';
    };
    const categories = matchLmuCategories(field(/^Car\s+Class\s*:/i), cleanTitle);
    const setup = field(/^Setups?\s*:/i);
    const requirement = field(/^Entry\s+Requirement\s*:/i);
    const sessionLengths = field(/^Session\s+Lengths?\s*:/i);
    const splitSize = field(/^Split\s+Size\s*:/i);
    const tyresRaw = field(/^Tyres?\s+Available(?:\s*\([^)]*\))?\s*:/i);
    const tyresInfo = parseTyresByDuration(tyresRaw);
    const trackLimitsRaw = field(/^Track\s+Limits?\s*:/i);
    const trackLimits = /strict/i.test(trackLimitsRaw) ? 'strict' : /default|normal/i.test(trackLimitsRaw) ? 'normal' : '';
    const attempts = Number(field(/^Attempts?\s*:/i).match(/\d+/)?.[0]) || null;
    const dropMatch = field(/^Drop\s+Rounds?\s*:/i).match(/\d+/);
    const dropRounds = dropMatch ? Number(dropMatch[0]) : null;
    const fuel = field(/^Fuel\s+Use\s*&?\s*Tyre\s+Wear\s+Scalers?\s*:/i);
    const sessions = parseSeasonStartSessions(field(/^Sessions?\s+start(?:\s*\(UTC\))?\s*:/i));
    const weeksLine = block.lines.find(l => /^Week\s+1\s*:/i.test(l)) || '';
    const rounds = [],
      offWeeks = new Set<number>();
    for (const seg of weeksLine.split('|')) {
      const wm = seg.trim().match(/^Week\s+(\d+)\s*:\s*(.+)$/i);
      if (!wm) continue;
      const weekNumber = Number(wm[1]),
        label = wm[2].trim();
      if (/^off$/i.test(label)) {
        offWeeks.add(weekNumber);
        continue;
      }
      const weekStartMs = seasonStartMs + (weekNumber - 1) * 7 * DAY_MS;
      const circuit = matchLmuCircuit(label);
      const roundDuration = parseDurationMinutes(label) || parseDurationMinutes(sessionLengths.split(',').at(-1) || sessionLengths);
      rounds.push({weekNumber, weekStart: isoDateUtc(weekStartMs), weekStartMs, label, circuit, durationMinutes: roundDuration});
    }

    if (isTeam) {
      const seasonKey = seasonNum ? `s${seasonNum}` : isoDateUtc(seasonStartMs);
      const teamRounds = [];
      for (const round of rounds) {
        if (!round.circuit || !round.durationMinutes || !categories.length) continue;
        // Two attempts: the round runs again in the « off » week that follows it (seen on RaceControl for the seasons 13 and 14).
        // Nothing is guessed after the last week of the season.
        const weekStarts = [round.weekStartMs];
        if ((attempts || 0) > 1 && offWeeks.has(round.weekNumber + 1)) weekStarts.push(round.weekStartMs + 7 * DAY_MS);
        const uniqueStarts = weekStarts.flatMap(start => roundStartsFromRules(sessions.rules, start, opensMinutes));
        const tyres = tyresInfo.byMinutes[round.durationMinutes] || tyresInfo.defaultTyres || null;
        const gridNum = Number(String(splitSize || '').match(/\b(\d{1,3})\b/)?.[1]) || null;
        const details: Row = {
          fairShare: true,
          trackLimits: trackLimits === 'strict' || trackLimits === 'normal' ? trackLimits : 'normal'
        };
        if (tyres) details.tyres = tyres;
        if (gridNum && gridNum >= 1 && gridNum <= 120) details.grid = gridNum;
        const eventIdKey = `lmu:team-champ:${seasonKey}:w${round.weekNumber}:${slug(cleanTitle)}:${round.circuit}`;
        const hasTimes = uniqueStarts.length > 0 && uniqueStarts.length <= 30;
        const fallbackStart = resolveDayInWeek(round.weekStartMs, 6) + 12 * 3_600_000;
        teamRounds.push({
          externalId: eventIdKey,
          weekNumber: round.weekNumber,
          weekStart: round.weekStart,
          title: round.label,
          circuit: round.circuit,
          durationMinutes: Math.min(1440, Math.max(60, Math.round(round.durationMinutes / 5) * 5)),
          tyres,
          starts: uniqueStarts
        });
        teamEvents.push({
          externalId: eventIdKey,
          identity: eventIdKey,
          kind: 'team-championship',
          source: 'lemansultimate-season',
          weekStart: round.weekStart,
          input: {
            name: `${cleanTitle} — ${round.label}`.slice(0, 100),
            format: 'endurance',
            eventType: 'lmu',
            circuit: round.circuit,
            durationMinutes: Math.min(1440, Math.max(60, Math.round(round.durationMinutes / 5) * 5)),
            categories,
            driverChangeRequired: true,
            schedulePending: !hasTimes,
            details,
            departures: hasTimes ? uniqueStarts.map(t => parisDeparture(t)) : [parisDeparture(fallbackStart, true)]
          },
          metadata: {
            source: 'lemansultimate-season',
            url,
            season: seasonNum,
            weekNumber: round.weekNumber,
            championship: cleanTitle,
            hasExactTimes: hasTimes,
            startAuthority: hasTimes ? 3 : 1,
            requirement
          }
        });
      }
      if (teamRounds.length) {
        teamChampionships.push({
          name: cleanTitle,
          categories,
          setup,
          requirement,
          sessionLengths,
          splitSize,
          tyresRaw,
          trackLimitsRaw,
          trackLimits,
          attempts,
          dropRounds,
          fuelRaw: fuel,
          scheduleRaw: sessions.raw,
          scheduleRules: sessions.rules,
          opensMinutes,
          totalRounds: teamRounds.length,
          rounds: teamRounds
        });
      }
    } else {
      soloChampionships.push({
        name: cleanTitle,
        categories,
        setup,
        requirement,
        sessionLengths,
        splitSize,
        durationMinutes: parseDurationMinutes(sessionLengths.split(',').at(-1) || sessionLengths),
        tyres: tyresInfo.defaultTyres,
        tyresRaw,
        trackLimitsRaw,
        trackLimits,
        attempts,
        dropRounds,
        fuelRaw: fuel,
        fuelNote: /70%|ve\s*limit|fuel\s*tank/i.test(fuel) ? fuel : '',
        scheduleRaw: sessions.raw,
        scheduleRules: sessions.rules,
        opensMinutes,
        totalRounds: rounds.length,
        rounds: rounds.map(({weekNumber, weekStart, label, circuit, durationMinutes}) => ({
          weekNumber,
          weekStart,
          track: label,
          circuit,
          durationMinutes
        }))
      });
    }
  }

  return {
    kind: 'season-championships',
    season: seasonNum,
    startDate: isoDateUtc(seasonStartMs),
    endDate: Number.isFinite(seasonEndMs) ? isoDateUtc(seasonEndMs!) : null,
    url,
    teamEvents,
    teamChampionships,
    soloChampionships
  };
}

// Extracts official Special Events and Season Championship links from lemansultimate.com or community.lemansultimate.com HTML / WP JSON.
export function discoverOfficialLmuLinks(htmlOrPosts: any, baseUrl = 'https://lemansultimate.com/') {
  const links: Row = {specialCalendarUrl: '', seasonArticleUrl: '', forumSeasonUrl: '', forumCategoryUrl: ''};
  if (Array.isArray(htmlOrPosts)) {
    for (const post of htmlOrPosts) {
      const link = String(post?.link || '');
      const title = normalize(stripTags(post?.title?.rendered || ''));
      const content = String(post?.content?.rendered || '');
      if (!links.specialCalendarUrl && /special\s+events?\s+calendar/i.test(title) && link.startsWith('https://lemansultimate.com/')) {
        links.specialCalendarUrl = link;
        const postedAt = Date.parse(post?.date_gmt ? `${post.date_gmt}Z` : post?.date || '');
        if (Number.isFinite(postedAt)) links.specialCalendarPublishedAt = postedAt;
      }
      if (
        !links.seasonArticleUrl &&
        /season\s+\d+.*online\s+championships?|online\s+championships?.*season\s+\d+/i.test(title) &&
        link.startsWith('https://lemansultimate.com/')
      ) {
        links.seasonArticleUrl = link;
        const forum = content.match(/https:\/\/community\.lemansultimate\.com\/index\.php\?threads\/[^"'\s<]+/i)?.[0];
        if (forum) links.forumSeasonUrl = forum;
      }
    }
    return links;
  }
  const html = String(htmlOrPosts || '');
  const anchors = [...html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)];
  let bestSeasonNum = -1;
  let fallbackForumSeason = '';
  for (const [, rawHref, inner] of anchors) {
    if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('javascript:')) continue;
    let resolved;
    try {
      resolved = new URL(rawHref.replace(/&amp;/g, '&'), baseUrl);
    } catch {
      continue;
    }
    if (resolved.protocol !== 'https:' || !['lemansultimate.com', 'community.lemansultimate.com'].includes(resolved.hostname)) continue;
    const href = resolved.toString();
    const label = normalize(stripTags(inner));
    const urlNorm = href.toLowerCase();
    if (resolved.hostname === 'lemansultimate.com') {
      if (!links.specialCalendarUrl && (urlNorm.includes('special-events-calendar') || /special\s+events?\s+calendar/.test(label))) {
        links.specialCalendarUrl = href;
      }
      if (!links.seasonArticleUrl && (urlNorm.includes('online-championships') || /season\s+\d+\s+online\s+championships/.test(label))) {
        links.seasonArticleUrl = href;
      }
      continue;
    }
    // community.lemansultimate.com (XenForo forum root, category listing, or direct thread link)
    if (!links.forumCategoryUrl && /\/index\.php\?forums\/online-discussion\.\d+\/?$/i.test(resolved.pathname + resolved.search)) {
      links.forumCategoryUrl = href;
    }
    if (/\/index\.php\?threads\//i.test(resolved.pathname + resolved.search)) {
      const canonical = href.replace(/\/(?:latest|unread|post-\d+|page-\d+)\/?$/i, '/');
      const canonicalNorm = canonical.toLowerCase();
      const seasonFromUrl = canonicalNorm.match(/online-championships[^/]*season-(\d+)/i)?.[1];
      const seasonFromLabel = label.match(/(?:le\s+mans\s+ultimate\s+)?online\s+championships[^a-z0-9]*season\s+(\d+)/i)?.[1];
      const seasonNum = Number(seasonFromUrl || seasonFromLabel || 0);
      if (seasonNum > bestSeasonNum && (canonicalNorm.includes('online-championships') || /online\s+championships/.test(label))) {
        bestSeasonNum = seasonNum;
        links.forumSeasonUrl = canonical;
      } else if (!fallbackForumSeason && canonicalNorm.includes('le-mans-ultimate-online-championships')) {
        fallbackForumSeason = canonical;
      }
    }
  }
  if (!links.forumSeasonUrl && fallbackForumSeason) links.forumSeasonUrl = fallbackForumSeason;
  return links;
}

// Auto-detects manually pasted text (Discord weekly schedule, Championship season thread, or Special Events calendar).
export function parsePastedLmuText(rawText: string, {now = Date.now()} = {}) {
  const text = String(rawText || '').trim();
  if (!text)
    return {detected: 'empty', teamEvents: [], weeklySolo: null, soloChampionships: null, warnings: ['Colle un texte à analyser.']};
  const weekly = parseDiscordWeeklyMessage(text, {publishedAt: now, source: 'paste'});
  if (weekly) {
    return {
      detected: 'discord-weekly',
      weekStart: weekly.weekStart,
      teamEvents: weekly.teamEvents,
      weeklySolo: weekly.weeklySolo,
      soloChampionships: null,
      warnings: []
    };
  }
  const season = parseChampionshipSeason(text, {publishedAt: now, url: 'paste'});
  if (season && (season.teamEvents.length || season.soloChampionships.length)) {
    return {
      detected: 'season-championships',
      season: season.season,
      startDate: season.startDate,
      endDate: season.endDate,
      teamEvents: season.teamEvents,
      weeklySolo: null,
      soloChampionships: season,
      warnings: []
    };
  }
  const specials = parseSpecialEventsArticle(text, {publishedAt: now, url: 'paste'});
  if (specials.events.length) {
    return {
      detected: 'special-calendar',
      teamEvents: specials.events,
      weeklySolo: null,
      soloChampionships: null,
      warnings: specials.skipped.map(s => `Ignoré (${s.reason}) : ${s.line}`)
    };
  }
  return {
    detected: 'unknown',
    teamEvents: [],
    weeklySolo: null,
    soloChampionships: null,
    warnings: [
      'Format non reconnu. Colle un message du salon Discord LMU, le texte du fil Championnats (forum officiel) ou le calendrier Special Events de lemansultimate.com.'
    ]
  };
}
