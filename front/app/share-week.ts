// The picture of a week to share: Paddock EM layout (Nathan 2026-12-30). Consecutive races on the same Paris day share one
// date rail; each card shows its categories (no duration), the mark of the stream before its hours and the flag before the starts
// (no column: Nathan, the same day). Never when a race ends, a pilot, a crew, a number of entries or a password.
import {accentLook} from '../../shared/accent.ts';
import {PHOTO_CREDITS} from '../../shared/photo-credits.ts';
import type {Row} from '../types.ts';
import {cardFacts, cardPictures, dotted, streamPicture} from './share-card.ts';
import {CARD, HEAD, SOFT, STREAM_TEXT, face, loadFace, painter, picture, simColor, type ShareLook} from './share-paint.ts';

// One race on one day, with its starts of that day.
export interface WeekEntry {
  race: Row;
  at: number;
  badgeUrl?: string;
}

export type WeekFormat = 'post' | 'story' | 'obs';

export const WEEK_FORMATS: Record<WeekFormat, {width: number; height: number; label: string; suffix: string}> = {
  post: {width: 1080, height: 1350, label: 'Publication 4:5', suffix: ''},
  story: {width: 1080, height: 1920, label: 'Story 9:16', suffix: '-story'},
  obs: {width: 1920, height: 1080, label: 'OBS 16:9', suffix: '-obs'}
};

const {width: W, height: H} = CARD,
  X = 32,
  WIDTH = 1016,
  RAIL_W = 98,
  RAIL_GAP = 10,
  CARD_X = X + RAIL_W + RAIL_GAP,
  CARD_W = WIDTH - RAIL_W - RAIL_GAP,
  PHOTO_X = CARD_X + 6,
  PHOTO_W = 204,
  SLANT = 22,
  HOURS_TOP = 774,
  HOURS_BOT = HOURS_TOP - SLANT,
  TOP = 424;
const MOST = 8;
const LINE = '#2b3538',
  SURFACE = '#111617',
  SURFACE_RAISED = '#161c1e',
  MUTED = '#9aa6aa';

const weekday = new Intl.DateTimeFormat('fr-FR', {timeZone: 'Europe/Paris', weekday: 'short'});
const dayNumber = new Intl.DateTimeFormat('fr-FR', {timeZone: 'Europe/Paris', day: 'numeric'});
const parisDay = new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit'});

export const shownEntries = (entries: WeekEntry[]) => ({shown: entries.slice(0, MOST), left: Math.max(0, entries.length - MOST)});

// Groups consecutive entries that fall on the same Paris calendar day.
export function groupWeekEntries<T extends {at: number}>(items: T[]): {dayKey: string; items: T[]}[] {
  const groups: {dayKey: string; items: T[]}[] = [];
  for (const item of items) {
    const dayKey = parisDay.format(item.at);
    const last = groups.at(-1);
    if (last?.dayKey === dayKey) last.items.push(item);
    else groups.push({dayKey, items: [item]});
  }
  return groups;
}

export async function prepareWeekRaces(entries: WeekEntry[], look: ShareLook) {
  const {shown, left} = shownEntries(entries);
  const [mark, races] = await Promise.all([
    streamPicture(look.streamUrl),
    Promise.all(
      shown.map(async ({race, at, badgeUrl}) => {
        const facts = cardFacts(race);
        const streams = facts.streams.slice(0, 2),
          [pictures, ...platforms] = await Promise.all([
            cardPictures(facts, badgeUrl),
            ...streams.map(stream => streamPicture(stream.url || look.streamUrl))
          ]);
        return {facts, at, streams, platforms, ...pictures};
      })
    )
  ]);
  return {shown, left, mark, races};
}

export type PreparedWeekRace = Awaited<ReturnType<typeof prepareWeekRaces>>['races'][number];

export function weekCredits(races: Pick<PreparedWeekRace, 'facts' | 'badge'>[]) {
  const photos = [...new Set(races.map(race => PHOTO_CREDITS[race.facts.photo]).filter(Boolean))];
  return [
    ...(races.some(race => race.facts.outline && !race.badge) ? ['Tracés : © contributeurs OpenStreetMap'] : []),
    ...photos.map((author, index) => (index ? author : `Photos : ${author}`))
  ];
}

export function spacedText(
  c: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  font: string,
  color: string,
  tracking = 2.5,
  align: CanvasTextAlign = 'left'
) {
  c.font = font;
  c.fillStyle = color;
  c.textAlign = 'left';
  const chars = [...value];
  const widths = chars.map(ch => c.measureText(ch).width);
  const total = widths.reduce((a, b) => a + b, 0) + Math.max(0, chars.length - 1) * tracking;
  let at = align === 'right' ? x - total : align === 'center' ? x - total / 2 : x;
  chars.forEach((ch, index) => {
    c.fillText(ch, at, y);
    at += widths[index] + tracking;
  });
}

// Paddock EM frame dedicated to the weekly picture (leaves share-paint.ts drawFrame untouched for single-race cards).
async function drawWeekFrame(paint: ReturnType<typeof painter>, look: ShareLook) {
  const {c, text} = paint,
    accent = accentLook(look.accent || '#52d3d8'),
    [banner, logo, pattern] = await Promise.all([
      picture(look.bannerUrl),
      picture(look.logoUrl),
      picture('/images/tech-pattern.svg'),
      loadFace()
    ]);
  for (const [gx, gy, radius, alpha] of [
    [120, 310, 720, 0.11],
    [W, H, 760, 0.08]
  ]) {
    const glow = c.createRadialGradient(gx, gy, 0, gx, gy, radius);
    glow.addColorStop(0, accent.fill);
    glow.addColorStop(1, `${accent.fill}00`);
    c.globalAlpha = alpha;
    c.fillStyle = glow;
    c.fillRect(0, 0, W, H);
  }
  c.globalAlpha = 0.16;
  if (pattern) for (const y of [0, 720]) c.drawImage(pattern, 0, y, W, 720);
  c.globalAlpha = 1;
  if (banner) {
    paint.cover(banner, 0, 0, W, HEAD, (look.bannerFocus ?? 31) / 100);
    paint.shade(
      [0, HEAD - 56, 0, HEAD],
      [
        [0, 'rgba(7,9,10,0)'],
        [1, 'rgba(7,9,10,.55)']
      ],
      [0, HEAD - 56, W, 56]
    );
  } else {
    c.fillStyle = SURFACE;
    c.fillRect(0, 0, W, HEAD);
    paint.shade(
      [0, 0, W, HEAD],
      [
        [0, `${accent.fill}44`],
        [0.65, `${accent.fill}14`],
        [1, 'rgba(7,9,10,0)']
      ],
      [0, 0, W, HEAD]
    );
    for (const [sx, sw, alpha] of [
      [840, 86, 0.85],
      [956, 30, 0.5],
      [1014, 12, 0.3]
    ]) {
      c.globalAlpha = alpha;
      c.fillStyle = accent.fill;
      paint.shape([
        [sx, 0],
        [sx + sw, 0],
        [sx + sw - 120, HEAD],
        [sx - 120, HEAD]
      ]);
      c.fill();
    }
    c.globalAlpha = 1;
    if (logo) paint.contain(logo, 40, 29, 194, 194);
    const lx = logo ? 264 : 40,
      name = look.name.toUpperCase();
    text(name, lx, 162, paint.fit(name, 900, 114, 730 - lx));
  }
  c.fillStyle = accent.fill;
  c.fillRect(0, HEAD - 6, W, 6);
  return accent;
}

// Draws category logos only (no race duration: Nathan 2026-12-30).
export function drawCategories(
  paint: Pick<ReturnType<typeof painter>, 'c' | 'text' | 'measure' | 'contain'>,
  categories: string[],
  marks: (HTMLImageElement | null)[],
  x: number,
  y: number,
  maxWidth: number,
  height: number
) {
  const {c, text, measure} = paint;
  let at = x;
  const labelFont = face(800, Math.round(height * 0.62));
  for (let i = 0; i < categories.length; i++) {
    const name = categories[i],
      mark = marks[i],
      label = mark ? ({'LMP2 ELMS': 'ELMS', 'LMP2 WEC': 'WEC'} as Record<string, string>)[name] || '' : name,
      w = mark ? Math.min(height * 1.9, (mark.width / mark.height) * height) : 0,
      labelW = label ? measure(label, labelFont) + (w ? 5 : 0) : 0,
      totalW = w + labelW + (!mark && label ? 10 : 0);
    if (at + totalW > x + maxWidth) break;
    if (mark) paint.contain(mark, at, y, w, height);
    if (label) {
      if (!mark) {
        c.fillStyle = 'rgba(255,255,255,.06)';
        c.beginPath();
        c.roundRect(at, y + 1, labelW + 10, height - 2, 4);
        c.fill();
        text(label, at + 5, y + height * 0.71, labelFont, SOFT);
      } else {
        text(label, at + w + 5, y + height * 0.72, labelFont, SOFT);
      }
    }
    at += totalW + 10;
  }
}

export async function drawWeek(entries: WeekEntry[], dates: string, look: ShareLook): Promise<HTMLCanvasElement> {
  const paint = painter(),
    {c, text} = paint;
  const [accent, {left, mark, races}] = await Promise.all([drawWeekFrame(paint, look), prepareWeekRaces(entries, look)]);

  // Timing-board header (y = 254..404)
  c.fillStyle = accent.fill;
  c.fillRect(X, HEAD + 30, 5, 102);
  spacedText(c, 'PROGRAMME DE LA SEMAINE', X + 20, HEAD + 54, face(700, 24), MUTED, 3.5);
  text(dates.toUpperCase(), X + 20, HEAD + 122, paint.fit(dates.toUpperCase(), 900, 74, 650), '#fff');

  const boxW = 278,
    boxH = 104,
    boxX = X + WIDTH - boxW,
    boxY = HEAD + 28;
  c.fillStyle = SURFACE;
  c.strokeStyle = LINE;
  c.lineWidth = 1.5;
  c.beginPath();
  c.roundRect(boxX, boxY, boxW, boxH, 10);
  c.fill();
  c.stroke();
  c.fillStyle = accent.fill;
  c.beginPath();
  c.roundRect(boxX, boxY, boxW, 3, [10, 10, 0, 0]);
  c.fill();
  text(`${entries.length} ÉPREUVE${entries.length > 1 ? 'S' : ''}`, boxX + 20, boxY + 46, face(900, 38), '#fff');
  let dx = boxX + 20;
  for (const sim of [...new Set(races.map(race => race.facts.sim))].slice(0, 5)) {
    c.fillStyle = simColor(sim);
    c.beginPath();
    c.roundRect(dx, boxY + 62, 18, 7, 2);
    c.fill();
    dx += 24;
  }
  spacedText(c, 'HEURE DE PARIS', boxX + boxW - 18, boxY + 74, face(700, 20), MUTED, 1.5, 'right');

  c.fillStyle = LINE;
  c.fillRect(X, 404, WIDTH, 1.5);

  if (races.length) {
    const groups = groupWeekEntries(races),
      innerGap = 8,
      groupGap = races.length > 6 ? 12 : 18,
      totalGaps =
        Math.max(0, groups.length - 1) * groupGap + groups.reduce((sum, group) => sum + Math.max(0, group.items.length - 1) * innerGap, 0),
      bottom = H - 94 - (left ? 40 : 0),
      room = bottom - TOP,
      h = Math.min(232, (room - totalGaps) / races.length),
      scale = Math.min(1, h / 160);
    let cursorY = TOP + (room - (h * races.length + totalGaps)) / 2;

    for (const group of groups) {
      const groupTop = cursorY,
        groupH = group.items.length * h + Math.max(0, group.items.length - 1) * innerGap,
        grouped = group.items.length > 1,
        firstAt = group.items[0].at;

      // Shared date rail (D3)
      c.save();
      c.fillStyle = SURFACE;
      c.beginPath();
      c.roundRect(X, groupTop, RAIL_W, groupH, 12);
      c.fill();
      c.strokeStyle = grouped ? accent.fill : LINE;
      c.globalAlpha = grouped ? 0.65 : 1;
      c.lineWidth = 1.5;
      c.stroke();
      c.globalAlpha = 1;
      c.fillStyle = accent.fill;
      c.beginPath();
      c.roundRect(X, groupTop, 5, groupH, [12, 0, 0, 12]);
      c.fill();
      c.restore();

      const railCx = X + 5 + (RAIL_W - 5) / 2,
        groupMid = groupTop + groupH / 2,
        wkSize = Math.round(20 + 8 * scale),
        numSize = Math.round(44 + 22 * scale);
      text(
        weekday.format(firstAt).replace('.', '').toUpperCase(),
        railCx,
        groupMid - numSize * 0.22 - (grouped ? 6 : 0),
        face(800, wkSize),
        accent.text,
        'center'
      );
      text(dayNumber.format(firstAt), railCx, groupMid + numSize * 0.56 - (grouped ? 6 : 0), face(900, numSize), '#fff', 'center');
      if (grouped) {
        spacedText(c, `${group.items.length} COURSES`, railCx, groupTop + groupH - 12, face(800, 16), MUTED, 0.7, 'center');
      }

      group.items.forEach(({facts, streams, platforms, photo, night, flag, badge, marks}, index) => {
        const y = groupTop + index * (h + innerGap),
          middle = y + h / 2,
          color = simColor(facts.sim);

        if (grouped) {
          c.save();
          c.fillStyle = accent.fill;
          c.globalAlpha = 0.55;
          c.fillRect(X + RAIL_W, middle - 1, RAIL_GAP, 2);
          c.restore();
        }

        c.save();
        c.beginPath();
        c.roundRect(CARD_X, y, CARD_W, h, 13);
        c.clip();
        paint.shade(
          [CARD_X, y, CARD_X + CARD_W * 0.72, y + h],
          [
            [0, SURFACE_RAISED],
            [1, SURFACE]
          ],
          [CARD_X, y, CARD_W, h]
        );
        c.fillStyle = 'rgba(255,255,255,.05)';
        c.fillRect(CARD_X, y, CARD_W, 1.5);

        paint.tinted(photo, color, [PHOTO_X, y, PHOTO_W, h], {night, slant: SLANT, left: 0, line: 7});

        c.fillStyle = '#090c0e';
        paint.shape([
          [HOURS_TOP, y],
          [X + WIDTH, y],
          [X + WIDTH, y + h],
          [HOURS_BOT, y + h]
        ]);
        c.fill();
        c.strokeStyle = LINE;
        c.lineWidth = 1.5;
        c.beginPath();
        c.moveTo(HOURS_TOP, y);
        c.lineTo(HOURS_BOT, y + h);
        c.stroke();

        c.fillStyle = color;
        c.fillRect(CARD_X, y, 6, h);
        c.restore();

        c.strokeStyle = LINE;
        c.lineWidth = 1.5;
        c.beginPath();
        c.roundRect(CARD_X + 0.75, y + 0.75, CARD_W - 1.5, h - 1.5, 12.25);
        c.stroke();

        const emblem = PHOTO_X + PHOTO_W / 2 - 2;
        if (badge) {
          const size = Math.min(h * 0.82, 174);
          paint.logo(badge, emblem - size / 2, middle - size / 2, size, size);
        } else if (facts.outline) {
          const w = Math.min(h * 1.15, 156);
          paint.track(facts.outline, facts.finish, emblem - w / 2, middle - w * 0.3, w, w * 0.6, 4.5);
        } else if (facts.sim === 'stream' && mark) {
          const size = Math.min(h * 0.52, 90);
          paint.logo(mark, emblem - size / 2, middle - size / 2, size, size);
        }

        const tx = PHOTO_X + PHOTO_W + 20,
          tw = HOURS_BOT - 14 - tx,
          showCats = h >= 102 && facts.categories.length > 0,
          small = Math.round(24 + 8 * scale),
          catH = showCats ? Math.round(24 + 6 * scale) : 0,
          titleMax = Math.round(34 + 18 * scale),
          name = paint.wrap(facts.name.toUpperCase(), tw, h * (facts.circuit ? 0.46 : 0.64), titleMax, 0.9),
          blockH = name.height + (facts.circuit ? small * 1.15 : 0) + (showCats ? catH + 10 : 0);
        let cy = middle - blockH / 2;
        paint.words(name, tx, cy);
        cy += name.height;
        if (facts.circuit) {
          const base = cy + small * 0.98,
            before = paint.flag(flag, tx, base, small);
          text(facts.circuit, tx + before, base, paint.fit(facts.circuit, 700, small, tw - before), '#d5dde0');
          cy = base + 10;
        }
        if (showCats) drawCategories(paint, facts.categories, marks, tx, cy, tw, catH);

        // A line for each stream, then one for the starts of the day.
        const starts = facts.starts.flatMap(row => row.times),
          hours: ReturnType<typeof dotted>[] = streams.map(({from, to}) =>
            (from && to ? [from, '→', to] : [from || `jusqu’à ${to}`]).map(part => ({text: part, color: STREAM_TEXT}))
          );
        // More than two streams: how many are left.
        if (facts.streams.length > 2) hours[1].push({text: `+${facts.streams.length - 2}`, color: SOFT});
        if (facts.pending) hours.push([{text: 'à venir', color: SOFT}]);
        else if (starts.length) hours.push(dotted(starts));
        const line = Math.min(h / (Math.max(2, hours.length) + 0.35), 68),
          high = Math.min(line * 0.84, 46),
          icon = Math.round(high * 0.82);
        hours.forEach((times, idx) => {
          const atY = middle + (idx - (hours.length - 1) / 2) * line,
            platform = platforms[idx],
            iconX = HOURS_TOP + 18,
            after = iconX + icon + 14;
          if (idx >= streams.length) paint.chequer(iconX, atY - icon / 2, icon);
          else if (platform) paint.contain(platform, iconX, atY - icon / 2, icon, icon);
          paint.run(times, after, atY, high, X + WIDTH - 16 - after);
        });
      });

      cursorY += groupH + groupGap;
    }
  }

  if (left) {
    text(
      `+ ${left} autre${left > 1 ? 's' : ''} course${left > 1 ? 's' : ''} sur le site`,
      W / 2,
      H - 88,
      face(800, 32),
      accent.text,
      'center'
    );
  }

  // Paddock EM footer
  const footTop = H - 72;
  c.fillStyle = LINE;
  c.fillRect(X, footTop, WIDTH, 1.5);
  c.fillStyle = accent.fill;
  paint.shape([
    [40, H - 48],
    [49, H - 48],
    [41, H - 22],
    [32, H - 22]
  ]);
  c.fill();
  text(look.address, 60, H - 25, paint.fit(look.address, 900, 32, 460), '#eef3f2');
  paint.credits(weekCredits(races), 36, 15, 510);
  return paint.canvas;
}
