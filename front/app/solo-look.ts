// Courses Solo: circuit outline and flag of its country, both drawn for the site.
import {esc} from './core.ts';
import {circuitOutline, OUTLINE_FRAME} from '../../shared/circuit-outlines.ts';

// The white outline of a circuit, or '' when it is not drawn yet.
export function trackOutline(circuit?: string | null) {
  const d = circuitOutline(circuit);
  return d
    ? `<svg class="track-outline" viewBox="0 0 ${OUTLINE_FRAME.width} ${OUTLINE_FRAME.height}" data-outline="${esc(circuit)}" role="img" aria-label="Tracé du circuit"><path d="${d}"/></svg>`
    : '';
}

const COUNTRY: Record<string, string> = {
  bahrain: 'bh',
  barcelona: 'es',
  cota: 'us',
  daytona: 'us',
  fuji: 'jp',
  imola: 'it',
  indianapolis: 'us',
  interlagos: 'br',
  'laguna-seca': 'us',
  'le-mans': 'fr',
  'long-beach': 'us',
  lusail: 'qa',
  monza: 'it',
  'paul-ricard': 'fr',
  portimao: 'pt',
  'road-atlanta': 'us',
  sebring: 'us',
  silverstone: 'gb',
  spa: 'be',
  'watkins-glen': 'us'
};
const bands = (dir: string, colors: string[], sizes = [1, 1, 1]) => {
  let at = 0;
  const total = sizes.reduce((a, b) => a + b, 0);
  return colors
    .map((c, i) => {
      const w = ((dir === 'v' ? 30 : 20) * sizes[i]) / total,
        r =
          dir === 'v' ? `<rect x="${at}" width="${w}" height="20" fill="${c}"/>` : `<rect y="${at}" width="30" height="${w}" fill="${c}"/>`;
      at += w;
      return r;
    })
    .join('');
};
const FLAGS: Record<string, string> = {
  fr: bands('v', ['#0b2a8a', '#fff', '#e1202e']),
  it: bands('v', ['#0a8f47', '#fff', '#d0212f']),
  be: bands('v', ['#111', '#ffd90c', '#ef3340']),
  es: bands('h', ['#c60b1e', '#ffc400', '#c60b1e'], [1, 2, 1]),
  pt:
    bands('v', ['#046a38', '#da291c'], [2, 3]) +
    '<circle cx="12" cy="10" r="4" fill="#ffe900"/><circle cx="12" cy="10" r="2" fill="#fff" stroke="#da291c"/>',
  jp: '<rect width="30" height="20" fill="#fff"/><circle cx="15" cy="10" r="6" fill="#bc002d"/>',
  qa: '<rect width="30" height="20" fill="#8a1538"/><path d="M0 0h9l3 2-3 2 3 2-3 2 3 2-3 2 3 2-3 2 3 2-3 2H0Z" fill="#fff"/>',
  bh: '<rect width="30" height="20" fill="#ce1126"/><path d="M0 0h8l4 2-4 2 4 2-4 2 4 2-4 2 4 2-4 2 4 2-4 2H0Z" fill="#fff"/>',
  br: '<rect width="30" height="20" fill="#009739"/><path d="M15 2.5 27 10l-12 7.5L3 10Z" fill="#fedd00"/><circle cx="15" cy="10" r="4.2" fill="#012169"/>',
  gb: '<rect width="30" height="20" fill="#012169"/><path d="m0 0 30 20M30 0 0 20" stroke="#fff" stroke-width="4"/><path d="m0 0 30 20M30 0 0 20" stroke="#c8102e" stroke-width="1.6"/><path d="M15 0v20M0 10h30" stroke="#fff" stroke-width="6.6"/><path d="M15 0v20M0 10h30" stroke="#c8102e" stroke-width="4"/>',
  us: `<rect width="30" height="20" fill="#fff"/>${[0, 2, 4, 6, 8, 10, 12].map(i => `<rect y="${(i * 20) / 13}" width="30" height="${20 / 13}" fill="#b22234"/>`).join('')}<rect width="13" height="10.8" fill="#3c3b6e"/>${[2, 5, 8, 11].flatMap(x => [2, 5.3, 8.6].map(y => `<circle cx="${x}" cy="${y}" r=".8" fill="#fff"/>`)).join('')}`
};
// « laguna-seca-short » belongs to « laguna-seca ».
export function trackFlag(circuit?: string | null) {
  const id = Object.keys(COUNTRY).find(key => circuit === key || circuit?.startsWith(key + '-'));
  return id ? `<svg class="track-flag" viewBox="0 0 30 20" aria-hidden="true">${FLAGS[COUNTRY[id]]}</svg>` : '';
}
