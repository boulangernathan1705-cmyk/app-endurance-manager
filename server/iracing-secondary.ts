// Public secondary schedule adapters. Never accept a guessed cadence or a single secondary source.
// Only factual dates are retained; two matching sources and the existing official event are required.
import type {Row} from './types.ts';
const DAY = 86400000;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export const GRID_SCHEDULE = 'https://gridunion.net/schedule';
export const IRJA_NEWS = 'https://www.shupop.com/iracing/wp-json/wp/v2/posts?per_page=40&_fields=date,title,content,link';
const strip = (s: string) =>
  String(s || '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(?:nbsp|#160);/gi, ' ')
    .replace(/&(?:ndash|mdash|#8211|#8212);/gi, ' – ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
const normalized = (s: string) =>
  strip(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b20\d{2}\b/g, '')
    .replace(/@/g, ' at ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
function aliases(special: Row) {
  const name = normalized(special.name);
  return [...new Set([name, name.replace(/\s+at\s+.+$/, ''), normalized(special.slug)])].filter(a => a.split(' ').length >= 3);
}
function matchName(title: string, special: Row) {
  const name = normalized(title);
  return aliases(special).some(a => name === a || name.startsWith(a + ' at ') || name.startsWith(a + ' presented by '));
}
function inWindow(start: number, special: Row) {
  const first = Date.parse(special.dateStart),
    last = Date.parse(special.dateEnd);
  return (
    Number.isFinite(start) &&
    Number.isFinite(first) &&
    Number.isFinite(last) &&
    start >= first &&
    (start < last + DAY || start === last + DAY)
  );
}
function unique(values: any[]) {
  return [...new Set(values)].sort((a, b) => a - b);
}
export function gridSlots(html: string, special: Row) {
  const headings = [...String(html).matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>/gi)];
  const candidates = [];
  for (let i = 0; i < headings.length; i++) {
    const heading = headings[i];
    if (!matchName(heading[1], special)) continue;
    const block = strip(html.slice(heading.index + heading[0].length, headings[i + 1]?.index));
    if (/provisional|start pending|estimated start/i.test(block) || !/\bScheduled start\b/i.test(block)) continue;
    const count = /\b(\d+)\s+start times?\b/i.exec(block);
    if (!count || Number(count[1]) < 1 || Number(count[1]) > 30) continue;
    const after = block.slice(count.index + count[0].length);
    const matches = [...after.matchAll(/(\d{1,2})\s+([A-Za-z]{3})\s*[·•]\s*(\d{2}):(\d{2})\s*UTC/gi)].slice(0, Number(count[1]));
    const starts = [];
    for (const [, d, m, h, min] of matches) {
      const month = MONTHS.indexOf(m.toLowerCase());
      if (month < 0 || +h > 23 || +min > 59 || +d < 1 || +d > 31) continue;
      for (const y of new Set([
        new Date(special.dateStart).getUTCFullYear(),
        new Date(special.dateEnd).getUTCFullYear(),
        new Date(Date.parse(special.dateEnd) + DAY).getUTCFullYear()
      ])) {
        const start = Date.UTC(y, month, +d, +h, +min);
        if (new Date(start).getUTCDate() === +d && inWindow(start, special)) starts.push(start);
      }
    }
    const result = unique(starts);
    if (result.length === Number(count[1])) candidates.push(result);
  }
  return candidates.length === 1 ? candidates[0] : [];
}
export function irjaSlots(post: Row, special: Row) {
  if (!matchName(post?.title?.rendered, special)) return [];
  const published = Date.parse(post.date),
    first = Date.parse(special.dateStart);
  if (!Number.isFinite(published) || published < first - 10 * DAY || published >= Date.parse(special.dateEnd) + DAY) return [];
  const html = String(post.content?.rendered || '');
  const thread = /https:\/\/forums\.iracing\.com\/discussion\/(\d+)(?:\/|["'])/i.exec(html);
  if (!thread || (special.thread && thread[1] !== special.thread)) return [];
  const body = strip(html);
  // iRJA dates are normally JST. If the article omits the label (as for PCC),
  // exact agreement with a separately published UTC list is still mandatory.
  const matches = [
    ...body.matchAll(/Timeslot\s*#?\s*\d+\s*[-–—:]\s*(\d{4})\/(\d{1,2})\/(\d{1,2})\s*(?:\([^)]{1,5}\))?\s*(\d{1,2}):(\d{2})/gi)
  ];
  if (!matches.length || matches.length > 30) return [];
  const starts = [];
  for (const [, y, m, d, h, min] of matches) {
    if (+m < 1 || +m > 12 || +d < 1 || +d > 31 || +h > 23 || +min > 59) return [];
    const local = Date.UTC(+y, +m - 1, +d, +h, +min);
    if (new Date(local).getUTCDate() !== +d) return [];
    const utc = local - 9 * 3600000;
    if (!inWindow(utc, special)) return [];
    starts.push(utc);
  }
  return unique(starts).length === starts.length ? unique(starts) : [];
}
export function corroboratedSlots(grid: string, posts: Row[], special: Row) {
  const first = gridSlots(grid, special);
  if (!first.length) return null;
  const matches = posts.map((post: Row) => ({post, starts: irjaSlots(post, special)})).filter((x: Row) => x.starts.length);
  if (matches.length !== 1 || JSON.stringify(matches[0].starts) !== JSON.stringify(first)) return null;
  const link = matches[0].post.link;
  if (typeof link !== 'string' || !/^https:\/\/www\.shupop\.com\/iracing\/\d{4}\//i.test(link)) return null;
  return {starts: first, sources: [GRID_SCHEDULE, link]};
}
