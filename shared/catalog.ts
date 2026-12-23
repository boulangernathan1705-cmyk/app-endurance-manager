import type {Community, EventDetails, Sim} from './types.ts';
export const GAME_IDS: string[] = ['lmu', 'iracing'];

export interface EventTypeInfo {
  label: string;
  css: string;
}
export interface CategoryInfo {
  image: string;
  badgeImage?: string;
  css: string;
}
export interface Circuit {
  id: string;
  name: string;
  file: string;
  assetId?: string;
  random?: boolean;
}
export interface GameCatalog {
  id: Sim;
  name: string;
  shortName: string;
  eventTypes: Record<string, EventTypeInfo>;
  circuits: Circuit[];
  categories: Record<string, CategoryInfo>;
  cars: Record<string, string[]>;
}

const SHARED_EVENT_TYPES: Record<string, EventTypeInfo> = {
  special: {label: 'Événement spécial', css: 'special'},
  lmu: {label: 'Championnat LMU', css: 'lmu'},
  private: {label: 'Championnat privé', css: 'private'}
};

const LMU_CIRCUITS: Circuit[] = [
  {id: 'bahrain', name: 'Bahrain International Circuit (Grand Prix)', file: 'track-placeholder.svg'},
  {id: 'bahrain-endurance', name: 'Bahrain International Circuit (Endurance)', assetId: 'bahrain', file: 'track-placeholder.svg'},
  {id: 'bahrain-outer', name: 'Bahrain International Circuit (Outer)', assetId: 'bahrain', file: 'track-placeholder.svg'},
  {id: 'bahrain-paddock', name: 'Bahrain International Circuit (Paddock)', assetId: 'bahrain', file: 'track-placeholder.svg'},
  {id: 'barcelona', name: 'Circuit de Barcelona-Catalunya (ELMS)', file: 'track-placeholder.svg'},
  {id: 'cota', name: 'Circuit of the Americas (WEC)', file: 'track-placeholder.svg'},
  {id: 'cota-national', name: 'Circuit of the Americas (National)', assetId: 'cota', file: 'track-placeholder.svg'},
  {id: 'daytona', name: 'Daytona International Speedway (Road Course)', file: 'track-placeholder.svg'},
  {id: 'fuji', name: 'Fuji Speedway (Grand Prix)', file: 'track-placeholder.svg'},
  {id: 'fuji-classic', name: 'Fuji Speedway (Classic – sans chicane)', assetId: 'fuji', file: 'track-placeholder.svg'},
  {id: 'imola', name: 'Autodromo Enzo e Dino Ferrari (WEC)', file: 'track-placeholder.svg'},
  {id: 'imola-elms', name: 'Autodromo Enzo e Dino Ferrari (ELMS)', assetId: 'imola', file: 'track-placeholder.svg'},
  {id: 'indianapolis', name: 'Indianapolis Motor Speedway (Road Course)', file: 'track-placeholder.svg'},
  {id: 'interlagos', name: 'Interlagos (WEC)', file: 'track-placeholder.svg'},
  {id: 'laguna-seca', name: 'WeatherTech Raceway Laguna Seca (Road Course)', file: 'track-placeholder.svg'},
  {id: 'le-mans', name: 'Circuit de la Sarthe (24 Heures)', file: 'track-placeholder.svg'},
  {id: 'le-mans-mulsanne', name: 'Circuit de la Sarthe (Mulsanne – sans chicanes)', assetId: 'le-mans', file: 'track-placeholder.svg'},
  {id: 'long-beach', name: 'Long Beach Street Circuit', file: 'track-placeholder.svg'},
  {id: 'lusail', name: 'Lusail International Circuit (WEC)', file: 'track-placeholder.svg'},
  {id: 'monza', name: 'Autodromo Nazionale Monza (WEC)', file: 'track-placeholder.svg'},
  {id: 'monza-curva-grande', name: 'Autodromo Nazionale Monza (Curva Grande)', assetId: 'monza', file: 'track-placeholder.svg'},
  {id: 'paul-ricard', name: 'Circuit Paul Ricard (1A-V2)', file: 'track-placeholder.svg'},
  {id: 'paul-ricard-1a', name: 'Circuit Paul Ricard (1A)', assetId: 'paul-ricard', file: 'track-placeholder.svg'},
  {id: 'paul-ricard-1a-v2-short', name: 'Circuit Paul Ricard (1A-V2 Short)', assetId: 'paul-ricard', file: 'track-placeholder.svg'},
  {id: 'paul-ricard-3a', name: 'Circuit Paul Ricard (3A)', assetId: 'paul-ricard', file: 'track-placeholder.svg'},
  {id: 'portimao', name: 'Algarve International Circuit (WEC)', file: 'track-placeholder.svg'},
  {id: 'portimao-elms', name: 'Algarve International Circuit (ELMS)', assetId: 'portimao', file: 'track-placeholder.svg'},
  {id: 'road-atlanta', name: 'Michelin Raceway Road Atlanta', file: 'track-placeholder.svg'},
  {id: 'sebring', name: 'Sebring International Raceway (Full)', file: 'track-placeholder.svg'},
  {id: 'sebring-school', name: 'Sebring International Raceway (School)', assetId: 'sebring', file: 'track-placeholder.svg'},
  {id: 'silverstone', name: 'Silverstone Circuit (ELMS)', file: 'track-placeholder.svg'},
  {id: 'silverstone-wec', name: 'Silverstone Circuit (WEC)', assetId: 'silverstone', file: 'track-placeholder.svg'},
  {id: 'silverstone-national', name: 'Silverstone Circuit (National)', assetId: 'silverstone', file: 'track-placeholder.svg'},
  {id: 'silverstone-international', name: 'Silverstone Circuit (International)', assetId: 'silverstone', file: 'track-placeholder.svg'},
  {id: 'spa', name: 'Circuit de Spa-Francorchamps (WEC)', file: 'track-placeholder.svg'},
  {id: 'spa-endurance', name: 'Circuit de Spa-Francorchamps (Endurance)', assetId: 'spa', file: 'track-placeholder.svg'},
  {id: 'spa-elms', name: 'Circuit de Spa-Francorchamps (ELMS)', assetId: 'spa', file: 'track-placeholder.svg'},
  {id: 'watkins-glen', name: 'Watkins Glen International (Grand Prix)', file: 'track-placeholder.svg'},
  {id: 'watkins-glen-short', name: 'Watkins Glen International (Short)', file: 'track-placeholder.svg'},
  {id: 'random', name: 'Circuit aléatoire', file: 'track-placeholder.svg', random: true}
];

const IRACING_CIRCUITS: Circuit[] = [
  // Road and street circuits of iRacing, in alphabetical order (official schedules 2026 S4 and 2027 S1; no ovals,
  // dirt or rallycross: Bark River and Firebird stay out). A new one also needs its pattern in
  // server/iracing-import.ts, a free map if any and its photo (docs/IRACING_ARTWORK.md).
  {id: 'iracing-adelaide', name: 'Adelaide Street Circuit', file: 'track-placeholder.svg'},
  {id: 'iracing-portimao', name: 'Algarve International Circuit (Portimão)', file: 'track-placeholder.svg'},
  {id: 'iracing-mexico', name: 'Autódromo Hermanos Rodríguez', file: 'track-placeholder.svg'},
  {id: 'iracing-mugello', name: 'Autodromo Internazionale del Mugello', file: 'track-placeholder.svg'},
  {id: 'iracing-imola', name: 'Autodromo Internazionale Enzo e Dino Ferrari', file: 'track-placeholder.svg'},
  {id: 'iracing-interlagos', name: 'Autódromo José Carlos Pace (Interlagos)', file: 'track-placeholder.svg'},
  {id: 'iracing-monza', name: 'Autodromo Nazionale Monza', file: 'track-placeholder.svg'},
  {id: 'iracing-barber', name: 'Barber Motorsports Park', file: 'track-placeholder.svg'},
  {id: 'iracing-brands-hatch', name: 'Brands Hatch Circuit', file: 'track-placeholder.svg'},
  {id: 'iracing-cadwell', name: 'Cadwell Park Circuit', file: 'track-placeholder.svg'},
  {id: 'iracing-mosport', name: 'Canadian Tire Motorsport Park (Mosport)', file: 'track-placeholder.svg'},
  {id: 'iracing-charlotte', name: 'Charlotte Motor Speedway (Roval)', file: 'track-placeholder.svg'},
  {id: 'iracing-chicago', name: 'Chicago Street Course', file: 'track-placeholder.svg'},
  {id: 'iracing-barcelona', name: 'Circuit de Barcelona-Catalunya', file: 'track-placeholder.svg'},
  {id: 'iracing-ledenon', name: 'Circuit de Lédenon', file: 'track-placeholder.svg'},
  {id: 'iracing-magny-cours', name: 'Circuit de Nevers Magny-Cours', file: 'track-placeholder.svg'},
  {id: 'iracing-spa', name: 'Circuit de Spa-Francorchamps', file: 'track-placeholder.svg'},
  {id: 'iracing-le-mans', name: 'Circuit des 24 Heures du Mans', file: 'track-placeholder.svg'},
  {id: 'iracing-montreal', name: 'Circuit Gilles-Villeneuve', file: 'track-placeholder.svg'},
  {id: 'iracing-cota', name: 'Circuit of the Americas', file: 'track-placeholder.svg'},
  {id: 'iracing-paul-ricard', name: 'Circuit Paul Ricard', file: 'track-placeholder.svg'},
  {id: 'iracing-zandvoort', name: 'Circuit Zandvoort', file: 'track-placeholder.svg'},
  {id: 'iracing-zolder', name: 'Circuit Zolder', file: 'track-placeholder.svg'},
  {id: 'iracing-jerez', name: 'Circuito de Jerez – Ángel Nieto', file: 'track-placeholder.svg'},
  {id: 'iracing-navarra', name: 'Circuito de Navarra', file: 'track-placeholder.svg'},
  {id: 'iracing-daytona', name: 'Daytona International Speedway', file: 'track-placeholder.svg'},
  {id: 'iracing-detroit', name: 'Detroit Grand Prix at Belle Isle', file: 'track-placeholder.svg'},
  {id: 'iracing-donington', name: 'Donington Park Racing Circuit', file: 'track-placeholder.svg'},
  {id: 'iracing-fuji', name: 'Fuji International Speedway', file: 'track-placeholder.svg'},
  {id: 'iracing-hockenheim', name: 'HockenheimRing', file: 'track-placeholder.svg'},
  {id: 'iracing-hungaroring', name: 'Hungaroring', file: 'track-placeholder.svg'},
  {id: 'iracing-indianapolis', name: 'Indianapolis Motor Speedway', file: 'track-placeholder.svg'},
  {id: 'iracing-knockhill', name: 'Knockhill Racing Circuit', file: 'track-placeholder.svg'},
  {id: 'iracing-lime-rock', name: 'Lime Rock Park', file: 'track-placeholder.svg'},
  {id: 'iracing-long-beach', name: 'Long Beach Street Circuit', file: 'track-placeholder.svg'},
  {id: 'iracing-miami', name: 'Miami International Autodrome', file: 'track-placeholder.svg'},
  {id: 'iracing-road-atlanta', name: 'Michelin Raceway Road Atlanta', file: 'track-placeholder.svg'},
  {id: 'iracing-mid-ohio', name: 'Mid-Ohio Sports Car Course', file: 'track-placeholder.svg'},
  {id: 'iracing-misano', name: 'Misano World Circuit Marco Simoncelli', file: 'track-placeholder.svg'},
  {id: 'iracing-motegi', name: 'Mobility Resort Motegi', file: 'track-placeholder.svg'},
  {id: 'iracing-aragon', name: 'MotorLand Aragón', file: 'track-placeholder.svg'},
  {id: 'iracing-oschersleben', name: 'Motorsport Arena Oschersleben', file: 'track-placeholder.svg'},
  {id: 'iracing-bathurst', name: 'Mount Panorama Circuit', file: 'track-placeholder.svg'},
  {id: 'iracing-new-hampshire', name: 'New Hampshire Motor Speedway', file: 'track-placeholder.svg'},
  {id: 'iracing-nordschleife', name: 'Nürburgring Combined / Nordschleife', file: 'track-placeholder.svg'},
  {id: 'iracing-nurburgring-gp', name: 'Nürburgring Grand-Prix-Strecke', file: 'track-placeholder.svg'},
  {id: 'iracing-okayama', name: 'Okayama International Circuit', file: 'track-placeholder.svg'},
  {id: 'iracing-oran-park', name: 'Oran Park Raceway', file: 'track-placeholder.svg'},
  {id: 'iracing-oulton-park', name: 'Oulton Park Circuit', file: 'track-placeholder.svg'},
  {id: 'iracing-phillip-island', name: 'Phillip Island Circuit', file: 'track-placeholder.svg'},
  {id: 'iracing-phoenix', name: 'Phoenix Raceway', file: 'track-placeholder.svg'},
  {id: 'iracing-portland', name: 'Portland International Raceway', file: 'track-placeholder.svg'},
  {id: 'iracing-coronado', name: 'Qualcomm Circuit (Naval Base Coronado)', file: 'track-placeholder.svg'},
  {id: 'iracing-red-bull-ring', name: 'Red Bull Ring', file: 'track-placeholder.svg'},
  {id: 'iracing-road-america', name: 'Road America', file: 'track-placeholder.svg'},
  {id: 'iracing-rudskogen', name: 'Rudskogen Motorsenter', file: 'track-placeholder.svg'},
  {id: 'iracing-sachsenring', name: 'Sachsenring', file: 'track-placeholder.svg'},
  {id: 'iracing-sandown', name: 'Sandown International Motor Raceway', file: 'track-placeholder.svg'},
  {id: 'iracing-sebring', name: 'Sebring International Raceway', file: 'track-placeholder.svg'},
  {id: 'iracing-silverstone', name: 'Silverstone Circuit', file: 'track-placeholder.svg'},
  {id: 'iracing-snetterton', name: 'Snetterton Circuit', file: 'track-placeholder.svg'},
  {id: 'iracing-sonoma', name: 'Sonoma Raceway', file: 'track-placeholder.svg'},
  {id: 'iracing-st-petersburg', name: 'St. Petersburg Grand Prix', file: 'track-placeholder.svg'},
  {id: 'iracing-summit-point', name: 'Summit Point Raceway', file: 'track-placeholder.svg'},
  {id: 'iracing-suzuka', name: 'Suzuka International Racing Course', file: 'track-placeholder.svg'},
  {id: 'iracing-the-bend', name: 'The Bend Motorsport Park', file: 'track-placeholder.svg'},
  {id: 'iracing-thruxton', name: 'Thruxton Circuit', file: 'track-placeholder.svg'},
  {id: 'iracing-tsukuba', name: 'Tsukuba Circuit', file: 'track-placeholder.svg'},
  {id: 'iracing-vir', name: 'Virginia International Raceway', file: 'track-placeholder.svg'},
  {id: 'iracing-watkins-glen', name: 'Watkins Glen International', file: 'track-placeholder.svg'},
  {id: 'iracing-laguna-seca', name: 'WeatherTech Raceway Laguna Seca', file: 'track-placeholder.svg'},
  {id: 'iracing-willow-springs', name: 'Willow Springs International Raceway', file: 'track-placeholder.svg'},
  {id: 'iracing-winton', name: 'Winton Motor Raceway', file: 'track-placeholder.svg'},
  {id: 'iracing-tbd', name: 'Circuit à préciser', file: 'track-placeholder.svg'},
  {id: 'iracing-random', name: 'Circuit aléatoire', file: 'track-placeholder.svg', random: true}
];

const LMU_CATEGORIES: Record<string, CategoryInfo> = {
  Hypercar: {image: 'HC.png', css: 'hyper'},
  'LMP2 ELMS': {image: 'LMP2.png', css: 'lmp2'},
  'LMP2 WEC': {image: 'LMP2.png', css: 'lmp2'},
  LMP3: {image: 'P3.webp', badgeImage: 'category-small/P3.webp', css: 'lmp3'},
  GT3: {image: 'GT3.webp', badgeImage: 'category-small/GT3.webp', css: 'gt3'},
  GTE: {image: 'GTE.webp', badgeImage: 'category-small/GTE.webp', css: 'gte'},
  Innovative: {image: 'innovative.webp', badgeImage: 'category-small/innovative.webp', css: 'innovative'}
};

const IRACING_CATEGORIES: Record<string, CategoryInfo> = {
  GTP: {image: 'iracing-gtp.svg', css: 'hyper'},
  'LMP2 P217': {image: 'iracing-lmp2.svg', css: 'lmp2'},
  'LMP3 P320': {image: 'iracing-lmp3.svg', css: 'lmp3'},
  GT3: {image: 'iracing-gt3.svg', css: 'gt3'},
  'Porsche Cup': {image: 'iracing-cup.svg', css: 'gt3'},
  GT4: {image: 'iracing-gt4.svg', css: 'gt3'},
  TCR: {image: 'iracing-tcr.svg', css: 'gt3'},
  M2: {image: 'iracing-m2.svg', css: 'gt3'},
  'Historic LMP2': {image: 'iracing-historic-lmp2.svg', css: 'lmp2'},
  GT1: {image: 'iracing-gt1.svg', css: 'gt3'},
  GT2: {image: 'iracing-gt2.svg', css: 'gt3'},
  'GTP Classic': {image: 'iracing-gtp-classic.svg', css: 'hyper'},
  'GTO Classic': {image: 'iracing-gto-classic.svg', css: 'gt3'},
  Production: {image: 'iracing-production.svg', css: 'gt3'},
  Supercars: {image: 'iracing-supercars.svg', css: 'gt3'}
};

const LMU_CARS: Record<string, string[]> = {
  Hypercar: [
    'Alpine A424',
    'Aston Martin Valkyrie AMR LMH',
    'BMW M Hybrid V8',
    'Cadillac V-Series.R',
    'Ferrari 499P',
    'Genesis GMR-001 LMDh',
    'Glickenhaus SCG 007',
    'Isotta Fraschini Tipo 6-C',
    'Lamborghini SC63',
    'Peugeot 9X8',
    'Peugeot 9X8 Evo',
    'Porsche 963',
    'Toyota GR010 Hybrid',
    'Vanwall Vandervell 680'
  ],
  'LMP2 ELMS': ['Oreca 07 Gibson ELMS'],
  'LMP2 WEC': ['Oreca 07 Gibson'],
  LMP3: ['Ligier JS P325', 'Ginetta G61-LT-P3', 'Duqueine D09', 'Adess AD25'],
  GT3: [
    'Aston Martin Vantage AMR LMGT3',
    'BMW M4 LMGT3',
    'Chevrolet Corvette Z06 LMGT3.R',
    'Ferrari 296 LMGT3',
    'Ford Mustang LMGT3',
    'Lamborghini Huracán LMGT3',
    'Lexus RC F LMGT3',
    'Mercedes-AMG LMGT3',
    'McLaren 720S LMGT3',
    'Porsche 911 GT3 R LMGT3'
  ],
  GTE: ['Aston Martin Vantage GTE', 'Chevrolet Corvette C8.R', 'Ferrari 488 GTE', 'Porsche 911 RSR-19'],
  Innovative: ['Chevrolet Camaro ZL1']
};

const IRACING_CARS: Record<string, string[]> = {
  GTP: [
    'Acura ARX-06 GTP',
    'Aston Martin Valkyrie AMR-LMH',
    'BMW M Hybrid V8 (EVO)',
    'Cadillac V-Series.R GTP',
    'Ferrari 499P',
    'Porsche 963 GTP'
  ],
  'LMP2 P217': ['Dallara P217 LMP2'],
  'LMP3 P320': ['Ligier JS P320'],
  GT3: [
    'Acura NSX GT3 EVO 22',
    'Aston Martin Vantage GT3 EVO',
    'Audi R8 LMS EVO II GT3',
    'BMW M4 GT3 EVO',
    'Chevrolet Corvette Z06 GT3.R',
    'Ferrari 296 GT3',
    'Ford Mustang GT3',
    'Lamborghini Huracán GT3 EVO',
    'McLaren 720S GT3 EVO',
    'Mercedes-AMG GT3 2020',
    'Porsche 911 GT3 R (992)'
  ],
  'Porsche Cup': ['Porsche 911 Cup (992.2)'],
  GT4: [
    'Aston Martin Vantage GT4',
    'BMW M4 G82 GT4',
    'Ford Mustang GT4',
    'McLaren 570S GT4',
    'Mercedes-AMG GT4',
    'Porsche 718 Cayman GT4 Clubsport MR'
  ],
  TCR: ['Audi RS 3 LMS TCR', 'Audi RS3 LMS Gen2 TCR', 'Honda Civic Type R TCR', 'Hyundai Elantra N TCR', 'Hyundai Veloster N TCR'],
  M2: ['BMW M2 CS Racing', 'BMW M2 Racing (G87)'],
  'Historic LMP2': ['HPD ARX-01c'],
  GT1: ['Aston Martin DBR9 GT1', 'Chevrolet Corvette C6.R GT1'],
  GT2: ['Ford GT GT2'],
  'GTP Classic': ['Nissan GTP ZX-T'],
  'GTO Classic': ['Audi 90 GTO'],
  Production: ['BMW M2 CS Racing', 'Global Mazda MX-5 Cup', 'Renault Clio R.S. V', 'Toyota GR86'],
  Supercars: ['Supercars Chevrolet Camaro Gen 3', 'Supercars Ford Mustang Gen 3']
};

export const GAME_CATALOGS: Record<Sim, GameCatalog> = {
  lmu: {
    id: 'lmu',
    name: 'Le Mans Ultimate',
    shortName: 'LMU',
    eventTypes: SHARED_EVENT_TYPES,
    circuits: LMU_CIRCUITS,
    categories: LMU_CATEGORIES,
    cars: LMU_CARS
  },
  iracing: {
    id: 'iracing',
    name: 'iRacing',
    shortName: 'iRacing',
    eventTypes: {...SHARED_EVENT_TYPES, lmu: {label: 'Championnat iRacing', css: 'lmu'}},
    circuits: IRACING_CIRCUITS,
    categories: IRACING_CATEGORIES,
    cars: IRACING_CARS
  }
};

export function catalogForGame(game: string = 'lmu'): GameCatalog {
  return GAME_CATALOGS[(GAME_IDS.includes(game) ? game : 'lmu') as Sim];
}
// Circuit announced at the last minute (solo races).
// EVENT TDZ (Tondeuz): the event types, set here (their logos will come with them).
// Track limits of an endurance (race page icon).
export const TRACK_LIMITS: Record<string, string> = {strict: 'Strictes', normal: 'Normales'};
// Forecast sky of each of LMU's 5 weather slots (RaceControl's list); the old single forecast is still shown.
export const RACE_SKIES: Record<string, string> = {
  clear: 'Dégagé',
  lightClouds: 'Quelques nuages',
  partlyCloudy: 'Partiellement nuageux',
  mostlyCloudy: 'Très nuageux',
  overcast: 'Couvert',
  cloudyDrizzle: 'Nuageux, bruine',
  cloudyLightRain: 'Nuageux, pluie légère',
  overcastLightRain: 'Couvert, pluie légère',
  overcastRain: 'Couvert, pluie',
  overcastHeavyRain: 'Couvert, forte pluie',
  overcastStorm: 'Couvert, orage'
};
export const WEATHER_SLOTS = 5;
export const RACE_WEATHERS: Record<string, string> = {dry: 'Sec', mixed: 'Variable', rain: 'Pluie'};
// Keep older saved event types readable while presenting the current label.
export const normalizeTdzEventType = <Value>(value: Value): Value | 'BOULOULES' =>
  /^(?:bouboules?|bouloules?)$/i.test(String(value || '')) ? 'BOULOULES' : value;
export const normalizeTdzDetails = <Details extends EventDetails | null | undefined>(details: Details): Details =>
  details?.type ? {...details, type: normalizeTdzEventType(details.type)} : details;
export const TDZ_EVENT_TYPES = ['OPEN', 'SAFE', 'BOULOULES', 'TONDEUZ TRAINING'];
// A TONDEUZ TRAINING: a circuit, categories and a time window (« 20h–22h »), no rounds (Nathan 2026-11-02).
export const isTrainingType = (type?: string | null): boolean => normalizeTdzEventType(type) === 'TONDEUZ TRAINING';
export const isTraining = (event?: {sim?: string; details?: EventDetails | null} | null): boolean =>
  event?.sim !== 'stream' && isTrainingType(event?.details?.type);
// « 20h », « 20h30 », « 0h30 »: an hour of Paris.
export const parisHour = (at: number | Date): string =>
  new Intl.DateTimeFormat('fr-FR', {timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'})
    .format(at)
    .replace(':', 'h')
    .replace(/h00$/, 'h')
    .replace(/^0(?=\d)/, '');
// « 20h–22h »: the window of a training from its start and its length.
export const trainingSpan = (startsAt: number | string | null | undefined, minutes?: number | string | null): string =>
  Number.isFinite(Number(startsAt)) ? `${parisHour(Number(startsAt))}–${parisHour(Number(startsAt) + (Number(minutes) || 0) * 60000)}` : '';
export const TDZ_EVENTS_LABEL = 'EVENT TDZ';
// The artwork of a TDZ event (images/event-access/<name>.png): TONDEUZ TRAINING has its own on LMU and iRacing,
// otherwise OPEN or SAFE of its sim.
export const eventLogoName = ({sim, access, type}: {sim: string; access?: string | null; type?: string | null}): string =>
  normalizeTdzEventType(type) === 'TONDEUZ TRAINING' && ['lmu', 'iracing'].includes(sim)
    ? `training-${sim}`
    : `${access === 'safe' ? 'safe' : 'open'}-${sim}`;
// The events module (modules.soloRaces) is « EVENT TDZ » for the TDZ community (plus « test » on the dev site),
// with its types and OPEN / SAFE access; everywhere else it is « EVENT SOLO »: no type, open to the « Endurances » permission.
export const SOLO_EVENTS_LABEL = 'EVENT SOLO';
// EVENT TDZ and Gridfest: the community's `event_tdz` flag in the database (migration 0097). The TDZ slug still
// counts, for a community object built without the flag.
export const tdzOnly = (community?: Community | null, development = false): boolean =>
  community?.eventTdz === true || community?.slug === 'tdz' || (development && community?.slug === 'test');
export const eventsLabel = (community?: Community | null, development = false): string =>
  tdzOnly(community, development) ? TDZ_EVENTS_LABEL : SOLO_EVENTS_LABEL;
export function isRandomCircuit(id?: string | null): boolean {
  return id === 'random' || id === 'iracing-random';
}
export function gameForEvent(event?: {sim?: string | null; circuit?: string | null} | null): Sim {
  return String(event?.circuit || '').startsWith('iracing-') ? 'iracing' : 'lmu';
}
// Simulators of the events calendar (solo format).
// What a crew's card says once its manager has entered it in the game.
export const gameEnteredLabel = (sim: string) => `Inscrit dans ${sim === 'iracing' ? 'iRacing' : 'LMU'}`;
export const SIMS = [
  {id: 'lmu', name: 'Le Mans Ultimate', short: 'LMU'},
  {id: 'iracing', name: 'iRacing', short: 'iRacing'},
  {id: 'ams2', name: 'Automobilista 2', short: 'AMS2'},
  {id: 'ace', name: 'Assetto Corsa EVO', short: 'ACE'},
  {id: 'acrally', name: 'Assetto Corsa Rally', short: 'AC Rally'},
  // « Annoncer un stream » (shared/stream.ts): not a simulator, only a stream in the calendar.
  {id: 'stream', name: 'Stream', short: 'Stream'}
];
export const SIM_IDS = SIMS.map(sim => sim.id);
// The simulators offered in the event form and the filters (a stream has its own form).
export const EVENT_SIMS = SIMS.filter(sim => sim.id !== 'stream');
// Older events have no simulator saved: it follows their circuit.
export function simForEvent(event?: {sim?: string | null; circuit?: string | null} | null): string {
  return SIM_IDS.includes(event?.sim as string) ? (event!.sim as string) : gameForEvent(event);
}
export function simCatalog(sim?: string | null): GameCatalog | null {
  return GAME_IDS.includes(sim as string) ? GAME_CATALOGS[sim as Sim] : null;
}
// Events of the calendar: only LMU picks its circuits and categories from the site's lists; on the other
// simulators (AMS2, iRacing, ACE) the circuit, category and car are typed.
export function eventCatalog(sim?: string | null): GameCatalog | null {
  return sim === 'lmu' ? GAME_CATALOGS.lmu : null;
}
export const LEGACY_CIRCUIT_IDS = ['nurburgring'];
export const EVENT_TYPE_IDS = Object.keys(SHARED_EVENT_TYPES);
// Jeu choisi par la page (front/game-context.ts) ; vide côté serveur.
const page = globalThis as {__ENDURANCE_GAME__?: string};
const browserGame: string = GAME_IDS.includes(page?.__ENDURANCE_GAME__ as string) ? (page.__ENDURANCE_GAME__ as string) : 'lmu';
const browserCatalog = catalogForGame(browserGame);
const serverCatalog = typeof document === 'undefined';
const unique = (values: string[]): string[] => [...new Set(values)];
const mergeCars = () => {
  const output: Record<string, string[]> = {};
  for (const catalog of Object.values(GAME_CATALOGS))
    for (const [category, list] of Object.entries(catalog.cars)) output[category] = unique([...(output[category] || []), ...list]);
  return output;
};
export const EVENT_TYPES = browserCatalog.eventTypes;
export const CATEGORIES = serverCatalog
  ? unique(Object.values(GAME_CATALOGS).flatMap(catalog => Object.keys(catalog.categories)))
  : Object.keys(browserCatalog.categories);
export const CIRCUITS = serverCatalog ? Object.values(GAME_CATALOGS).flatMap(catalog => catalog.circuits) : browserCatalog.circuits;
export const CIRCUIT_IDS = unique([...CIRCUITS.map(circuit => circuit.id), ...LEGACY_CIRCUIT_IDS]);
export const categories: Record<string, CategoryInfo> = serverCatalog
  ? Object.assign({}, ...Object.values(GAME_CATALOGS).map(catalog => catalog.categories))
  : browserCatalog.categories;
export const CARS = serverCatalog ? mergeCars() : browserCatalog.cars;
// LMP2 only (Nathan 2026-12-22): a single car in the category, so entering it is enough: no car to choose, no
// « Peu importe ». Every other category keeps its choice, even with one car.
export function lmp2Car(category?: string | null): string {
  const cars = /LMP2/.test(category || '') ? CARS[category!] || [] : [];
  return cars.length === 1 ? cars[0] : '';
}
