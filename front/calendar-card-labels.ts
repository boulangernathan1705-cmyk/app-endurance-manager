import type {Crew, EventDetails, EventStart, Registration, Row} from './types.ts';
import {GAME_CATALOGS, RACE_SKIES, RACE_WEATHERS} from '../shared/catalog.ts';

// Familiar names rather than sponsors / administrative names; keep explicit layouts.
const SHORT_NAMES: Readonly<Record<string, string>> = Object.freeze({
  adelaide: 'Adelaide Street Circuit',
  aragon: 'MotorLand Aragón',
  bahrain: 'Circuit de Bahreïn',
  barber: 'Barber Motorsports Park',
  barcelona: 'Circuit de Barcelona',
  bathurst: 'Mount Panorama Bathurst',
  'brands-hatch': 'Brands Hatch',
  cadwell: 'Cadwell Park',
  charlotte: 'Charlotte Roval',
  chicago: 'Chicago Street Course',
  coronado: 'Coronado Naval Base',
  cota: 'COTA',
  daytona: 'Daytona International',
  detroit: 'Detroit Belle Isle',
  donington: 'Donington Park',
  fuji: 'Fuji Speedway',
  hockenheim: 'Hockenheimring',
  hungaroring: 'Hungaroring',
  imola: 'Imola',
  indianapolis: 'Indianapolis Speedway',
  interlagos: 'Interlagos',
  jerez: 'Jerez Ángel Nieto',
  knockhill: 'Knockhill Racing Circuit',
  'laguna-seca': 'Laguna Seca',
  ledenon: 'Circuit de Lédenon',
  'le-mans': 'Le Mans – Sarthe',
  'lime-rock': 'Lime Rock Park',
  'long-beach': 'Long Beach Street Circuit',
  lusail: 'Lusail International',
  'magny-cours': 'Magny-Cours',
  mexico: 'Hermanos Rodríguez',
  miami: 'Miami International',
  'mid-ohio': 'Mid-Ohio Sports Car',
  misano: 'Misano World Circuit',
  montreal: 'Circuit Gilles-Villeneuve',
  monza: 'Autodromo Monza',
  mosport: 'Canadian Tire Mosport',
  motegi: 'Mobility Resort Motegi',
  mugello: 'Circuit du Mugello',
  navarra: 'Circuit de Navarra',
  'new-hampshire': 'New Hampshire Speedway',
  nordschleife: 'Nürburgring Combined / Nordschleife',
  'nurburgring-gp': 'Nürburgring GP',
  okayama: 'Okayama International',
  'oran-park': 'Oran Park Raceway',
  oschersleben: 'Motorsport Arena Oschersleben',
  'oulton-park': 'Oulton Park',
  'paul-ricard': 'Circuit Paul Ricard',
  'phillip-island': 'Phillip Island Circuit',
  phoenix: 'Phoenix Raceway',
  portimao: 'Algarve – Portimão',
  portland: 'Portland International',
  'red-bull-ring': 'Red Bull Ring',
  'road-america': 'Road America',
  'road-atlanta': 'Road Atlanta',
  rudskogen: 'Rudskogen Motorsenter',
  sachsenring: 'Sachsenring',
  sandown: 'Sandown Raceway',
  sebring: 'Sebring International',
  silverstone: 'Silverstone Circuit',
  snetterton: 'Snetterton Circuit',
  sonoma: 'Sonoma Raceway',
  spa: 'Spa-Francorchamps',
  'st-petersburg': 'St. Petersburg GP',
  'summit-point': 'Summit Point Raceway',
  suzuka: 'Suzuka Circuit',
  'the-bend': 'The Bend Motorsport Park',
  thruxton: 'Thruxton Circuit',
  tsukuba: 'Tsukuba Circuit',
  vir: 'Virginia International',
  'watkins-glen': 'Watkins Glen',
  'watkins-glen-short': 'Watkins Glen Short',
  'willow-springs': 'Willow Springs International',
  winton: 'Winton Motor Raceway',
  zandvoort: 'Circuit Zandvoort',
  zolder: 'Circuit Zolder'
});
const VARIANTS: Readonly<Record<string, string>> = Object.freeze({
  bahrain: 'Bahreïn GP',
  'bahrain-endurance': 'Bahreïn Endurance',
  'bahrain-outer': 'Bahreïn Outer',
  'bahrain-paddock': 'Bahreïn Paddock',
  barcelona: 'Barcelona ELMS',
  cota: 'COTA WEC',
  'cota-national': 'COTA National',
  daytona: 'Daytona Road Course',
  fuji: 'Fuji GP',
  'fuji-classic': 'Fuji Classic – sans chicane',
  imola: 'Imola WEC',
  'imola-elms': 'Imola ELMS',
  indianapolis: 'Indianapolis Road',
  interlagos: 'Interlagos WEC',
  'laguna-seca': 'Laguna Seca Road Course',
  'le-mans': 'Le Mans 24 Heures',
  'le-mans-mulsanne': 'Le Mans Mulsanne – sans chicanes',
  lusail: 'Lusail WEC',
  monza: 'Monza WEC',
  'monza-curva-grande': 'Monza Curva Grande',
  'paul-ricard': 'Paul Ricard 1A-V2',
  'paul-ricard-1a': 'Paul Ricard 1A',
  'paul-ricard-1a-v2-short': 'Paul Ricard 1A-V2 Short',
  'paul-ricard-3a': 'Paul Ricard 3A',
  portimao: 'Portimão WEC',
  'portimao-elms': 'Portimão ELMS',
  sebring: 'Sebring Full',
  'sebring-school': 'Sebring School',
  silverstone: 'Silverstone ELMS',
  'silverstone-wec': 'Silverstone WEC',
  'silverstone-national': 'Silverstone National',
  'silverstone-international': 'Silverstone International',
  spa: 'Spa-Francorchamps WEC',
  'spa-endurance': 'Spa-Francorchamps Endurance',
  'spa-elms': 'Spa-Francorchamps ELMS',
  'watkins-glen': 'Watkins Glen GP'
});
const normalize = (value: unknown) =>
  String(value || '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim()
    .toLowerCase();
const catalog = Object.values(GAME_CATALOGS).flatMap(game => game.circuits);
const byId = new Map(catalog.map(track => [track.id, track]));
const byName = new Map(catalog.map(track => [normalize(track.name), track]));

export function shortCircuitName(id: string, fullName: string | undefined) {
  // Free-text tracks on other simulators can use a known exact catalogue name.
  // Never guess or discard a custom layout, rally stage, or unknown circuit.
  const track = byId.get(id) || byName.get(normalize(fullName));
  if (!track) return fullName;
  return VARIANTS[track.id] || SHORT_NAMES[track.id.replace(/^iracing-/, '')] || fullName;
}

// Dry conditions do not establish that the sky is sunny.
const skyKind = (sky: string) =>
  /Storm/.test(sky)
    ? 'storm'
    : /Rain|Drizzle/.test(sky)
      ? 'rain'
      : sky === 'clear'
        ? 'sun'
        : sky === 'lightClouds' || sky === 'partlyCloudy'
          ? 'partly'
          : 'cloud';
export function calendarWeather(details: EventDetails | null = {}) {
  const slots = (Array.isArray(details?.weatherSlots) ? details.weatherSlots : []).filter((sky: string) => Object.hasOwn(RACE_SKIES, sky));
  if (slots.length) {
    const kinds = slots.map(skyKind),
      distinct = new Set(kinds);
    return {
      kind: distinct.has('storm') ? 'storm' : distinct.size > 1 ? (distinct.has('rain') ? 'mixed' : 'partly') : kinds[0],
      label: slots
        .map((sky: string) => RACE_SKIES[sky])
        .filter((label, index, all) => index === 0 || label !== all[index - 1])
        .join(' → ')
    };
  }
  const label = details?.weather && Object.hasOwn(RACE_WEATHERS, details.weather) ? RACE_WEATHERS[details.weather] : '';
  return label ? {kind: details!.weather!, label} : null;
}

/** A personal status is never the global crew count. Prefer a real assignment
 * on any of the selected day's starts, not just the first own registration. */
export function calendarOwnEntry(starts: EventStart[], solo = false) {
  const entries = (starts || []).flatMap(({departure}) =>
    (departure.availability || [])
      .filter((reg: Registration) => reg.mine && reg.status !== 'unavailable')
      .map((reg: Registration) => ({
        reg,
        departure,
        crew: solo
          ? null
          : (departure.crews || []).find((crew: Crew) =>
              (crew.registrationIds || []).some((id: string) => String(id) === String(reg.id))
            ) || null
      }))
  );
  return entries.find((entry: Row) => entry.crew) || entries.find((entry: Row) => !entry.reg.waitlistPosition) || entries[0] || null;
}

/** The starts still to come where the pilot is entered without being in any crew. */
export const startsWithoutCrew = (starts: EventStart[], now: number) =>
  (starts || []).filter(({departure}) => {
    const mine = (departure.availability || []).filter(reg => reg.mine && reg.status !== 'unavailable').map(reg => String(reg.id));
    return (
      Number(departure.startsAt) > now &&
      mine.length > 0 &&
      !(departure.crews || []).some(crew => (crew.registrationIds || []).some(id => mine.includes(String(id))))
    );
  });
