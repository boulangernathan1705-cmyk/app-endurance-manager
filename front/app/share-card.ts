// The picture of a race to share (X, Instagram, Discord): drawn in the page, nothing on the server. Same facts as the link's
// preview (server/link-preview.ts): never a pilot, a crew, a number of entries or a password.
import {SIMS, isTraining, parisHour, simCatalog, simForEvent, trainingSpan} from '../../shared/catalog.ts';
import {OUTLINE_FRAME, circuitOutline} from '../../shared/circuit-outlines.ts';
import {durationLabel} from '../../shared/duration.ts';
import {PHOTO_CREDITS} from '../../shared/photo-credits.ts';
import {hourLabel, isStream, streamDetails, streamJoin, streamSpan} from '../../shared/stream.ts';
import type {Row} from '../types.ts';

export const CARD = {width: 1080, height: 1350};
export interface CardCommunity {
  name: string;
  logoUrl: string;
  address: string;
  // The logo of an EVENT TDZ or of a Gridfest: it says the simulator too.
  badgeUrl?: string;
}
const {width: W, height: H} = CARD,
  M = 76,
  INK = '#07090a';
const SIM_COLORS: Record<string, string> = {lmu: '#d8322c', iracing: '#2f6fd6', ams2: '#f08a24', ace: '#2fae5b', acrally: '#8b5cf6'};
const CATEGORY_COLORS: Record<string, string> = {
  hyper: '#ed2420',
  lmp2: '#2f86d6',
  lmp3: '#b04fa2',
  gt3: '#20b96b',
  gte: '#f07808',
  innovative: '#9a9a9a'
};
const face = (weight: number, size: number) => `${weight} ${size}px "Barlow Condensed", "Arial Narrow", Arial, sans-serif`;
const picture = (src: string) =>
  new Promise<HTMLImageElement | null>(resolve => {
    const image = new Image();
    // A logo kept by Discord: the picture could not be saved without this.
    if (/^https?:/.test(src)) image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
const part = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('fr-FR', {timeZone: 'Europe/Paris', ...options});
const longDay = part({weekday: 'long', day: 'numeric', month: 'long'}),
  shortDay = part({weekday: 'short', day: 'numeric'}),
  dayMonth = part({day: 'numeric', month: 'long'});

export function cardFacts(race: Row) {
  const sim = simForEvent(race),
    join = streamJoin(race),
    rounds: Row[] = race.rounds?.length > 1 ? race.rounds : [],
    stream = isStream(race) ? streamDetails(race) : null,
    training = isTraining(race);
  const starts: {at: number; tbd: boolean}[] = (race.departures || [])
    .map((item: Row) => ({at: Number(item.startsAt), tbd: Boolean(race.schedulePending || item.tbd)}))
    .filter((item: {at: number}) => item.at > 0)
    .sort((a: {at: number}, b: {at: number}) => a.at - b.at);
  const several = new Set(starts.map(item => dayMonth.format(item.at))).size > 1,
    pending = starts.some(item => item.tbd);
  const first = (label: string) => label.replace(/\b1 /, '1er ');
  let date = starts.length ? longDay.format(starts[0].at) : '';
  if (several) {
    const [from, month] = dayMonth.format(starts[0].at).split(' '),
      to = dayMonth.format(starts.at(-1)!.at);
    date = `du ${from === '1' ? '1er' : from}${to.endsWith(` ${month}`) ? '' : ` ${month}`} au ${to}`;
  }
  // One line per day when the race runs over several.
  const rows: {day: string; times: string[]}[] = [];
  if (stream) rows.push({day: '', times: [streamSpan(stream.streamTime, stream.streamEnd) || hourLabel(stream.raceTime)].filter(Boolean)});
  else if (pending) rows.push({day: '', times: ['Horaire à venir']});
  else
    for (const {at} of starts) {
      const day = several ? shortDay.format(at).toUpperCase() : '';
      if (rows.at(-1)?.day !== day) rows.push({day, times: []});
      rows.at(-1)!.times.push(training ? trainingSpan(at, race.rounds?.[0]?.durationMinutes ?? race.durationMinutes) : parisHour(at));
    }
  const id = String(join?.circuitId || rounds[0]?.circuit || race.circuit || ''),
    known = simCatalog(join ? 'lmu' : sim)?.circuits.find(item => item.id === id),
    shown = known && !known.random && !id.endsWith('-tbd') ? known : null;
  const label: string = stream
    ? String(join?.circuit || stream.activity)
    : rounds.length
      ? `${rounds.length} ${sim === 'acrally' ? 'spéciales' : 'manches'}`
      : shown?.name || (known?.random ? 'Circuit surprise' : known || sim === 'lmu' ? 'Circuit à venir' : id);
  const [, circuit = '', layout = ''] = label.match(/^(.*?)(?:\s*\((.*)\))?$/) || [];
  const minutes = stream || training || rounds.length ? 0 : Number(race.durationMinutes) || 0;
  return {
    sim,
    name: String(race.name),
    when: [first(date), minutes ? durationLabel(minutes) : '']
      .filter(Boolean)
      .join(' · ')
      .replace(/^./, letter => letter.toUpperCase()),
    rows: rows.filter(row => row.times.length),
    circuit,
    layout,
    photo: shown ? shown.assetId || shown.id : '',
    // Several rounds are run on several circuits: no single track to draw.
    outline: shown && !rounds.length ? circuitOutline(shown.id) : '',
    categories: (join
      ? String(join.category || '')
          .split(', ')
          .filter(Boolean)
      : race.categories || []) as string[]
  };
}

export async function drawCard(race: Row, community: CardCommunity): Promise<HTMLCanvasElement> {
  const facts = cardFacts(race),
    canvas = document.createElement('canvas'),
    c = canvas.getContext('2d')!;
  canvas.width = W;
  canvas.height = H;
  const iracing = facts.photo.startsWith('iracing-');
  const infos = facts.categories.map(name => simCatalog(facts.sim === 'stream' ? 'lmu' : facts.sim)?.categories[name]);
  const [photo, logo, badge, ...marks] = await Promise.all([
    facts.photo ? picture(`/images/endurance/${iracing ? 'iracing-pano' : 'lmu'}/${facts.photo}.webp`) : null,
    picture(community.logoUrl),
    community.badgeUrl ? picture(community.badgeUrl) : null,
    ...infos.map(info => (info ? picture(`/images/${info.image}`) : null)),
    ...[700, 800, 900].map(weight => document.fonts.load(face(weight, 40), 'Été').then(() => null))
  ]);
  const sim = SIM_COLORS[facts.sim] || '#9aa6aa';

  const text = (value: string, x: number, y: number, font: string, color = '#fff', align: CanvasTextAlign = 'left') => {
    c.font = font;
    c.fillStyle = color;
    c.textAlign = align;
    c.textBaseline = 'alphabetic';
    c.fillText(value, x, y);
    return c.measureText(value).width;
  };
  const measure = (value: string, font: string) => ((c.font = font), c.measureText(value).width);
  const box = (x: number, y: number, w: number, h: number, color: string, radius = 8) => {
    c.fillStyle = color;
    c.beginPath();
    c.roundRect(x, y, w, h, radius);
    c.fill();
  };
  const cover = (x: number, y: number, w: number, h: number) => {
    if (!photo) {
      const plain = c.createLinearGradient(x, y, x + w, y + h);
      plain.addColorStop(0, sim);
      plain.addColorStop(1, INK);
      c.fillStyle = plain;
      c.fillRect(x, y, w, h);
      return;
    }
    const scale = Math.max(w / photo.width, h / photo.height),
      sw = w / scale,
      sh = h / scale;
    c.imageSmoothingQuality = 'high';
    c.drawImage(photo, (photo.width - sw) / 2, (photo.height - sh) * 0.4, sw, sh, x, y, w, h);
  };
  const shade = (y0: number, y1: number, from: number, to: number) => {
    const fade = c.createLinearGradient(0, y0, 0, y1);
    fade.addColorStop(0, `rgba(7,9,10,${from})`);
    fade.addColorStop(1, `rgba(7,9,10,${to})`);
    c.fillStyle = fade;
    c.fillRect(0, y0, W, y1 - y0);
  };
  // The largest size at which the name holds on `max` lines.
  const title = (value: string, width: number, size: number, max: number) => {
    const words = value.toUpperCase().split(/\s+/);
    for (; ; size -= 4) {
      const lines: string[] = [];
      for (const word of words) {
        const line = lines.length ? `${lines.at(-1)} ${word}` : word;
        if (lines.length && measure(line, face(900, size)) <= width) lines[lines.length - 1] = line;
        else lines.push(word);
      }
      if (size <= 56 || (lines.length <= max && lines.every(line => measure(line, face(900, size)) <= width)))
        return {lines: lines.slice(0, max), size, height: lines.length * size * 0.92};
    }
  };
  const drawTitle = (block: ReturnType<typeof title>, x: number, y: number) =>
    block.lines.forEach((line, index) => text(line, x, y + block.size * (0.8 + index * 0.92), face(900, block.size)));
  const simChip = (x: number, y: number, h: number) => {
    const label = (SIMS.find(item => item.id === facts.sim)?.short || facts.sim).toUpperCase(),
      font = face(900, h * 0.68),
      w = measure(label, font) + h * 0.7;
    box(x, y, w, h, sim);
    text(label, x + h * 0.35, y + h * 0.74, font);
    return w;
  };
  // Each category: its picture and, on LMU, which LMP2 it is.
  const categories = (x: number, y: number, h: number, width: number) => {
    let at = x;
    facts.categories.forEach((name, index) => {
      const mark = marks[index],
        css = infos[index]?.css || '',
        label = facts.sim === 'lmu' ? {'LMP2 ELMS': 'ELMS', 'LMP2 WEC': 'WEC'}[name] || '' : '';
      // iRacing's pictures are badges already.
      if (mark && facts.sim === 'iracing') {
        c.drawImage(mark, at, y, h, h);
        at += h + 12;
        return;
      }
      const mw = mark ? Math.min(h * 1.5, (mark.width / mark.height) * h * 0.72) : 0,
        font = face(800, h * 0.52),
        lw = label || !mark ? measure(label || name, font) : 0,
        w = mw + lw + (mw && lw ? h * 0.16 : 0) + h * 0.44;
      if (at + w > x + width) {
        at = x;
        y += h + 12;
      }
      box(at, y, w, h, 'rgba(7,9,10,.86)');
      c.strokeStyle = CATEGORY_COLORS[css] || '#9aa6aa';
      c.lineWidth = 4;
      c.beginPath();
      c.roundRect(at + 2, y + 2, w - 4, h - 4, 7);
      c.stroke();
      if (mark) c.drawImage(mark, at + h * 0.22, y + (h - (mw * mark.height) / mark.width) / 2, mw, (mw * mark.height) / mark.width);
      if (lw) text(label || name, at + h * 0.22 + mw + (mw ? h * 0.16 : 0), y + h * 0.69, font);
      at += w + 12;
    });
    return y + h;
  };
  // The starts, in white boxes; a race over more than three days ends with the number of starts left.
  const GAP = 14;
  const timeRows = () => {
    if (facts.rows.length <= 3) return facts.rows;
    const left = facts.rows.slice(2).reduce((sum, row) => sum + row.times.length, 0);
    return [...facts.rows.slice(0, 2), {day: `+ ${left} AUTRES DÉPARTS`, times: []}];
  };
  const times = (x: number, y: number, h: number, width: number) => {
    const font = face(900, h * 0.72),
      dayFont = face(800, h * 0.6),
      rows = timeRows(),
      dayWidth = Math.max(...rows.map(row => (row.day && row.times.length ? measure(row.day, dayFont) + 22 : 0)));
    for (const row of rows) {
      if (row.day) text(row.day, x, y + h * 0.72, dayFont);
      let at = x + dayWidth;
      row.times.forEach((value, index) => {
        const more = index === 5 && row.times.length > 6,
          label = more ? `+ ${row.times.length - 5}` : value,
          w = measure(label, font) + h * 0.5;
        if (index > 5 || at + w > x + width) return;
        box(at, y, w, h, '#fff');
        text(label, at + h * 0.25, y + h * 0.755, font, INK);
        at += w + GAP;
      });
      y += h + GAP;
    }
  };
  const timesHeight = (h: number) => timeRows().length * (h + GAP) - GAP;
  const circuitLine = (x: number, y: number, size: number, width = W - M * 2) => {
    let fit = size;
    const tail = facts.layout ? ` ${facts.layout}` : '';
    while (fit > 30 && measure(facts.circuit, face(800, fit)) + measure(tail, face(700, fit)) > width) fit -= 2;
    const w = text(facts.circuit, x, y, face(800, fit));
    if (tail) text(tail, x + w, y, face(700, fit), '#c7d0d4');
  };
  const footer = (y: number) => {
    const size = 76;
    let x = M;
    if (logo) {
      const w = Math.min(size * 1.6, (logo.width / logo.height) * size);
      c.drawImage(logo, x, y, w, (w * logo.height) / logo.width);
      x += w + 22;
    }
    text(community.name, x, y + 33, face(800, 38));
    text(community.address, x, y + 71, face(700, 32), '#c7d0d4');
  };

  c.fillStyle = INK;
  c.fillRect(0, 0, W, H);
  cover(0, 0, W, H);
  shade(0, 620, 0.8, 0.42);
  shade(620, H, 0.42, 0.94);
  // The logo of the event has its place where the track would be, or else beside the categories.
  const small = badge && facts.outline ? 112 : 0;
  const lead = small ? (badge!.width / badge!.height) * small : badge ? -12 : simChip(M, M, 64);
  if (small) c.drawImage(badge!, M, M - 12, lead, small);
  const below = categories(M + lead + 12, small ? M + 12 : M, 64, W - M * 2 - lead - 12);
  const high = facts.rows.length > 2 ? 76 : 88,
    foot = H - M - 76,
    startsAt = foot - 52 - timesHeight(high),
    nameTop = Math.max(below, small ? M + small - 12 : 0) + 48;
  times(M, startsAt, high, W - M * 2);
  text(facts.when, M, startsAt - 40, face(800, 62));
  circuitLine(M, startsAt - 116, 50);
  // Between the title and the circuit: the track in one line, or the logo. A long name gives it some of its height.
  let size = 168,
    name = title(facts.name, W - M * 2, size, 3);
  const roomUnder = () => startsAt - 196 - (nameTop + name.height + 36);
  while ((facts.outline || badge) && roomUnder() < 330 && size > 96) name = title(facts.name, W - M * 2, (size -= 6), 3);
  drawTitle(name, M, nameTop);
  const top = nameTop + name.height + 36,
    room = roomUnder();
  if (facts.outline && room > 120) {
    const scale = Math.min((W - M * 2) / OUTLINE_FRAME.width, room / OUTLINE_FRAME.height),
      line = new Path2D(facts.outline);
    c.save();
    c.translate((W - OUTLINE_FRAME.width * scale) / 2, top + (room - OUTLINE_FRAME.height * scale) / 2);
    c.scale(scale, scale);
    c.fillStyle = 'rgba(255,255,255,.2)';
    c.fill(line);
    c.lineWidth = 11 / scale;
    c.lineJoin = 'round';
    c.strokeStyle = '#fff';
    c.stroke(line);
    c.restore();
  } else if (badge && !small && room > 120) {
    const h = Math.min(room, 420),
      w = Math.min(W - M * 2, (badge.width / badge.height) * h);
    c.drawImage(badge, (W - w) / 2, top + (room - (w * badge.height) / badge.width) / 2, w, (w * badge.height) / badge.width);
  }
  footer(foot);
  // Free photos and tracks: their licence asks for the author.
  const credits = [
    facts.outline && 'Tracé : © contributeurs OpenStreetMap',
    PHOTO_CREDITS[facts.photo] && `Photo : ${PHOTO_CREDITS[facts.photo]}`
  ];
  text(credits.filter(Boolean).join(' · '), W - M, H - 26, face(700, 20), '#9aa6aa', 'right');
  return canvas;
}
