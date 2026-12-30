// The picture of a week to share, in one of the two styles the community chose (Administration → Apparence, Nathan
// 2026-12-29): « bandes », day after day, or « mosaique », the longest race large. Its banner, its colour, its logo and its
// address make it its own. Never a pilot, a crew, a number of entries or a password.
import {accentLook} from '../../shared/accent.ts';
import {simCatalog} from '../../shared/catalog.ts';
import {PHOTO_CREDITS} from '../../shared/photo-credits.ts';
import type {WeekStyle} from '../../shared/week-style.ts';
import type {Row} from '../types.ts';
import {cardFacts} from './share-card.ts';
import {CARD, INK, SOFT, circuitPhoto, dark, face, flagPicture, loadFace, painter, picture, simColor} from './share-paint.ts';

export interface WeekLook {
  name: string;
  logoUrl: string;
  bannerUrl?: string | null;
  accent?: string | null;
  address: string;
  style: WeekStyle;
}
// One race on one day, with its starts of that day.
export interface WeekEntry {
  race: Row;
  at: number;
  badgeUrl?: string;
}
const {width: W, height: H} = CARD,
  M = 56,
  SLANT = 26,
  PANEL = '#12181b';
const MOST = {bandes: 8, mosaique: 7};
const weekday = new Intl.DateTimeFormat('fr-FR', {timeZone: 'Europe/Paris', weekday: 'short'});
const dayNumber = new Intl.DateTimeFormat('fr-FR', {timeZone: 'Europe/Paris', day: 'numeric'});

export const shownEntries = (entries: WeekEntry[], style: WeekStyle) => ({
  shown: entries.slice(0, MOST[style]),
  left: Math.max(0, entries.length - MOST[style])
});
// The race shown large: the longest, the first of them; none for one or two races, all the same size.
export const mainEntry = (entries: WeekEntry[]) =>
  entries.length < 3
    ? null
    : entries.reduce((best, entry) => (Number(entry.race.durationMinutes) > Number(best.race.durationMinutes || 0) ? entry : best));

export async function drawWeek(entries: WeekEntry[], dates: string, look: WeekLook): Promise<HTMLCanvasElement> {
  const paint = painter(),
    {c, text, measure, box} = paint,
    {fill, onFill, text: tint} = accentLook(look.accent || '#52d3d8'),
    {shown, left} = shownEntries(entries, look.style),
    main = mainEntry(shown);
  const [logo, banner, races] = await Promise.all([
    picture(look.logoUrl),
    picture(look.bannerUrl),
    Promise.all(
      shown.map(async entry => {
        const facts = cardFacts(entry.race),
          marks = facts.categories.map(name => simCatalog(facts.sim === 'stream' ? 'lmu' : facts.sim)?.categories[name]);
        const [photo, flag, badge, ...images] = await Promise.all([
          circuitPhoto(facts.photo),
          picture(flagPicture(facts.flag)),
          picture(entry.badgeUrl),
          ...marks.map(mark => picture(mark && `/images/${mark.image}`))
        ]);
        return {
          facts,
          photo,
          flag,
          badge,
          marks: images.filter(image => image !== null),
          main: entry === main,
          color: simColor(facts.sim),
          name: facts.name.toUpperCase(),
          // A race that is streamed: its start, the only hour that counts there.
          times: facts.rows.filter(row => row.day !== 'STREAM').flatMap(row => row.times),
          weekday: weekday.format(entry.at).replace('.', '').toUpperCase(),
          day: dayNumber.format(entry.at)
        };
      })
    ),
    loadFace()
  ]);
  type Race = (typeof races)[number];

  // The track, or the logo of the event in its place.
  const emblem = (race: Race, x: number, y: number, w: number, h: number, width: number) => {
    if (race.badge) paint.contain(race.badge, x, y, w, h);
    else if (race.facts.outline) paint.track(race.facts.outline, race.facts.finish, x, y, w, h, width, fill);
  };
  const circuitLine = (race: Race, x: number, y: number, size: number, width: number) => {
    const before = paint.flag(race.flag, x, y, size);
    text(race.facts.circuit, x + before, y, paint.fit(race.facts.circuit, 700, size, width - before), SOFT);
  };
  // The starts in white boxes, then the categories; what does not hold is left out.
  const line = (race: Race, x: number, y: number, h: number, timesWidth: number, end: number) => {
    const font = face(900, h * 0.74),
      most = race.times.length > 4 ? 3 : 4,
      limit = x + timesWidth;
    for (const label of [...race.times.slice(0, most), ...(race.times.length > most ? [`+${race.times.length - most}`] : [])]) {
      const w = measure(label, font) + h * 0.46;
      if (x + w > limit) break;
      box(x, y, w, h, '#fff', 6);
      text(label, x + h * 0.23, y + h * 0.77, font, INK);
      x += w + 8;
    }
    x += 6;
    for (const mark of race.marks) {
      const size = h * 0.84,
        w = Math.min(size * 1.5, (mark.width / mark.height) * size);
      if (x + w > end) break;
      paint.contain(mark, x, y + h * 0.08, w, size);
      x += w + 8;
    }
  };
  const veil = (x: number, y: number, w: number, h: number, ...alphas: number[]) =>
    paint.shade(
      [x, 0, x + w, 0],
      alphas.map((alpha, index) => [index / (alphas.length - 1), dark(alpha)]),
      [x, y, w, h]
    );

  // The head: the banner, or the logo and the name on the colour of the community (as the band of its site).
  const head = 270;
  if (banner) paint.cover(banner, '', 0, 0, W, head);
  else {
    c.fillStyle = fill;
    c.globalAlpha = 0.3;
    c.fillRect(0, 0, W, head);
    for (const [x, w, alpha] of [
      [850, 90, 0.9],
      [970, 34, 0.55],
      [1030, 14, 0.35]
    ]) {
      c.globalAlpha = alpha;
      paint.shape([
        [x, 0],
        [x + w, 0],
        [x + w - 130, head],
        [x - 130, head]
      ]);
      c.fill();
    }
    c.globalAlpha = 1;
    if (logo) paint.contain(logo, M, 34, 200, 200);
    const x = logo ? M + 232 : M,
      name = look.name.toUpperCase();
    text(name, x, 165, paint.fit(name, 900, 120, 730 - x));
  }
  const bar = head - 8,
    barHeight = 92;
  c.fillStyle = fill;
  paint.shape([
    [0, bar],
    [560 + SLANT, bar],
    [560 - SLANT, bar + barHeight],
    [0, bar + barHeight]
  ]);
  c.fill();
  text('LA SEMAINE', M, bar + 72, face(900, 82), onFill);
  c.fillStyle = PANEL;
  paint.shape([
    [574 + SLANT, bar],
    [W, bar],
    [W, bar + barHeight],
    [574 - SLANT, bar + barHeight]
  ]);
  c.fill();
  text(dates, W - M, bar + 62, paint.fit(dates, 800, 50, 400), '#fff', 'right');

  const top = bar + barHeight + 14,
    room = H - 118 - (left ? 46 : 0) - top;
  if (look.style === 'mosaique') {
    const gap = 12,
      rest = races.filter(race => !race.main),
      full = W - M * 2,
      cell = (race: Race, x: number, y: number, w: number, h: number) => {
        const wide = w > full / 2,
          large = race.main || races.length < 3;
        c.save();
        c.beginPath();
        c.roundRect(x, y, w, h, 14);
        c.clip();
        paint.cover(race.photo, race.facts.sim, x, y, w, h);
        if (wide) veil(x, y, w, h, 0.9, 0.55, 0.3);
        else
          paint.shade(
            [0, y, 0, y + h],
            [
              [0, dark(0.45)],
              [0.45, dark(0.5)],
              [1, dark(0.95)]
            ],
            [x, y, w, h]
          );
        const tag = large ? 66 : 50,
          day = `${race.weekday} ${race.day}`,
          tagWidth = measure(day, face(900, tag * 0.72)) + 44;
        c.fillStyle = fill;
        paint.shape([
          [x, y],
          [x + tagWidth + 12, y],
          [x + tagWidth - 10, y + tag],
          [x, y + tag]
        ]);
        c.fill();
        text(day, x + 18, y + tag * 0.76, face(900, tag * 0.72), onFill);
        c.fillStyle = race.color;
        c.fillRect(x, y + h - 8, w, 8);
        c.restore();
        const times = large ? 56 : Math.min(42, h * 0.2),
          timesTop = y + h - times - 26,
          size = large ? 84 : Math.min(54, h * 0.25),
          circuit = large && h > 330;
        line(race, x + 20, timesTop, times, wide ? 460 : w * 0.62, wide ? x + w * 0.62 : x + w - 14);
        text(race.name, x + 20, timesTop - 16 - (circuit ? 46 : 0), paint.fit(race.name, 900, size, wide ? w * 0.6 : w - 40));
        if (circuit) circuitLine(race, x + 20, timesTop - 18, 34, w * 0.55);
        if (wide) emblem(race, x + w * 0.63, y + h * 0.1, w * 0.33, h * 0.78, large ? 9 : 6);
        else if (h < 215) emblem(race, x + w * 0.42, y + 12, w * 0.52, h - times - size - 52, 6);
        else emblem(race, x + 20, y + tag + 4, w - 40, h - tag - times - size - 50, 6);
      };
    if (races.length < 3) {
      const h = (room - gap * (races.length - 1)) / races.length;
      races.forEach((race, index) => cell(race, M, top + index * (h + gap), full, h));
    } else {
      const lines = Math.ceil(rest.length / 2),
        first = Math.min(430, room * (lines > 2 ? 0.31 : lines > 1 ? 0.4 : 0.55)),
        h = (room - first - gap * lines) / lines,
        half = (full - gap) / 2;
      cell(
        races.find(race => race.main)!,
        M,
        top,
        full,
        first
      );
      rest.forEach((race, index) => {
        // The last one alone on its line takes it whole.
        const alone = index === rest.length - 1 && rest.length % 2 === 1;
        cell(race, M + (index % 2) * (half + gap), top + first + gap + Math.floor(index / 2) * (h + gap), alone ? full : half, h);
      });
    }
  } else {
    const gap = 8,
      count = races.length,
      h = Math.min(440, (room - gap * (count - 1)) / count),
      start = top + (room - h * count - gap * (count - 1)) / 2,
      left = 150,
      x = left + SLANT + 22,
      large = h > 300;
    races.forEach((race, index) => {
      const y = start + index * (h + gap),
        times = Math.min(62, h * 0.3),
        size = Math.min(large ? 104 : 80, h * (h > 165 ? 0.36 : 0.42)),
        width = large ? 800 : 620,
        base = y + h * 0.12 + size * 0.74;
      c.save();
      paint.shape([
        [left + SLANT, y],
        [W, y],
        [W, y + h],
        [left - SLANT, y + h]
      ]);
      c.clip();
      paint.cover(race.photo, race.facts.sim, left - SLANT, y, W - left + SLANT, h);
      veil(left - SLANT, y, W - left + SLANT, h, 0.94, 0.72, 0.28);
      c.restore();
      text(race.name, x, base, paint.fit(race.name, 900, size, width));
      if (h > 165) circuitLine(race, x, base + (large ? 56 : 36), large ? 42 : 29, 480);
      line(race, x, y + h * 0.9 - times, times, 420, x + (large ? 440 : width));
      if (large) emblem(race, W - 420, y + h * 0.4, 370, h * 0.54, 9);
      else emblem(race, W - (h > 200 ? 300 : 250), y + h * 0.11, h > 200 ? 260 : 216, h * 0.78, Math.max(4, Math.min(8, h * 0.035)));
      c.fillStyle = race.color;
      c.fillRect(W - 10, y, 10, h);
    });
    // One block per day, whatever its number of races.
    for (let from = 0; from < count;) {
      let to = from;
      while (races[to + 1]?.day === races[from].day) to++;
      const y = start + from * (h + gap),
        height = (to - from + 1) * h + (to - from) * gap,
        middle = y + height / 2,
        scale = Math.min(1.15, h / 150);
      c.fillStyle = PANEL;
      paint.shape([
        [0, y],
        [left + SLANT - 10, y],
        [left - SLANT - 10, y + height],
        [0, y + height]
      ]);
      c.fill();
      c.fillStyle = fill;
      c.fillRect(0, y, 12, height);
      text(races[from].weekday, 76, middle - 24 * scale, face(800, 42 * scale), tint, 'center');
      text(races[from].day, 76, middle + 58 * scale, face(900, 96 * scale), '#fff', 'center');
      from = to + 1;
    }
  }
  if (left)
    text(`+ ${left} autre${left > 1 ? 's' : ''} course${left > 1 ? 's' : ''} sur le site`, W / 2, H - 126, face(800, 36), tint, 'center');
  if (logo) paint.contain(logo, M, H - 106, 60, 60);
  text(look.address, logo ? M + 78 : M, H - 62, paint.fit(look.address, 800, 40, W - M * 2 - 78));
  const photos = [...new Set(races.map(race => PHOTO_CREDITS[race.facts.photo]).filter(Boolean))];
  paint.credits(
    [
      ...(races.some(race => race.facts.outline && !race.badge) ? ['Tracés : © contributeurs OpenStreetMap'] : []),
      ...photos.map((author, index) => (index ? author : `Photos : ${author}`))
    ],
    M,
    16
  );
  return paint.canvas;
}
