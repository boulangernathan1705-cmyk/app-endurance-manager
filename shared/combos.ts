// Fiches combo (module "combos"): what the SimHub plugin sends for one session, checked before it is kept, and
// how a lap is sorted into a track condition. Shared by the server (server/combos.ts) and the pages.

// Track condition of a lap, from the game's rain (0 to 1) and how wet the racing line is (0 to 1): the higher of
// the two. To be adjusted once the team has compared with what it saw on track.
export const CONDITIONS: readonly string[] = Object.freeze(['dry', 'damp', 'rain']);
export const DAMP_FROM = 0.1;
export const RAIN_FROM = 0.5;
export const conditionOf = (rain: unknown, wet: unknown): 'dry' | 'damp' | 'rain' => {
  const level = Math.max(Number(rain) || 0, Number(wet) || 0);
  return level >= RAIN_FROM ? 'rain' : level >= DAMP_FROM ? 'damp' : 'dry';
};
export const CONDITION_SQL = `CASE WHEN MAX(COALESCE(rain,0),COALESCE(wet,0))>=${RAIN_FROM} THEN 'rain' WHEN MAX(COALESCE(rain,0),COALESCE(wet,0))>=${DAMP_FROM} THEN 'damp' ELSE 'dry' END`;

// Day or night, from the game's daylight when the lap ended (0 night, 1 full day). To be adjusted like the conditions.
export const MOMENTS = Object.freeze(['day', 'night']);
export const NIGHT_BELOW = 0.5;
export const momentOf = (light: unknown): 'day' | 'night' | null =>
  light === null || light === undefined || light === '' || !Number.isFinite(Number(light))
    ? null
    : Number(light) < NIGHT_BELOW
      ? 'night'
      : 'day';

// A lap counts on the sheet when it is timed, valid, away from the pits and within this ratio of the pilot's best
// in the same condition (no lap behind a slower car, no spin).
export const CLEAN_RATIO = 1.07;
// A stint (laps between two stops) counts from this many timed laps: a lap or two out of the garage to try something
// does not. Its lap stays when it is the pilot's best in that condition.
export const STINT_MIN = 3;

export const WHEELS = Object.freeze(['fl', 'fr', 'rl', 'rr']);
export const MAX_LAPS = 600;
export const MAX_STOPS = 60;
export const SETUP_MAX = 80;

type Raw = Record<string, unknown>;
type Range = [min: number, max: number];
type Four = (number | null)[];
const finite = (value: unknown, min: number, max: number): number | null => {
  const parsed = Number(value);
  return value !== null && value !== '' && Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : null;
};
const four = (value: unknown, min: number, max: number): Four =>
  Array.isArray(value) && value.length === 4 ? value.map(item => finite(item, min, max)) : [null, null, null, null];
const label = (value: unknown, size: number): string =>
  String(value ?? '')
    .replace(/[\u0000-\u001f]/g, '')
    .trim()
    .slice(0, size);
const optional = <Result>(value: unknown, check: (input: Raw) => Result): Result | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? check(value as Raw) : null;

// The game's service times for the car (seconds, litres and percent of energy per second). The "…Along" ones are 1 when
// the job runs during the refuelling, 0 when it comes after; the "…Random" ones the game's random extra seconds.
export const SERVICE_KEYS = Object.freeze([
  'fuelRate',
  'energyRate',
  'connect',
  'tyres4',
  'tyres2',
  'wing',
  'brakes',
  'driver',
  'wingNew',
  'frontWing',
  'frontWingNew',
  'repair',
  'aeroRepair',
  'pressure',
  'radiator',
  'tyresAlong',
  'brakesAlong',
  'driverAlong',
  'repairAlong',
  'fuelRandom',
  'tyresRandom',
  'driverRandom',
  'repairRandom'
]);
export function cleanService(input: Raw): Record<string, number> | null {
  const out: Record<string, number> = {};
  for (const key of SERVICE_KEYS) {
    const value = finite(input[key], 0, 600);
    if (value !== null) out[key] = value;
  }
  return Object.keys(out).length ? out : null;
}
// The game's forecast for one lap (litres, percent of energy) and the compound's ideal temperature (°C).
export function cleanGame(input: Raw) {
  const out = {fuel: finite(input.fuel, 0, 200), ve: finite(input.ve, 0, 100), ideal: finite(input.ideal, -50, 250)};
  return Object.values(out).some(value => value !== null) ? out : null;
}

// The session wheel by wheel (FL, FR, RL, RR) as the plugin measures it on track: °C, kPa, mm, percent.
const EXPERT_WHEELS: Record<string, Range> = {
  tyreTemp: [-50, 250],
  tyreTempMax: [-50, 250],
  kpa: [0, 1000],
  kpaMax: [0, 1000],
  spread: [-100, 100],
  spreadMin: [-100, 100],
  brake: [-50, 1500],
  brakeMax: [-50, 1500],
  ride: [-200, 500],
  rideMin: [-200, 500],
  tyreLeft: [0, 100]
};
export function cleanExpert(input: Raw) {
  const out: {samples: number; [measure: string]: number | null | Four} = {samples: finite(input.samples, 0, 10_000_000) ?? 0};
  for (const [key, [min, max]] of Object.entries(EXPERT_WHEELS)) out[key] = four(input[key], min, max);
  for (const key of ['oil', 'oilMax', 'water', 'waterMax']) out[key] = finite(input[key], -50, 250);
  return out.samples ? out : null;
}

// The best clean lap point by point: one list per measure, all as long as the clock. Seconds, metres (dist: from the line),
// km/h, 0 to 1, °C, mm.
export const TRACE_MAX = 12_000;
const TRACE_SERIES: Record<string, Range> = {
  time: [0, 3600],
  dist: [0, 1e5],
  x: [-1e5, 1e5],
  z: [-1e5, 1e5],
  speed: [0, 500],
  throttle: [0, 1],
  brake: [0, 1],
  steer: [-1, 1],
  gear: [-1, 12],
  rideF: [-200, 500],
  rideR: [-200, 500]
};
export interface Trace {
  n: number;
  t: number;
  time: number[];
  dist: number[];
  [series: string]: unknown;
}
export function cleanTrace(input: Raw): Trace | null {
  const n = finite(input.n, 1, 10000),
    t = finite(input.t, 1, 3600);
  const length = Array.isArray(input.time) ? input.time.length : 0;
  if (!n || !t || length < 50 || length > TRACE_MAX) return null;
  const series = (list: unknown, [min, max]: Range): number[] | null =>
    Array.isArray(list) && list.length === length ? list.map(value => finite(value, min, max) ?? 0) : null;
  const out = {n, t} as Trace;
  for (const [key, range] of Object.entries(TRACE_SERIES)) {
    out[key] = series(input[key], range);
    if (!out[key]) return null;
  }
  if (
    out.time[0] > Math.max(3, t * 0.05) ||
    out.time.at(-1)! < t * 0.9 ||
    out.time.at(-1)! > t * 1.1 ||
    out.time.some((value, index) => index > 0 && value < out.time[index - 1]) ||
    Math.max(...out.dist) < 100
  )
    return null;
  for (const key of ['temp', 'slip']) {
    const range: Range = key === 'temp' ? [-50, 250] : [-1, 1];
    const wheels = input[key];
    const lists = Array.isArray(wheels) && wheels.length === 4 ? wheels.map(list => series(list, range)) : null;
    if (!lists || lists.some(list => !list)) return null;
    out[key] = lists;
  }
  return out;
}

// LMU names a setup with its track folder (« Lemans\HYMO 1.4.1 9X8EVO LM ER »): the sheet is already per track.
const setupName = (value: unknown): string =>
  label(
    String(value ?? '')
      .split(/[\\/]/)
      .pop(),
    SETUP_MAX
  );

// The three sectors of a lap (seconds), all or none.
function sectors(lap: Raw | null) {
  const values = [lap?.s1, lap?.s2, lap?.s3].map(value => finite(value, 0.5, 1800));
  const [s1, s2, s3] = values.every(value => value !== null) ? values : [null, null, null];
  return {s1, s2, s3};
}

// One session as the plugin sends it (Live.cs of the plugin, repo endurance-manager-plugin): bounded numbers, short texts, nothing else.
export function cleanSession(received: unknown) {
  const input = received as Raw | null;
  if (!input || typeof input !== 'object' || !Array.isArray(input.laps) || !Array.isArray(input.stops)) throw Error('Séance illisible.');
  const at = finite(input.at, 1_500_000_000_000, 4_000_000_000_000);
  const track = label(input.track, 120),
    car = label(input.car, 120);
  if (!at || !track || !car) throw Error('Séance incomplète : date, circuit ou voiture manquant.');
  const seen = new Set<number>();
  const laps = input.laps
    .slice(0, MAX_LAPS)
    .map((lap: Raw | null) => ({
      n: finite(lap?.n, 0, 10000),
      t: finite(lap?.t, 1, 3600),
      ...sectors(lap),
      top: finite(lap?.top, 0, 500),
      fuel: finite(lap?.fuel, 0, 200),
      ve: finite(lap?.ve, 0, 100),
      wear: four(lap?.wear, 0, 100),
      temp: four(lap?.temp, -50, 250),
      brake: four(lap?.brake, -50, 1500),
      kpa: four(lap?.kpa, 0, 1000),
      compound: label(lap?.compound, 40),
      track: finite(lap?.track, -30, 80),
      air: finite(lap?.air, -30, 60),
      rain: finite(lap?.rain, 0, 1),
      wet: finite(lap?.wet, 0, 1),
      invalid: lap?.invalid === true,
      pit: lap?.pit === true,
      setup: setupName(lap?.setup),
      light: finite(lap?.light, 0, 1)
    }))
    // A lap LMU counted without a time still tells its fuel and tyres; the same lap number twice is kept once.
    .filter(
      lap =>
        lap.n !== null &&
        !seen.has(lap.n) &&
        seen.add(lap.n) &&
        (lap.t || lap.fuel || lap.ve || lap.wear.some(value => value !== null && value > 0))
    );
  if (!laps.length) throw Error('Aucun tour roulé dans cette séance.');
  const stops = input.stops
    .slice(0, MAX_STOPS)
    .map((stop: Raw | null) => ({
      lap: finite(stop?.lap, 0, 10000) ?? 0,
      lane: finite(stop?.lane, 0, 600),
      stopped: finite(stop?.stopped, 0, 600),
      fuel: finite(stop?.fuel, 0, 200) ?? 0,
      ve: finite(stop?.ve, 0, 100) ?? 0,
      tyres: finite(stop?.tyres, 0, 4) ?? 0,
      repair: stop?.repair === true
    }))
    .filter(stop => stop.lane && stop.stopped !== null);
  const trace = optional(input.trace, cleanTrace);
  const tracedLap = trace && laps.find(lap => lap.n === trace.n);
  const sessionType =
    Number.isInteger(input.session) && (input.session as number) >= 0 && (input.session as number) <= 13 ? (input.session as number) : null;
  return {
    at,
    track,
    car,
    sessionType,
    carClass: label(input.class, 60),
    driver: label(input.driver, 60),
    capacity: finite(input.capacity, 1, 300),
    laps,
    stops,
    service: optional(input.service, cleanService),
    game: optional(input.game, cleanGame),
    expert: optional(input.expert, cleanExpert),
    trace: tracedLap?.t && !tracedLap.invalid && !tracedLap.pit && Math.abs(tracedLap.t - trace!.t) <= 1 ? trace : null
  };
}

// The plugin's installer as the site hands it out (page and plugin alike): the site written in, so it downloads the
// latest build from there, and Windows line endings for cmd.exe.
export const INSTALLER_SITE = '@@SITE@@';
export function installerFor(script: string, origin: string): string {
  if (!String(script).includes(INSTALLER_SITE) || !/^https?:\/\/[\w.:-]+$/.test(origin)) throw Error('Installeur indisponible.');
  return String(script).replaceAll(INSTALLER_SITE, origin).replace(/\r?\n/g, '\r\n');
}

// The code the site gives a pilot for his plugin: the site's address and his key.
export const LINK_PREFIX = 'EMCOMBO1';
export const linkCode = (origin: string, key: string): string => `${LINK_PREFIX} ${origin} ${key} ${LINK_PREFIX}`;

// Colours offered to the pilots; a pilot who has not chosen gets one by his place on the sheet.
export const COLORS = Object.freeze(['#ff9a3d', '#45d4d0', '#ff6ad5', '#f2e35c', '#ff5d5d', '#9be15d', '#c9a27a', '#8fa8ff', '#e0e0e0']);
