// The flag of the country a circuit is in: drawn for the site, the posters and the shared pictures, an emoji on Discord.
// Circuits by country, as in the catalogs without « iracing- »; the layouts follow (« spa-elms » belongs to « spa »).
const CIRCUITS: Record<string, string> = {
  at: 'red-bull-ring',
  au: 'adelaide bathurst oran-park phillip-island sandown the-bend winton',
  be: 'spa zolder',
  bh: 'bahrain',
  br: 'interlagos',
  ca: 'montreal mosport',
  de: 'hockenheim nordschleife nurburgring oschersleben sachsenring',
  es: 'aragon barcelona jerez navarra',
  fr: 'le-mans ledenon magny-cours paul-ricard',
  gb: 'brands-hatch cadwell donington knockhill oulton-park silverstone snetterton thruxton',
  hu: 'hungaroring',
  it: 'imola misano monza mugello',
  jp: 'fuji motegi okayama suzuka tsukuba',
  mx: 'mexico',
  nl: 'zandvoort',
  no: 'rudskogen',
  pt: 'portimao',
  qa: 'lusail',
  us: 'barber charlotte chicago coronado cota daytona detroit indianapolis laguna-seca lime-rock long-beach miami mid-ohio new-hampshire phoenix portland road-america road-atlanta sebring sonoma st-petersburg summit-point vir watkins-glen willow-springs'
};
// Other words for them in a name typed by hand (Time Attack, AMS2, ACE).
const WORDS: Record<string, string> = {
  au: 'mount-panorama',
  bh: 'bahrein',
  ca: 'gilles-villeneuve',
  de: 'hockenheimring nuerburgring',
  es: 'catalunya',
  fr: 'sarthe',
  mx: 'hermanos-rodriguez',
  pt: 'algarve',
  us: 'americas virginia'
};
const byCountry = (lists: Record<string, string>) =>
  Object.entries(lists).flatMap(([country, list]) => list.split(' ').map(key => [key, country] as const));
const IDS = byCountry(CIRCUITS),
  NAMES = [...IDS, ...byCountry(WORDS)];

// A circuit of the catalogs, or a name typed by hand; '' when the country is not known.
export function circuitCountry(circuit?: string | null): string {
  const value = String(circuit || ''),
    id = value.replace(/^iracing-/, '');
  const known = IDS.find(([key]) => id === key || id.startsWith(`${key}-`));
  if (known) return known[1];
  const words = `-${value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')}-`;
  return NAMES.find(([key]) => words.includes(`-${key}-`))?.[1] || '';
}

// The black of a flag is a dark grey: it stays visible on the dark cards.
const field = (color: string) => `<rect width="30" height="20" fill="${color}"/>`;
const bands = (dir: string, colors: string[], sizes = [1, 1, 1]) => {
  let at = 0;
  const total = sizes.reduce((a, b) => a + b, 0);
  return colors
    .map((color, index) => {
      const size = ((dir === 'v' ? 30 : 20) * sizes[index]) / total,
        band =
          dir === 'v'
            ? `<rect x="${at}" width="${size}" height="20" fill="${color}"/>`
            : `<rect y="${at}" width="30" height="${size}" fill="${color}"/>`;
      at += size;
      return band;
    })
    .join('');
};
const dots = (points: number[][], r: number) => points.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff"/>`).join('');
const UNION =
  '<path d="m0 0 30 20M30 0 0 20" stroke="#fff" stroke-width="4"/><path d="m0 0 30 20M30 0 0 20" stroke="#c8102e" stroke-width="1.6"/><path d="M15 0v20M0 10h30" stroke="#fff" stroke-width="6.6"/><path d="M15 0v20M0 10h30" stroke="#c8102e" stroke-width="4"/>';
const FLAGS: Record<string, string> = {
  at: bands('h', ['#c8102e', '#fff', '#c8102e']),
  au: `${field('#012169')}<g transform="scale(.5)">${UNION}</g><circle cx="7.5" cy="15" r="2.1" fill="#fff"/>${dots(
    [
      [22.5, 3.5],
      [22.5, 16.5],
      [18.5, 9],
      [26.5, 7.8]
    ],
    1.3
  )}<circle cx="24.4" cy="11.4" r=".7" fill="#fff"/>`,
  be: bands('v', ['#3a3a3a', '#ffd90c', '#ef3340']),
  bh: `${field('#ce1126')}<path d="M0 0h8l4 2-4 2 4 2-4 2 4 2-4 2 4 2-4 2 4 2-4 2H0Z" fill="#fff"/>`,
  br: `${field('#009739')}<path d="M15 2.5 27 10l-12 7.5L3 10Z" fill="#fedd00"/><circle cx="15" cy="10" r="4.2" fill="#012169"/>`,
  ca: `${bands('v', ['#d80621', '#fff', '#d80621'], [1, 2, 1])}<path d="m15 3.5 1.4 2.6 1.6-.8-.6 3.6 1.9-1.8.5 1.3 2-.3-.8 2 .9.6-3.4 2.7.3 1.2-3.3-.5v2.4h-1v-2.4l-3.3.5.3-1.2L8.1 10.7l.9-.6-.8-2 2 .3.5-1.3 1.9 1.8-.6-3.6 1.6.8Z" fill="#d80621"/>`,
  de: bands('h', ['#3a3a3a', '#dd0000', '#ffce00']),
  es: bands('h', ['#c60b1e', '#ffc400', '#c60b1e'], [1, 2, 1]),
  fr: bands('v', ['#0b2a8a', '#fff', '#e1202e']),
  gb: field('#012169') + UNION,
  hu: bands('h', ['#ce2939', '#fff', '#477050']),
  it: bands('v', ['#0a8f47', '#fff', '#d0212f']),
  jp: `${field('#fff')}<circle cx="15" cy="10" r="6" fill="#bc002d"/>`,
  mx: `${bands('v', ['#006847', '#fff', '#ce1126'])}<circle cx="15" cy="10" r="2.6" fill="#8a5a2b"/>`,
  nl: bands('h', ['#ae1c28', '#fff', '#21468b']),
  no: `${field('#ba0c2f')}<path d="M10.5 0v20M0 10h30" stroke="#fff" stroke-width="5"/><path d="M10.5 0v20M0 10h30" stroke="#00205b" stroke-width="2.5"/>`,
  pt: `${bands('v', ['#046a38', '#da291c'], [2, 3])}<circle cx="12" cy="10" r="4" fill="#ffe900"/><circle cx="12" cy="10" r="2" fill="#fff" stroke="#da291c"/>`,
  qa: `${field('#8a1538')}<path d="M0 0h9l3 2-3 2 3 2-3 2 3 2-3 2 3 2-3 2 3 2-3 2H0Z" fill="#fff"/>`,
  us: `${field('#fff')}${[0, 2, 4, 6, 8, 10, 12].map(i => `<rect y="${(i * 20) / 13}" width="30" height="${20 / 13}" fill="#b22234"/>`).join('')}<rect width="13" height="10.8" fill="#3c3b6e"/>${dots(
    [2, 5, 8, 11].flatMap(x => [2, 5.3, 8.6].map(y => [x, y])),
    0.8
  )}`
};
const svg = (country: string) =>
  `<svg class="track-flag" width="30" height="20" viewBox="0 0 30 20" aria-hidden="true">${FLAGS[country]}</svg>`;
// Before the name of a circuit; nothing for a surprise, a circuit to come or an unknown one.
export function trackFlag(circuit?: string | null): string {
  const country = circuitCountry(circuit);
  return country ? svg(country) : '';
}
// On Discord, in the place of the pin.
export function flagEmoji(circuit?: string | null): string {
  return circuitCountry(circuit)
    .toUpperCase()
    .replace(/./g, letter => String.fromCodePoint(0x1f1a5 + letter.charCodeAt(0)));
}
// The poster draws the flags itself: its browser may not have those emojis.
export const drawFlags = (html: string): string =>
  html.replace(/[\u{1f1e6}-\u{1f1ff}]{2}/gu, emoji => {
    const country = [...emoji]
      .map(sign => String.fromCharCode(sign.codePointAt(0)! - 0x1f1a5))
      .join('')
      .toLowerCase();
    return FLAGS[country] ? svg(country) : emoji;
  });
