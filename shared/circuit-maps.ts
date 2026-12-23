const COMMONS = 'https://commons.wikimedia.org/wiki/Special:Redirect/file/';

// Registre unique des cartes utilisées par Endurance Manager.
// Toute modification de source ou de cadrage se fait ici, circuit par circuit.
// Les valeurs mobile* permettent d'ajuster le rendu téléphone indépendamment du desktop.
interface MapFrame {
  scale: number;
  x: number;
  y: number;
  mobileScale: number;
  mobileX: number;
  mobileY: number;
}
const BASE: MapFrame = {scale: 0.9, x: 0, y: 0, mobileScale: 1.02, mobileX: 0, mobileY: 0};

export const CIRCUIT_MAPS: Readonly<Record<string, Partial<MapFrame> & {file: string}>> = Object.freeze({
  bahrain: {file: 'Circuit Bahrain.svg', mobileScale: 1.12},
  barcelona: {file: 'Circuit Catalunya.svg', mobileScale: 1.12},
  cota: {file: 'Austin Formula One circuit (2).svg', scale: 0.82, mobileScale: 1.08, mobileX: -2, mobileY: 0},
  daytona: {file: 'Daytona International Speedway - Road Course.svg', scale: 0.86, mobileScale: 1.08},
  fuji: {file: 'Circuit Fuji.svg', mobileScale: 1.08},
  imola: {file: 'Imola 2009.svg', scale: 0.86, mobileScale: 1.08},
  indianapolis: {file: 'Indianapolis Motor Speedway Road Course 2024.svg', scale: 0.84, mobileScale: 1.08},
  'watkins-glen': {file: 'Watkins Glen International Long Circuit 2024.svg', scale: 0.82, mobileScale: 1.1},
  'watkins-glen-short': {file: 'Watkins Glen International Short Circuit 2024.svg', scale: 0.82, mobileScale: 1.1},
  interlagos: {file: 'Circuit Interlagos.svg', mobileScale: 1.08},
  'laguna-seca': {file: 'Laguna seca layout.svg', scale: 0.88, mobileScale: 1.08},
  'le-mans': {file: 'Circuit de la Sarthe.svg', scale: 0.74, mobileScale: 1.08, mobileX: 0, mobileY: 1},
  'long-beach': {file: 'Long Beach Street Circuit IndyCar.svg', scale: 0.84, mobileScale: 1.1},
  lusail: {file: 'Lusail International Circuit 2023.svg', scale: 0.86, mobileScale: 1.08},
  monza: {file: 'Circuit Monza.svg', scale: 0.82, mobileScale: 1.1, mobileX: -1, mobileY: 1},
  'paul-ricard': {file: 'Paul Ricard.svg', scale: 0.88, mobileScale: 1.08},
  portimao: {file: 'Autódromo de Algarve.svg', scale: 0.86, mobileScale: 1.08},
  'road-atlanta': {file: 'Road Atlanta track map.svg', scale: 0.76, mobileScale: 1.12, mobileX: 0, mobileY: 0},
  sebring: {file: 'Sebring International Raceway.svg', scale: 0.84, mobileScale: 1.1},
  silverstone: {file: 'Circuit Silverstone.svg', scale: 0.88, mobileScale: 1.08},
  spa: {file: 'Spa-Francorchamps of Belgium.svg', scale: 0.88, mobileScale: 1.08},
  'iracing-montreal': {file: 'F1 circuits 2014-2018 - Circuit Gilles Villeneuve (version 2).svg', scale: 0.84, mobileScale: 1.08},
  'iracing-brands-hatch': {file: 'Brands Hatch.svg', scale: 0.84, mobileScale: 1.08},
  'iracing-charlotte': {file: 'Charlotte Motor Speedway Roval 2024.svg', scale: 0.84, mobileScale: 1.08},
  'iracing-navarra': {file: 'Circuito de Navarra.svg', scale: 0.84, mobileScale: 1.08},
  'iracing-zolder': {file: 'Zolder.svg', scale: 0.84, mobileScale: 1.08},
  'iracing-motegi': {file: 'Twin Ring Motegi road course map.svg', scale: 0.84, mobileScale: 1.08},
  'iracing-oschersleben': {file: 'Motorsport Arena Oschersleben.svg', scale: 0.84, mobileScale: 1.08},
  'iracing-oulton-park': {file: 'Oulton Park Circuit Map 2013.svg', scale: 0.84, mobileScale: 1.08},
  'iracing-snetterton': {file: 'Snetterton 300 Layout.svg', scale: 0.84, mobileScale: 1.08},
  'iracing-summit-point': {file: 'Summit Point - Original Track.svg', scale: 0.84, mobileScale: 1.08},
  'iracing-the-bend': {file: 'The Bend Motorsport Park layout (International).svg', scale: 0.84, mobileScale: 1.08},
  'iracing-adelaide': {file: 'Adelaide Street Circuit - short.svg', scale: 0.86, mobileScale: 1.08},
  'iracing-mexico': {file: 'Autódromo Hermanos Rodríguez 2015.svg', scale: 0.84, mobileScale: 1.08},
  'iracing-mugello': {file: 'Mugello Racing Circuit track map.svg', scale: 0.82, mobileScale: 1.1},
  'iracing-magny-cours': {file: 'Circuit de Nevers Magny-Cours.svg', scale: 0.86, mobileScale: 1.08},
  'iracing-misano': {file: 'Misano World Circuit.svg', scale: 0.84, mobileScale: 1.1},
  'iracing-hockenheim': {file: 'Circuit Hockenheimring.svg', scale: 0.86, mobileScale: 1.08},
  'iracing-indianapolis': {file: 'Indianapolis Motor Speedway - road course.svg', scale: 0.84, mobileScale: 1.08},
  'iracing-bathurst': {file: 'Mount Panorama street racing circuit in Australia.svg', scale: 0.8, mobileScale: 1.1},
  'iracing-nurburgring-gp': {file: 'Nürburgring - Grand-Prix-Strecke.svg', scale: 0.86, mobileScale: 1.08},
  'iracing-nordschleife': {file: 'Circuit Nürburgring-2002-24h.svg', scale: 0.8, mobileScale: 1.1},
  'iracing-red-bull-ring': {file: 'Circuit Red Bull Ring.svg', scale: 0.86, mobileScale: 1.08},
  'iracing-road-america': {file: 'Road America.svg', scale: 0.82, mobileScale: 1.1},
  'iracing-sonoma': {file: 'Sonoma Raceway 2024.svg', scale: 0.82, mobileScale: 1.1},
  'iracing-suzuka': {file: 'F1 circuits 2014-2018 - Suzuka Circuit (version 2).svg', scale: 0.84, mobileScale: 1.1},
  'iracing-thruxton': {file: 'Thuxton Motor Racing Circuit map.svg', scale: 0.82, mobileScale: 1.1},
  'iracing-vir': {file: 'Virginia International Raceway - Full Course.svg', scale: 0.8, mobileScale: 1.12},
  'iracing-watkins-glen': {file: 'Watkins Glen International Track Map.svg', scale: 0.82, mobileScale: 1.1},
  'iracing-zandvoort': {file: 'Zandvoort.svg', scale: 0.86, mobileScale: 1.08},
  'iracing-barber': {file: 'Barber Motorsports Park.svg', scale: 0.84, mobileScale: 1.08},
  'iracing-cadwell': {file: 'Cadwell Park track map.svg', scale: 0.84, mobileScale: 1.08},
  'iracing-mosport': {file: 'Mosport-CTMP.svg', scale: 0.84, mobileScale: 1.08},
  'iracing-chicago': {file: 'Chicago Street Course.svg', scale: 0.84, mobileScale: 1.08},
  'iracing-ledenon': {file: 'Circuit Ledenon.svg', scale: 0.84, mobileScale: 1.08},
  'iracing-jerez': {file: 'Jerez.svg', scale: 0.84, mobileScale: 1.08},
  'iracing-detroit': {file: 'Detroit Grand Prix on Belle Isle route.svg', scale: 0.84, mobileScale: 1.08},
  'iracing-donington': {file: 'Donington as of 2010.svg', scale: 0.84, mobileScale: 1.08},
  'iracing-hungaroring': {file: 'Hungaroring.svg', scale: 0.84, mobileScale: 1.08},
  'iracing-knockhill': {file: 'Knockhill track map.svg', scale: 0.84, mobileScale: 1.08},
  'iracing-lime-rock': {file: 'Lime Rock Park.svg', scale: 0.84, mobileScale: 1.08},
  'iracing-miami': {file: 'Hard Rock Stadium Circuit 2022.svg', scale: 0.84, mobileScale: 1.08},
  'iracing-mid-ohio': {file: 'Mid-Ohio.svg', scale: 0.84, mobileScale: 1.08},
  'iracing-aragon': {file: 'Motorland Aragón FIA.svg', scale: 0.84, mobileScale: 1.08},
  'iracing-oran-park': {file: 'Track map for Oran Park--Grand Prix circuit.svg', scale: 0.84, mobileScale: 1.08},
  'iracing-phillip-island': {file: 'Phillip Island Grand Prix Circuit.svg', scale: 0.84, mobileScale: 1.08},
  'iracing-phoenix': {file: 'Phoenix International Raceway road course.svg', scale: 0.84, mobileScale: 1.08},
  'iracing-portland': {file: 'Portland international raceway.svg', scale: 0.84, mobileScale: 1.08},
  'iracing-sachsenring': {file: 'Sachsenring.svg', scale: 0.84, mobileScale: 1.08},
  'iracing-sandown': {file: 'Sandown (Australia) track map.svg', scale: 0.84, mobileScale: 1.08},
  'iracing-st-petersburg': {file: 'St. Petersburg street & airport racing circuit.svg', scale: 0.84, mobileScale: 1.08},
  'iracing-tsukuba': {file: 'Tsukuba-circuit.svg', scale: 0.84, mobileScale: 1.08},
  'iracing-okayama': {file: 'Circuit TI (Aida).png', scale: 0.84, mobileScale: 1.08},
  'iracing-rudskogen': {file: 'Banetegning-rudskogen.jpg', scale: 0.84, mobileScale: 1.08},
  'iracing-winton': {file: 'Winton Motor Raceway (Australia) track map -- with extension.svg', scale: 0.84, mobileScale: 1.08}
});

export const CIRCUIT_MAP_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  // Share a map only for configurations that keep the same racing route.
  'imola-elms': 'imola',
  'portimao-elms': 'portimao',
  'spa-endurance': 'spa',
  'spa-elms': 'spa',
  'silverstone-wec': 'silverstone',
  'iracing-barcelona': 'barcelona',
  'iracing-long-beach': 'long-beach',
  'iracing-cota': 'cota',
  'iracing-daytona': 'daytona',
  'iracing-fuji': 'fuji',
  'iracing-imola': 'imola',
  'iracing-interlagos': 'interlagos',
  'iracing-laguna-seca': 'laguna-seca',
  'iracing-le-mans': 'le-mans',
  'iracing-monza': 'monza',
  'iracing-portimao': 'portimao',
  'iracing-road-atlanta': 'road-atlanta',
  'iracing-sebring': 'sebring',
  'iracing-silverstone': 'silverstone',
  'iracing-spa': 'spa',
  'iracing-paul-ricard': 'paul-ricard'
});

export function circuitMapConfig(id: string) {
  const key = CIRCUIT_MAP_ALIASES[id] || id;
  const config = CIRCUIT_MAPS[key];
  if (!config) return null;
  return {...BASE, ...config, key};
}

export function circuitMapSource(file?: string | null): string {
  return file ? COMMONS + encodeURIComponent(file).replace(/%2F/g, '/') : '';
}
