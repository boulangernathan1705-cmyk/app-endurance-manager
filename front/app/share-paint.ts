// What the shared pictures have in common (front/app/share-card.ts, front/app/share-week.ts): one format, one typeface, the
// photo of a circuit, its track in one line, a logo.
import {OUTLINE_FRAME} from '../../shared/circuit-outlines.ts';
import {trackFlag} from '../../shared/circuit-flags.ts';

export const CARD = {width: 1080, height: 1350};
export const INK = '#07090a';
export const SOFT = '#c7d0d4';
const QUIET = '#9aa6aa';
const SIM_COLORS: Record<string, string> = {lmu: '#d8322c', iracing: '#2f6fd6', ams2: '#f08a24', ace: '#2fae5b', acrally: '#8b5cf6'};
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
export const flagPicture = (circuit: string) => {
  const flag = trackFlag(circuit);
  return flag && `data:image/svg+xml,${encodeURIComponent(flag.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'))}`;
};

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
    // Without a photo, the colour of the simulator.
    cover(photo: HTMLImageElement | null, sim: string, x: number, y: number, w: number, h: number) {
      if (!photo)
        return this.shade(
          [x, y, x + w, y + h],
          [
            [0, simColor(sim)],
            [1, INK]
          ],
          [x, y, w, h]
        );
      const scale = Math.max(w / photo.width, h / photo.height),
        sw = w / scale,
        sh = h / scale;
      c.drawImage(photo, (photo.width - sw) / 2, (photo.height - sh) * 0.4, sw, sh, x, y, w, h);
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
    track(line: string, finish: string, x: number, y: number, w: number, h: number, width: number, accent = '#52d3d8') {
      const scale = Math.min(w / OUTLINE_FRAME.width, h / OUTLINE_FRAME.height),
        path = new Path2D(line);
      c.save();
      c.translate(x + (w - OUTLINE_FRAME.width * scale) / 2, y + (h - OUTLINE_FRAME.height * scale) / 2);
      c.scale(scale, scale);
      c.fillStyle = 'rgba(255,255,255,.2)';
      c.fill(path);
      c.lineWidth = width / scale;
      c.lineJoin = 'round';
      c.strokeStyle = '#fff';
      c.stroke(path);
      c.lineCap = 'round';
      c.strokeStyle = accent;
      c.stroke(new Path2D(finish));
      c.restore();
    },
    // The authors that the licences ask for, at the very bottom.
    credits(parts: string[], margin: number, size = 20) {
      const lines: string[] = [];
      for (const part of parts) {
        const line = lines.length ? `${lines.at(-1)} · ${part}` : part;
        if (lines.length && measure(line, face(700, size)) <= CARD.width - margin * 2) lines[lines.length - 1] = line;
        else lines.push(part);
      }
      lines.forEach((line, index) =>
        this.text(
          line,
          CARD.width - margin,
          CARD.height - 14 - (lines.length - 1 - index) * (size + 3),
          this.fit(line, 700, size, CARD.width - margin * 2),
          QUIET,
          'right'
        )
      );
    }
  };
}
