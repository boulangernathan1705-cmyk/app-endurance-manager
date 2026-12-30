// Story 9:16 (1080x1920) and transparent OBS 16:9 sidebar (1920x1080) formats for the weekly share picture (Nathan 2026-12-30).
// Neither shows an event count in the header; both keep categories only (no duration), same-day rails, and stream/start icons.
import {accentLook} from '../../shared/accent.ts';
import {OUTLINE_FRAME} from '../../shared/circuit-outlines.ts';
import {dotted} from './share-card.ts';
import {SOFT, STREAM_TEXT, dark, face, loadFace, picture, simColor, type ShareLook} from './share-paint.ts';
import {
  drawCategories,
  drawWeek,
  groupWeekEntries,
  prepareWeekRaces,
  spacedText,
  weekCredits,
  type PreparedWeekRace,
  type WeekEntry,
  type WeekFormat
} from './share-week.ts';

const LINE = '#2b3538',
  SURFACE = '#111617',
  SURFACE_RAISED = '#161c1e',
  MUTED = '#9aa6aa';

const weekday = new Intl.DateTimeFormat('fr-FR', {timeZone: 'Europe/Paris', weekday: 'short'});
const dayNumber = new Intl.DateTimeFormat('fr-FR', {timeZone: 'Europe/Paris', day: 'numeric'});

function createSizedPainter(width: number, height: number, fill?: string) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const c = canvas.getContext('2d')!;
  c.imageSmoothingQuality = 'high';
  if (fill) {
    c.fillStyle = fill;
    c.fillRect(0, 0, width, height);
  }
  const measure = (value: string, font: string) => {
    c.font = font;
    return c.measureText(value).width;
  };
  return {
    canvas,
    c,
    measure,
    text(value: string, x: number, y: number, font: string, color = '#fff', align: CanvasTextAlign = 'left') {
      c.font = font;
      c.fillStyle = color;
      c.textAlign = align;
      c.fillText(value, x, y);
      return c.measureText(value).width;
    },
    fit(value: string, weight: number, size: number, maxWidth: number) {
      while (size > 16 && measure(value, face(weight, size)) > maxWidth) size -= 2;
      return face(weight, size);
    },
    shape(points: [number, number][]) {
      c.beginPath();
      for (const [x, y] of points) c.lineTo(x, y);
      c.closePath();
    },
    shade([x0, y0, x1, y1]: number[], stops: [number, string][], [x, y, w, h]: number[]) {
      const fade = c.createLinearGradient(x0, y0, x1, y1);
      for (const [at, color] of stops) fade.addColorStop(at, color);
      c.fillStyle = fade;
      c.fillRect(x, y, w, h);
    },
    cover(img: HTMLImageElement, x: number, y: number, w: number, h: number, focus = 0.4) {
      const scale = Math.max(w / img.width, h / img.height),
        sw = w / scale,
        sh = h / scale;
      c.drawImage(img, (img.width - sw) / 2, (img.height - sh) * focus, sw, sh, x, y, w, h);
    },
    contain(img: HTMLImageElement, x: number, y: number, w: number, h: number) {
      const scale = Math.min(w / img.width, h / img.height);
      c.drawImage(img, x + (w - img.width * scale) / 2, y + (h - img.height * scale) / 2, img.width * scale, img.height * scale);
    },
    tinted(
      photo: HTMLImageElement | null,
      color: string,
      [x, y, w, h]: number[],
      {night = false, slant = 22, line = 7}: {night?: boolean; slant?: number; line?: number} = {}
    ) {
      c.save();
      this.shape([
        [x, y],
        [x + w, y],
        [x + w - slant, y + h],
        [x, y + h]
      ]);
      c.clip();
      if (photo && night) {
        const sw = Math.min(430, ((photo.height / 1.5) * w) / h),
          sh = (sw * h) / w;
        c.drawImage(photo, (photo.width - sw) * 0.84, (photo.height - sh) * 0.22, sw, sh, x, y, w, h);
      } else if (photo) {
        this.cover(photo, x, y, w, h);
      } else {
        c.fillStyle = '#7d7d7d';
        c.fillRect(x, y, w, h);
      }
      c.globalCompositeOperation = 'multiply';
      c.fillStyle = '#b4b4b4';
      c.fillRect(x, y, w, h);
      c.globalCompositeOperation = 'color';
      c.fillStyle = color;
      c.fillRect(x, y, w, h);
      c.globalCompositeOperation = 'source-over';
      c.translate(x + w * 0.46, y + h * 0.46);
      c.scale(w, h);
      const shadow = c.createRadialGradient(0, 0, 0, 0, 0, 0.75);
      shadow.addColorStop(0, dark(0.08));
      shadow.addColorStop(1, dark(0.76));
      c.fillStyle = shadow;
      c.fillRect(-1, -1, 2, 2);
      c.restore();
      c.fillStyle = color;
      this.shape([
        [x + w, y],
        [x + w + line, y],
        [x + w + line - slant, y + h],
        [x + w - slant, y + h]
      ]);
      c.fill();
    },
    logo(img: HTMLImageElement, x: number, y: number, w: number, h: number) {
      c.save();
      c.shadowColor = dark(0.65);
      c.shadowBlur = 22;
      c.shadowOffsetY = 10;
      this.contain(img, x, y, w, h);
      c.restore();
    },
    track(linePath: string, finishPath: string, x: number, y: number, w: number, h: number, strokeW: number) {
      const scale = Math.min(w / OUTLINE_FRAME.width, h / OUTLINE_FRAME.height),
        path = new Path2D(linePath);
      c.save();
      c.translate(x + (w - OUTLINE_FRAME.width * scale) / 2, y + (h - OUTLINE_FRAME.height * scale) / 2);
      c.scale(scale, scale);
      c.lineJoin = 'round';
      c.lineWidth = (strokeW * 2.1) / scale;
      c.strokeStyle = dark(0.55);
      c.stroke(path);
      c.lineWidth = strokeW / scale;
      c.strokeStyle = '#fff';
      c.stroke(path);
      c.lineCap = 'round';
      c.stroke(new Path2D(finishPath));
      c.restore();
    },
    flag(flag: HTMLImageElement | null, x: number, y: number, size: number) {
      if (!flag) return 0;
      const fh = size * 0.7;
      c.save();
      c.beginPath();
      c.roundRect(x, y - fh, fh * 1.5, fh, fh * 0.1);
      c.clip();
      c.drawImage(flag, x, y - fh, fh * 1.5, fh);
      c.restore();
      return size * 1.35;
    },
    chequer(x: number, y: number, size: number) {
      c.fillStyle = '#fff';
      c.fillRect(x + size * 0.07, y + size * 0.04, size * 0.08, size * 0.92);
      for (let row = 0; row < 4; row++) {
        for (let col = row % 2; col < 5; col += 2) {
          c.fillRect(x + size * (0.17 + col * 0.158), y + size * (0.08 + row * 0.146), size * 0.16, size * 0.148);
        }
      }
    },
    wrap(value: string, maxW: number, maxH: number, size: number, line = 0.9) {
      const words = value.split(/\s+/),
        alone = (maxW / measure(value, face(900, 100))) * 100;
      for (; ; size -= 2) {
        const font = face(900, size),
          lines: string[] = [];
        for (const word of words) {
          const longer = lines.length ? `${lines.at(-1)} ${word}` : word;
          if (lines.length && measure(longer, font) <= maxW) lines[lines.length - 1] = longer;
          else lines.push(word);
        }
        if (size <= 18 || (lines.length * size * line <= maxH && lines.every(one => measure(one, font) <= maxW))) {
          if (lines.length > 1 && alone >= size * 0.66) return {lines: [value], size: alone, height: alone * line};
          return {lines, size, height: lines.length * size * line};
        }
      }
    },
    words(block: {lines: string[]; size: number; height: number}, x: number, y: number) {
      const step = block.height / block.lines.length;
      block.lines.forEach((line, idx) => this.text(line, x, y + step * (idx + 0.5) + block.size * 0.35, face(900, block.size)));
    },
    run(parts: {text: string; color?: string; scale?: number}[], x: number, y: number, size: number, maxW: number) {
      const space = 0.2,
        wide = (at: number) =>
          parts.reduce((sum, {text, scale = 1}) => sum + (text === '→' ? at * 0.62 : measure(text, face(900, at * scale))), 0) +
          (parts.length - 1) * at * space;
      while (size > 16 && wide(size) > maxW) size -= 2;
      let at = x;
      for (const {text, color = '#fff', scale = 1} of parts) {
        if (text === '→') {
          const aw = size * 0.62,
            head = size * 0.16;
          c.strokeStyle = color;
          c.lineWidth = size * 0.07;
          c.lineJoin = 'round';
          c.beginPath();
          c.moveTo(at, y);
          c.lineTo(at + aw - c.lineWidth, y);
          c.moveTo(at + aw - head - c.lineWidth, y - head);
          c.lineTo(at + aw - c.lineWidth, y);
          c.lineTo(at + aw - head - c.lineWidth, y + head);
          c.stroke();
          at += aw;
        } else {
          at += this.text(text, at, y + size * scale * 0.35, face(900, size * scale), color);
        }
        at += size * space;
      }
    }
  };
}

function drawSimDots(c: CanvasRenderingContext2D, races: PreparedWeekRace[], rightX: number, y: number) {
  const sims = [...new Set(races.map(race => race.facts.sim))].slice(0, 5);
  const w = 18,
    gap = 6,
    total = sims.length * w + Math.max(0, sims.length - 1) * gap;
  let x = rightX - total;
  for (const sim of sims) {
    c.fillStyle = simColor(sim);
    c.beginPath();
    c.roundRect(x, y, w, 7, 2);
    c.fill();
    x += w + gap;
  }
}

function drawRaceHours(
  paint: ReturnType<typeof createSizedPainter>,
  race: PreparedWeekRace,
  iconX: number,
  rightX: number,
  middle: number,
  cardH: number,
  maxFont: number
) {
  const {streams, facts, platforms} = race,
    starts = facts.starts.flatMap(row => row.times),
    hours: ReturnType<typeof dotted>[] = streams.map(({from, to}) =>
      (from && to ? [from, '→', to] : [from || `jusqu’à ${to}`]).map(part => ({text: part, color: STREAM_TEXT}))
    );
  if (facts.streams.length > 2) hours[1].push({text: `+${facts.streams.length - 2}`, color: SOFT});
  if (facts.pending) hours.push([{text: 'à venir', color: SOFT}]);
  else if (starts.length) hours.push(dotted(starts));
  const line = Math.min(cardH / (Math.max(2, hours.length) + 0.35), maxFont * 1.48),
    high = Math.min(line * 0.84, maxFont),
    icon = Math.round(high * 0.82);
  hours.forEach((times, idx) => {
    const ay = middle + (idx - (hours.length - 1) / 2) * line;
    if (idx >= streams.length) paint.chequer(iconX, ay - icon / 2, icon);
    else if (platforms[idx]) paint.contain(platforms[idx], iconX, ay - icon / 2, icon, icon);
    paint.run(times, iconX + icon + 12, ay, high, rightX - (iconX + icon + 12));
  });
}

function drawCreditsRight(
  paint: ReturnType<typeof createSizedPainter>,
  parts: string[],
  rightX: number,
  bottomY: number,
  size: number,
  maxWidth: number
) {
  const lines: string[] = [];
  for (const part of parts) {
    const line = lines.length ? `${lines.at(-1)} · ${part}` : part;
    if (lines.length && paint.measure(line, face(700, size)) <= maxWidth) lines[lines.length - 1] = line;
    else lines.push(part);
  }
  lines.forEach((line, index) => {
    paint.text(line, rightX, bottomY - (lines.length - 1 - index) * (size + 3), paint.fit(line, 700, size, maxWidth), MUTED, 'right');
  });
}

// Story 9:16 (1080x1920): Instagram/TikTok safe top (176 px) and bottom (220 px) zones, no event count in header (Nathan 2026-12-30).
export async function drawWeekStory(entries: WeekEntry[], dates: string, look: ShareLook): Promise<HTMLCanvasElement> {
  const W = 1080,
    H = 1920,
    paint = createSizedPainter(W, H, '#07090a'),
    {c} = paint,
    accent = accentLook(look.accent || '#52d3d8');
  const [banner, logo, pattern, {left, mark, races}] = await Promise.all([
    picture(look.bannerUrl),
    picture(look.logoUrl),
    picture('/images/tech-pattern.svg'),
    prepareWeekRaces(entries, look),
    loadFace()
  ]);

  for (const [gx, gy, r, alpha] of [
    [120, 420, 820, 0.14],
    [W, 1680, 800, 0.1]
  ]) {
    const glow = c.createRadialGradient(gx, gy, 0, gx, gy, r);
    glow.addColorStop(0, accent.fill);
    glow.addColorStop(1, `${accent.fill}00`);
    c.globalAlpha = alpha;
    c.fillStyle = glow;
    c.fillRect(0, 0, W, H);
  }
  c.globalAlpha = 0.14;
  if (pattern) for (const y of [0, 720, 1440]) c.drawImage(pattern, 0, y, W, 720);
  c.globalAlpha = 1;

  // Banner inside safe zone (y = 176..424)
  const BANNER_Y = 176,
    BANNER_H = 248;
  if (banner) {
    paint.cover(banner, 0, BANNER_Y, W, BANNER_H, (look.bannerFocus ?? 31) / 100);
    paint.shade(
      [0, BANNER_Y, 0, BANNER_Y + 60],
      [
        [0, 'rgba(7,9,10,.72)'],
        [1, 'rgba(7,9,10,0)']
      ],
      [0, BANNER_Y, W, 60]
    );
    paint.shade(
      [0, BANNER_Y + BANNER_H - 60, 0, BANNER_Y + BANNER_H],
      [
        [0, 'rgba(7,9,10,0)'],
        [1, 'rgba(7,9,10,.55)']
      ],
      [0, BANNER_Y + BANNER_H - 60, W, 60]
    );
  } else {
    c.fillStyle = SURFACE;
    c.fillRect(0, BANNER_Y, W, BANNER_H);
    paint.shade(
      [0, BANNER_Y, W, BANNER_Y + BANNER_H],
      [
        [0, `${accent.fill}44`],
        [0.65, `${accent.fill}14`],
        [1, 'rgba(7,9,10,0)']
      ],
      [0, BANNER_Y, W, BANNER_H]
    );
    for (const [sx, sw, alpha] of [
      [840, 86, 0.85],
      [956, 30, 0.5],
      [1014, 12, 0.3]
    ]) {
      c.globalAlpha = alpha;
      c.fillStyle = accent.fill;
      paint.shape([
        [sx, BANNER_Y],
        [sx + sw, BANNER_Y],
        [sx + sw - 120, BANNER_Y + BANNER_H],
        [sx - 120, BANNER_Y + BANNER_H]
      ]);
      c.fill();
    }
    c.globalAlpha = 1;
    if (logo) paint.contain(logo, 40, BANNER_Y + 28, 192, 192);
    const lx = logo ? 264 : 40,
      name = look.name.toUpperCase();
    paint.text(name, lx, BANNER_Y + 158, paint.fit(name, 900, 110, 730 - lx));
  }
  c.fillStyle = accent.fill;
  c.fillRect(0, BANNER_Y + BANNER_H - 6, W, 6);

  // Header without event count (Nathan 2026-12-30)
  const HX = 36,
    HW = 1008,
    HY = BANNER_Y + BANNER_H + 34;
  c.fillStyle = accent.fill;
  c.fillRect(HX, HY, 6, 110);
  spacedText(c, 'PROGRAMME DE LA SEMAINE', HX + 24, HY + 30, face(700, 26), MUTED, 3.6);
  paint.text(dates.toUpperCase(), HX + 24, HY + 98, paint.fit(dates.toUpperCase(), 900, 72, 740), '#fff');
  drawSimDots(c, races, HX + HW, HY + 56);
  spacedText(c, 'HEURE DE PARIS', HX + HW, HY + 92, face(700, 20), MUTED, 1.5, 'right');

  c.fillStyle = LINE;
  c.fillRect(HX, HY + 132, HW, 1.5);

  if (races.length) {
    const TOP = HY + 156,
      BOTTOM = 1608 - (left ? 38 : 0),
      groups = groupWeekEntries(races),
      innerGap = 10,
      groupGap = races.length > 5 ? 16 : 24,
      totalGaps =
        Math.max(0, groups.length - 1) * groupGap + groups.reduce((sum, group) => sum + Math.max(0, group.items.length - 1) * innerGap, 0),
      h = Math.min(268, (BOTTOM - TOP - totalGaps) / races.length),
      scale = Math.min(1, h / 185);
    let cursorY = TOP + (BOTTOM - TOP - (h * races.length + totalGaps)) / 2;

    const RAIL_W = 100,
      RAIL_GAP = 10,
      CARD_X = HX + RAIL_W + RAIL_GAP,
      CARD_W = HW - RAIL_W - RAIL_GAP,
      PHOTO_X = CARD_X + 6,
      PHOTO_W = 204,
      SLANT = 24,
      HOURS_TOP = 766,
      HOURS_BOT = HOURS_TOP - SLANT;

    for (const group of groups) {
      const groupTop = cursorY,
        groupH = group.items.length * h + Math.max(0, group.items.length - 1) * innerGap,
        grouped = group.items.length > 1,
        firstAt = group.items[0].at;

      c.save();
      c.fillStyle = SURFACE;
      c.beginPath();
      c.roundRect(HX, groupTop, RAIL_W, groupH, 12);
      c.fill();
      c.strokeStyle = grouped ? accent.fill : LINE;
      c.globalAlpha = grouped ? 0.65 : 1;
      c.lineWidth = 1.5;
      c.stroke();
      c.globalAlpha = 1;
      c.fillStyle = accent.fill;
      c.beginPath();
      c.roundRect(HX, groupTop, 5, groupH, [12, 0, 0, 12]);
      c.fill();
      c.restore();

      const rcx = HX + 5 + (RAIL_W - 5) / 2,
        gm = groupTop + groupH / 2,
        wkSz = Math.round(22 + 8 * scale),
        dnSz = Math.round(48 + 20 * scale);
      paint.text(
        weekday.format(firstAt).replace('.', '').toUpperCase(),
        rcx,
        gm - dnSz * 0.22 - (grouped ? 6 : 0),
        face(800, wkSz),
        accent.text,
        'center'
      );
      paint.text(dayNumber.format(firstAt), rcx, gm + dnSz * 0.56 - (grouped ? 6 : 0), face(900, dnSz), '#fff', 'center');
      if (grouped) spacedText(c, `${group.items.length} COURSES`, rcx, groupTop + groupH - 14, face(800, 16), MUTED, 0.7, 'center');

      group.items.forEach((race, idx) => {
        const {facts, photo, night, flag, badge, marks} = race,
          y = groupTop + idx * (h + innerGap),
          mid = y + h / 2,
          color = simColor(facts.sim);

        if (grouped) {
          c.save();
          c.fillStyle = accent.fill;
          c.globalAlpha = 0.55;
          c.fillRect(HX + RAIL_W, mid - 1, RAIL_GAP, 2);
          c.restore();
        }
        c.save();
        c.beginPath();
        c.roundRect(CARD_X, y, CARD_W, h, 14);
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
        paint.tinted(photo, color, [PHOTO_X, y, PHOTO_W, h], {night, slant: SLANT, line: 7});
        c.fillStyle = '#090c0e';
        paint.shape([
          [HOURS_TOP, y],
          [HX + HW, y],
          [HX + HW, y + h],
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
        c.roundRect(CARD_X + 0.75, y + 0.75, CARD_W - 1.5, h - 1.5, 13.25);
        c.stroke();

        const ex = PHOTO_X + PHOTO_W / 2 - 2;
        if (badge) {
          const s = Math.min(h * 0.8, 180);
          paint.logo(badge, ex - s / 2, mid - s / 2, s, s);
        } else if (facts.outline) {
          const w = Math.min(h * 1.1, 156);
          paint.track(facts.outline, facts.finish, ex - w / 2, mid - w * 0.3, w, w * 0.6, 4.5);
        } else if (facts.sim === 'stream' && mark) {
          const s = Math.min(h * 0.5, 92);
          paint.logo(mark, ex - s / 2, mid - s / 2, s, s);
        }

        const tx = PHOTO_X + PHOTO_W + 20,
          tw = HOURS_BOT - 14 - tx,
          showCats = h >= 102 && facts.categories.length > 0,
          small = Math.round(25 + 8 * scale),
          catH = showCats ? Math.round(28 + 6 * scale) : 0,
          name = paint.wrap(facts.name.toUpperCase(), tw, h * (facts.circuit ? 0.44 : 0.62), Math.round(36 + 18 * scale), 0.9),
          bh = name.height + (facts.circuit ? small * 1.18 : 0) + (showCats ? catH + 12 : 0);
        let cy = mid - bh / 2;
        paint.words(name, tx, cy);
        cy += name.height;
        if (facts.circuit) {
          const base = cy + small * 0.98,
            fw = paint.flag(flag, tx, base, small);
          paint.text(facts.circuit, tx + fw, base, paint.fit(facts.circuit, 700, small, tw - fw), '#d5dde0');
          cy = base + 12;
        }
        if (showCats) drawCategories(paint, facts.categories, marks, tx, cy, tw, catH);
        drawRaceHours(paint, race, HOURS_TOP + 18, HX + HW - 16, mid, h, 48);
      });
      cursorY += groupH + groupGap;
    }
  }

  if (left) {
    paint.text(
      `+ ${left} autre${left > 1 ? 's' : ''} course${left > 1 ? 's' : ''} sur le site`,
      W / 2,
      1620,
      face(800, 30),
      accent.text,
      'center'
    );
  }

  // Footer above Instagram reply bar (bottom 220 px stay clear)
  c.fillStyle = LINE;
  c.fillRect(HX, 1638, HW, 1.5);
  c.fillStyle = accent.fill;
  paint.shape([
    [HX + 8, 1664],
    [HX + 18, 1664],
    [HX + 9, 1692],
    [HX - 1, 1692]
  ]);
  c.fill();
  paint.text(look.address, HX + 30, 1690, paint.fit(look.address, 900, 34, 460), '#eef3f2');
  drawCreditsRight(paint, weekCredits(races), HX + HW, 1688, 16, 510);
  return paint.canvas;
}

// Transparent OBS 16:9 sidebar overlay (1920x1080): true alpha background, translucent panel on right, no event count in header.
export async function drawWeekObs(entries: WeekEntry[], dates: string, look: ShareLook): Promise<HTMLCanvasElement> {
  const paint = createSizedPainter(1920, 1080),
    {c} = paint,
    accent = accentLook(look.accent || '#52d3d8');
  const [{left, mark, races}] = await Promise.all([prepareWeekRaces(entries, look), loadFace()]);

  const PX = 1044,
    PY = 48,
    PW = 828,
    PH = 984;

  // Translucent floating panel; everything outside stays fully transparent (alpha = 0)
  c.fillStyle = 'rgba(7,9,10,.86)';
  c.strokeStyle = LINE;
  c.lineWidth = 2;
  c.beginPath();
  c.roundRect(PX, PY, PW, PH, 16);
  c.fill();
  c.stroke();
  c.fillStyle = accent.fill;
  c.beginPath();
  c.roundRect(PX, PY, 6, PH, [16, 0, 0, 16]);
  c.fill();

  // Header without event count
  spacedText(c, 'PROGRAMME DE LA SEMAINE', PX + 30, PY + 46, face(700, 22), MUTED, 3);
  paint.text(dates.toUpperCase(), PX + 30, PY + 100, paint.fit(dates.toUpperCase(), 900, 52, 540), '#fff');
  drawSimDots(c, races, PX + PW - 28, PY + 62);
  spacedText(c, 'HEURE DE PARIS', PX + PW - 28, PY + 98, face(700, 17), MUTED, 1.4, 'right');
  c.fillStyle = LINE;
  c.fillRect(PX + 28, PY + 122, PW - 56, 1.5);

  if (races.length) {
    const groups = groupWeekEntries(races),
      listTop = PY + 140,
      listBot = PY + PH - 62 - (left ? 28 : 0),
      innerGap = 6,
      groupGap = races.length > 6 ? 10 : 14,
      totalGaps =
        Math.max(0, groups.length - 1) * groupGap + groups.reduce((sum, group) => sum + Math.max(0, group.items.length - 1) * innerGap, 0),
      rh = Math.min(132, (listBot - listTop - totalGaps) / races.length),
      scale = Math.min(1, rh / 118);
    let cursorY = listTop + (listBot - listTop - (rh * races.length + totalGaps)) / 2;

    const RX = PX + 26,
      RAIL_W = 74,
      RAIL_GAP = 8,
      CARD_X = RX + RAIL_W + RAIL_GAP,
      CARD_W = PW - 52 - RAIL_W - RAIL_GAP,
      PHOTO_X = CARD_X + 5,
      PHOTO_W = 126,
      SLANT = 16,
      HOURS_X = CARD_X + CARD_W - 224;

    for (const group of groups) {
      const groupTop = cursorY,
        groupH = group.items.length * rh + Math.max(0, group.items.length - 1) * innerGap,
        grouped = group.items.length > 1,
        firstAt = group.items[0].at;

      c.save();
      c.fillStyle = 'rgba(17,22,23,.92)';
      c.beginPath();
      c.roundRect(RX, groupTop, RAIL_W, groupH, 10);
      c.fill();
      c.strokeStyle = grouped ? accent.fill : LINE;
      c.globalAlpha = grouped ? 0.65 : 1;
      c.lineWidth = 1.5;
      c.stroke();
      c.globalAlpha = 1;
      c.fillStyle = accent.fill;
      c.beginPath();
      c.roundRect(RX, groupTop, 4, groupH, [10, 0, 0, 10]);
      c.fill();
      c.restore();

      const rcx = RX + 4 + (RAIL_W - 4) / 2,
        gm = groupTop + groupH / 2,
        wkSz = Math.round(16 + 4 * scale),
        dnSz = Math.round(28 + 10 * scale);
      paint.text(
        weekday.format(firstAt).replace('.', '').toUpperCase(),
        rcx,
        gm - dnSz * 0.22 - (grouped ? 4 : 0),
        face(800, wkSz),
        accent.text,
        'center'
      );
      paint.text(dayNumber.format(firstAt), rcx, gm + dnSz * 0.56 - (grouped ? 4 : 0), face(900, dnSz), '#fff', 'center');
      if (grouped && groupH >= 150) {
        spacedText(c, `${group.items.length}`, rcx, groupTop + groupH - 10, face(800, 14), MUTED, 0.5, 'center');
      }

      group.items.forEach((race, idx) => {
        const {facts, photo, night, flag, badge, marks} = race,
          y = groupTop + idx * (rh + innerGap),
          mid = y + rh / 2,
          col = simColor(facts.sim);

        if (grouped) {
          c.save();
          c.fillStyle = accent.fill;
          c.globalAlpha = 0.55;
          c.fillRect(RX + RAIL_W, mid - 1, RAIL_GAP, 2);
          c.restore();
        }
        c.save();
        c.beginPath();
        c.roundRect(CARD_X, y, CARD_W, rh, 10);
        c.clip();
        c.fillStyle = 'rgba(22,28,30,.9)';
        c.fillRect(CARD_X, y, CARD_W, rh);
        paint.tinted(photo, col, [PHOTO_X, y, PHOTO_W, rh], {night, slant: SLANT, line: 5});
        c.fillStyle = 'rgba(9,12,14,.92)';
        paint.shape([
          [HOURS_X, y],
          [CARD_X + CARD_W, y],
          [CARD_X + CARD_W, y + rh],
          [HOURS_X - SLANT, y + rh]
        ]);
        c.fill();
        c.strokeStyle = LINE;
        c.lineWidth = 1.2;
        c.beginPath();
        c.moveTo(HOURS_X, y);
        c.lineTo(HOURS_X - SLANT, y + rh);
        c.stroke();
        c.fillStyle = col;
        c.fillRect(CARD_X, y, 5, rh);
        c.restore();

        c.strokeStyle = LINE;
        c.lineWidth = 1.2;
        c.beginPath();
        c.roundRect(CARD_X + 0.6, y + 0.6, CARD_W - 1.2, rh - 1.2, 9.4);
        c.stroke();

        const ex = PHOTO_X + PHOTO_W / 2 - 2;
        if (badge) {
          const s = Math.min(rh * 0.78, 86);
          paint.logo(badge, ex - s / 2, mid - s / 2, s, s);
        } else if (facts.outline) {
          const w = Math.min(rh * 1.0, 96);
          paint.track(facts.outline, facts.finish, ex - w / 2, mid - w * 0.3, w, w * 0.6, 3.2);
        } else if (facts.sim === 'stream' && mark) {
          const s = Math.min(rh * 0.48, 48);
          paint.logo(mark, ex - s / 2, mid - s / 2, s, s);
        }

        const tx = PHOTO_X + PHOTO_W + 14,
          tw = HOURS_X - SLANT - 10 - tx,
          showCats = rh >= 102 && facts.categories.length > 0,
          small = Math.round(18 + 3 * scale),
          catH = showCats ? 22 : 0,
          name = paint.wrap(facts.name.toUpperCase(), tw, rh * (facts.circuit ? 0.45 : 0.65), Math.round(22 + 6 * scale), 0.92),
          bh = name.height + (facts.circuit ? small * 1.15 : 0) + (showCats ? catH + 6 : 0);
        let cy = mid - bh / 2;
        paint.words(name, tx, cy);
        cy += name.height;
        if (facts.circuit) {
          const base = cy + small * 0.95,
            fw = paint.flag(flag, tx, base, small);
          paint.text(facts.circuit, tx + fw, base, paint.fit(facts.circuit, 700, small, tw - fw), '#d5dde0');
          cy = base + 6;
        }
        if (showCats) drawCategories(paint, facts.categories, marks, tx, cy, tw, catH);
        drawRaceHours(paint, race, HOURS_X + 12, CARD_X + CARD_W - 12, mid, rh, 30);
      });
      cursorY += groupH + groupGap;
    }
  }

  if (left) {
    paint.text(
      `+ ${left} autre${left > 1 ? 's' : ''} course${left > 1 ? 's' : ''} sur le site`,
      PX + PW / 2,
      PY + PH - 66,
      face(800, 22),
      accent.text,
      'center'
    );
  }

  c.fillStyle = LINE;
  c.fillRect(PX + 28, PY + PH - 52, PW - 56, 1.5);
  c.fillStyle = accent.fill;
  paint.shape([
    [PX + 34, PY + PH - 36],
    [PX + 41, PY + PH - 36],
    [PX + 35, PY + PH - 16],
    [PX + 28, PY + PH - 16]
  ]);
  c.fill();
  paint.text(look.address, PX + 49, PY + PH - 19, paint.fit(look.address, 900, 24, 350), '#eef3f2');
  drawCreditsRight(paint, weekCredits(races), PX + PW - 28, PY + PH - 20, 14, 380);
  return paint.canvas;
}

export function drawWeekFormat(format: WeekFormat, entries: WeekEntry[], dates: string, look: ShareLook): Promise<HTMLCanvasElement> {
  if (format === 'story') return drawWeekStory(entries, dates, look);
  if (format === 'obs') return drawWeekObs(entries, dates, look);
  return drawWeek(entries, dates, look);
}
