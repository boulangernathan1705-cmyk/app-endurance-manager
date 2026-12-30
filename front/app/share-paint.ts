// What the shared pictures have in common (front/app/share-card.ts, front/app/share-week.ts): one format, one typeface, the
// banner and the address of the community, the photo of a circuit in the colour of its simulator, its track, a logo.
import {accentLook} from '../../shared/accent.ts';
import {OUTLINE_FRAME} from '../../shared/circuit-outlines.ts';
import {trackFlag} from '../../shared/circuit-flags.ts';

export const CARD = {width: 1080, height: 1350};
export const INK = '#07090a';
export const SOFT = '#c7d0d4';
const QUIET = '#9aa6aa';
const SIM_COLORS: Record<string, string> = {
  lmu: '#d8322c',
  iracing: '#2f6fd6',
  ams2: '#f08a24',
  ace: '#2fae5b',
  acrally: '#8b5cf6',
  stream: '#8f4bff'
};
// A stream, its hours: the violet of the site, readable on black.
export const STREAM_TEXT = '#b98cff';
export const simColor = (sim: string) => SIM_COLORS[sim] || QUIET;
export const face = (weight: number, size: number) => `${weight} ${size}px "Barlow Condensed", "Arial Narrow", Arial, sans-serif`;
export const dark = (alpha: number) => `rgba(7,9,10,${alpha})`;
export const loadFace = () => Promise.all([700, 800, 900].map(weight => document.fonts.load(face(weight, 40), 'Été')));

// null: no address, or a picture that does not load.
export const picture = (src?: string | null) =>
  new Promise<HTMLImageElement | null>(resolve => {
    if (!src) return resolve(null);
    const image = new Image();
    // A logo kept by Discord: the picture could not be saved without this.
    if (/^https?:/.test(src)) image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
export const circuitPhoto = (file: string) =>
  picture(file && `/images/endurance/${file.startsWith('iracing-') ? 'iracing-pano' : 'lmu'}/${file}.webp`);
// Without a circuit to show: the night track of the simulator, drawn for Time Attack.
export const nightPhoto = (sim: string) => picture(`/images/time-attack/${sim === 'stream' ? 'acrally' : sim}-time-attack.webp`);
// A mark of the site (front/app/stream-mark.ts), in a colour and at a size that every browser can draw.
export const markPicture = (svg: string, color: string) =>
  picture(
    `data:image/svg+xml,${encodeURIComponent(svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"').replaceAll('currentColor', color))}`
  );
export const flagPicture = (circuit: string) => {
  const flag = trackFlag(circuit);
  return flag && `data:image/svg+xml,${encodeURIComponent(flag.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'))}`;
};

// The community that shares: its banner on top, its colour, its address at the bottom.
export interface ShareLook {
  name: string;
  logoUrl: string;
  bannerUrl?: string | null;
  bannerFocus?: number;
  accent?: string | null;
  address: string;
  streamUrl?: string;
}
export const HEAD = 254;
export async function drawFrame(paint: ReturnType<typeof painter>, look: ShareLook) {
  const {c, text} = paint,
    {width: W, height: H} = CARD,
    accent = accentLook(look.accent || '#52d3d8'),
    [banner, logo, pattern] = await Promise.all([
      picture(look.bannerUrl),
      picture(look.logoUrl),
      picture('/images/tech-pattern.svg'),
      loadFace()
    ]);
  for (const [x, y, radius, alpha] of [
    [130, 300, 850, 0.16],
    [W, H, 850, 0.12]
  ]) {
    const glow = c.createRadialGradient(x, y, 0, x, y, radius);
    glow.addColorStop(0, accent.fill);
    glow.addColorStop(1, `${accent.fill}00`);
    c.globalAlpha = alpha;
    c.fillStyle = glow;
    c.fillRect(0, 0, W, H);
  }
  c.globalAlpha = 0.22;
  if (pattern) for (const y of [0, 720]) c.drawImage(pattern, 0, y, W, 720);
  c.globalAlpha = 1;
  if (banner) paint.cover(banner, 0, 0, W, HEAD, (look.bannerFocus ?? 31) / 100);
  else {
    // The logo and the name on the colour of the community, as the band of its site.
    c.fillStyle = accent.fill;
    c.globalAlpha = 0.3;
    c.fillRect(0, 0, W, HEAD);
    for (const [x, w, alpha] of [
      [850, 90, 0.9],
      [970, 34, 0.55],
      [1030, 14, 0.35]
    ]) {
      c.globalAlpha = alpha;
      paint.shape([
        [x, 0],
        [x + w, 0],
        [x + w - 130, HEAD],
        [x - 130, HEAD]
      ]);
      c.fill();
    }
    c.globalAlpha = 1;
    if (logo) paint.contain(logo, 40, 27, 196, 196);
    const x = logo ? 268 : 40,
      name = look.name.toUpperCase();
    text(name, x, 165, paint.fit(name, 900, 120, 730 - x));
  }
  c.fillStyle = accent.fill;
  c.fillRect(0, HEAD - 8, W, 8);
  text(look.address, 40, H - 36, paint.fit(look.address, 900, 42, 620));
  return accent;
}

export function painter() {
  const canvas = document.createElement('canvas');
  Object.assign(canvas, CARD);
  const c = canvas.getContext('2d')!;
  c.imageSmoothingQuality = 'high';
  c.fillStyle = INK;
  c.fillRect(0, 0, CARD.width, CARD.height);
  const measure = (value: string, font: string) => ((c.font = font), c.measureText(value).width);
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
    // The largest size, down to 18, at which the text holds in the width.
    fit(value: string, weight: number, size: number, width: number) {
      while (size > 18 && measure(value, face(weight, size)) > width) size -= 2;
      return face(weight, size);
    },
    box(x: number, y: number, w: number, h: number, color: string, radius = 8) {
      c.fillStyle = color;
      c.beginPath();
      c.roundRect(x, y, w, h, radius);
      c.fill();
    },
    shape(points: [number, number][]) {
      c.beginPath();
      for (const [x, y] of points) c.lineTo(x, y);
      c.closePath();
    },
    // From one point to another, over a rectangle.
    shade([x0, y0, x1, y1]: number[], stops: [number, string][], [x, y, w, h]: number[]) {
      const fade = c.createLinearGradient(x0, y0, x1, y1);
      for (const [at, color] of stops) fade.addColorStop(at, color);
      c.fillStyle = fade;
      c.fillRect(x, y, w, h);
    },
    cover(photo: HTMLImageElement, x: number, y: number, w: number, h: number, focus = 0.4) {
      const scale = Math.max(w / photo.width, h / photo.height),
        sw = w / scale,
        sh = h / scale;
      c.drawImage(photo, (photo.width - sw) / 2, (photo.height - sh) * focus, sw, sh, x, y, w, h);
    },
    // A photo in one colour (Nathan 2026-12-30), cut slantwise on its right with a line of that colour; darker at its edges
    // for what is drawn over it. night: a poster of Time Attack, whose track is on the right.
    tinted(
      photo: HTMLImageElement | null,
      color: string,
      [x, y, w, h]: number[],
      {night = false, slant = h * 0.15, left = 0, line = 14}: {night?: boolean; slant?: number; left?: number; line?: number} = {}
    ) {
      c.save();
      this.shape([
        [x + left, y],
        [x + w, y],
        [x + w - slant, y + h],
        [x, y + h]
      ]);
      c.clip();
      if (photo && night) {
        // Its left says « Time Attack »: never beyond the 430 px of its track.
        const sw = Math.min(430, ((photo.height / 1.5) * w) / h),
          sh = (sw * h) / w;
        c.drawImage(photo, (photo.width - sw) * 0.84, (photo.height - sh) * 0.22, sw, sh, x, y, w, h);
      } else if (photo) this.cover(photo, x, y, w, h);
      else {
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
      const cx = x + w * 0.46,
        cy = y + h * 0.46;
      c.translate(cx, cy);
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
    // The largest size, from `size`, at which the words hold in the width and the height; on one line when it stays large.
    wrap(value: string, width: number, height: number, size: number, line = 0.87) {
      const words = value.split(/\s+/),
        alone = (width / measure(value, face(900, 100))) * 100;
      for (; ; size -= 2) {
        const font = face(900, size),
          lines: string[] = [];
        for (const word of words) {
          const longer = lines.length ? `${lines.at(-1)} ${word}` : word;
          if (lines.length && measure(longer, font) <= width) lines[lines.length - 1] = longer;
          else lines.push(word);
        }
        if (size <= 22 || (lines.length * size * line <= height && lines.every(one => measure(one, font) <= width))) {
          if (lines.length > 1 && alone >= size * 0.66) return {lines: [value], size: alone, height: alone * line};
          return {lines, size, height: lines.length * size * line};
        }
      }
    },
    words(block: {lines: string[]; size: number; height: number}, x: number, y: number) {
      const step = block.height / block.lines.length;
      block.lines.forEach((line, index) => this.text(line, x, y + step * (index + 0.5) + block.size * 0.35, face(900, block.size)));
    },
    // Texts one after the other, all smaller when they do not hold in the width; « → » is drawn, the typeface has none.
    // y: their middle. Returns the width taken.
    run(parts: {text: string; color?: string; scale?: number}[], x: number, y: number, size: number, width: number, center = false) {
      const space = 0.2,
        wide = (at: number) =>
          parts.reduce((sum, {text, scale = 1}) => sum + (text === '→' ? at * 0.62 : measure(text, face(900, at * scale))), 0) +
          (parts.length - 1) * at * space;
      while (size > 18 && wide(size) > width) size -= 2;
      const full = wide(size);
      let at = center ? x - full / 2 : x;
      for (const {text, color = '#fff', scale = 1} of parts) {
        if (text === '→') {
          const w = size * 0.62,
            head = size * 0.16;
          c.strokeStyle = color;
          c.lineWidth = size * 0.07;
          c.lineJoin = 'round';
          c.beginPath();
          c.moveTo(at, y);
          c.lineTo(at + w - c.lineWidth, y);
          c.moveTo(at + w - head - c.lineWidth, y - head);
          c.lineTo(at + w - c.lineWidth, y);
          c.lineTo(at + w - head - c.lineWidth, y + head);
          c.stroke();
          at += w;
        } else at += this.text(text, at, y + size * scale * 0.35, face(900, size * scale), color);
        at += size * space;
      }
      return full;
    },
    // The chequered flag of a start.
    chequer(x: number, y: number, size: number) {
      c.fillStyle = '#fff';
      c.fillRect(x + size * 0.07, y + size * 0.04, size * 0.08, size * 0.92);
      for (let row = 0; row < 4; row++)
        for (let column = row % 2; column < 5; column += 2)
          c.fillRect(x + size * (0.17 + column * 0.158), y + size * (0.08 + row * 0.146), size * 0.16, size * 0.148);
    },
    // The logo of an event, over a photo.
    logo(image: HTMLImageElement, x: number, y: number, w: number, h: number) {
      c.save();
      c.shadowColor = dark(0.65);
      c.shadowBlur = 26;
      c.shadowOffsetY = 12;
      this.contain(image, x, y, w, h);
      c.restore();
    },
    // The flag before a circuit, on the line of a text of that size; the room it takes.
    flagWidth: (flag: HTMLImageElement | null, size: number) => (flag ? size * 1.35 : 0),
    flag(flag: HTMLImageElement | null, x: number, y: number, size: number) {
      if (!flag) return 0;
      const h = size * 0.7;
      c.save();
      c.beginPath();
      c.roundRect(x, y - h, h * 1.5, h, h * 0.1);
      c.clip();
      c.drawImage(flag, x, y - h, h * 1.5, h);
      c.restore();
      return this.flagWidth(flag, size);
    },
    // A picture whole, in the middle of a rectangle.
    contain(image: HTMLImageElement, x: number, y: number, w: number, h: number) {
      const scale = Math.min(w / image.width, h / image.height);
      c.drawImage(image, x + (w - image.width * scale) / 2, y + (h - image.height * scale) / 2, image.width * scale, image.height * scale);
    },
    track(line: string, finish: string, x: number, y: number, w: number, h: number, width: number) {
      const scale = Math.min(w / OUTLINE_FRAME.width, h / OUTLINE_FRAME.height),
        path = new Path2D(line);
      c.save();
      c.translate(x + (w - OUTLINE_FRAME.width * scale) / 2, y + (h - OUTLINE_FRAME.height * scale) / 2);
      c.scale(scale, scale);
      c.lineJoin = 'round';
      c.lineWidth = (width * 2.1) / scale;
      c.strokeStyle = dark(0.55);
      c.stroke(path);
      c.lineWidth = width / scale;
      c.strokeStyle = '#fff';
      c.stroke(path);
      c.lineCap = 'round';
      c.stroke(new Path2D(finish));
      c.restore();
    },
    // The authors that the licences ask for, at the very bottom.
    credits(parts: string[], margin: number, size = 20, width = CARD.width - margin * 2) {
      const lines: string[] = [];
      for (const part of parts) {
        const line = lines.length ? `${lines.at(-1)} · ${part}` : part;
        if (lines.length && measure(line, face(700, size)) <= width) lines[lines.length - 1] = line;
        else lines.push(part);
      }
      lines.forEach((line, index) =>
        this.text(
          line,
          CARD.width - margin,
          CARD.height - 14 - (lines.length - 1 - index) * (size + 3),
          this.fit(line, 700, size, width),
          QUIET,
          'right'
        )
      );
    }
  };
}
