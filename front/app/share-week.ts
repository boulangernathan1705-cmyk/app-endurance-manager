// The picture of a week to share: the cards of the calendar, one under the other (Nathan 2026-12-30). On each, the mark of the
// stream before its hours and the flag before the starts (no column: Nathan, the same day). Never when a race ends, a pilot, a crew, a number of entries or a password.
import {PHOTO_CREDITS} from '../../shared/photo-credits.ts';
import type {Row} from '../types.ts';
import {cardFacts, cardPictures, dotted, streamPicture} from './share-card.ts';
import {CARD, HEAD, SOFT, STREAM_TEXT, drawFrame, face, painter, simColor, type ShareLook} from './share-paint.ts';

// One race on one day, with its starts of that day.
export interface WeekEntry {
  race: Row;
  at: number;
  badgeUrl?: string;
}
const {width: W, height: H} = CARD,
  X = 32,
  WIDTH = 1016,
  PHOTO = 232,
  LEFT = X + 122,
  HOURS = 716,
  TOP = 420;
const MOST = 8;
const weekday = new Intl.DateTimeFormat('fr-FR', {timeZone: 'Europe/Paris', weekday: 'short'});
const dayNumber = new Intl.DateTimeFormat('fr-FR', {timeZone: 'Europe/Paris', day: 'numeric'});

export const shownEntries = (entries: WeekEntry[]) => ({shown: entries.slice(0, MOST), left: Math.max(0, entries.length - MOST)});

export async function drawWeek(entries: WeekEntry[], dates: string, look: ShareLook): Promise<HTMLCanvasElement> {
  const paint = painter(),
    {c, text} = paint,
    {shown, left} = shownEntries(entries);
  const [accent, mark, races] = await Promise.all([
    drawFrame(paint, look),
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
  text('LA SEMAINE', 40, HEAD + 86, face(900, 82));
  text(dates, 40, HEAD + 140, paint.fit(dates, 900, 46, 620), accent.text);

  const gap = races.length > 6 ? 10 : 16,
    room = H - 100 - (left ? 48 : 0) - TOP,
    h = Math.min(398, (room - gap * (races.length - 1)) / races.length),
    // One or two races: in the middle of the room left.
    top = TOP + (room - h * races.length - gap * (races.length - 1)) / 2,
    scale = Math.min(1, h / 280),
    slant = h * 0.13;
  races.forEach(({facts, at, streams, platforms, photo, night, flag, badge}, index) => {
    const y = top + index * (h + gap),
      middle = y + h / 2,
      color = simColor(facts.sim);
    c.save();
    c.beginPath();
    c.roundRect(X, y, WIDTH, h, 24);
    c.clip();
    paint.shade(
      [X, y, X + WIDTH * 0.7, y + h],
      [
        [0, '#161c1f'],
        [1, '#0b0f11']
      ],
      [X, y, WIDTH, h]
    );
    paint.tinted(photo, color, [LEFT, y, PHOTO, h], {night, slant, left: slant, line: 9});
    c.fillStyle = 'rgba(7,9,10,.6)';
    c.fillRect(HOURS, y, W, h);
    c.restore();
    c.strokeStyle = color;
    c.lineWidth = 3;
    c.beginPath();
    c.roundRect(X + 1.5, y + 1.5, WIDTH - 3, h - 3, 22.5);
    c.stroke();

    const day = 34 * scale + 14,
      number = 72 * scale + 24,
      left = X + 61;
    text(
      weekday.format(at).replace('.', '').toUpperCase(),
      left,
      middle - number * 0.45 + day * 0.35,
      face(900, day),
      accent.text,
      'center'
    );
    text(dayNumber.format(at), left, middle + day * 0.5 + number * 0.35, face(900, number), '#fff', 'center');

    const emblem = LEFT + PHOTO / 2,
      size = Math.min(h * 0.86, 224);
    if (badge) paint.logo(badge, emblem - size / 2, middle - size / 2, size, size);
    else if (facts.outline) {
      const w = Math.min(h * 1.2, 180);
      paint.track(facts.outline, facts.finish, emblem - w / 2, middle - w * 0.3, w, w * 0.6, 5);
    } else if (facts.sim === 'stream' && mark) paint.logo(mark, emblem - h * 0.25, middle - h * 0.25, h * 0.5, h * 0.5);

    const x = LEFT + PHOTO + 20,
      width = HOURS - 14 - x,
      small = 22 * scale + 18,
      name = paint.wrap(facts.name.toUpperCase(), width, h * (facts.circuit ? 0.58 : 0.8), 66 * scale + 22),
      nameTop = middle - (name.height + (facts.circuit ? small * 1.25 : 0)) / 2;
    paint.words(name, x, nameTop);
    if (facts.circuit) {
      const base = nameTop + name.height + small * 1.02,
        before = paint.flag(flag, x, base, small);
      text(facts.circuit, x + before, base, paint.fit(facts.circuit, 800, small, width - before), '#d5dde0');
    }

    // A line for each stream, then one for the starts of the day.
    const starts = facts.starts.flatMap(row => row.times),
      hours: ReturnType<typeof dotted>[] = streams.map(({from, to}) =>
        (from && to ? [from, '→', to] : [from || `jusqu’à ${to}`]).map(text => ({text, color: STREAM_TEXT}))
      );
    // More than two streams: how many are left.
    if (facts.streams.length > 2) hours[1].push({text: `+${facts.streams.length - 2}`, color: SOFT});
    if (facts.pending) hours.push([{text: 'à venir', color: SOFT}]);
    else if (starts.length) hours.push(dotted(starts));
    const line = Math.min(h / (Math.max(2, hours.length) + 0.3), 84),
      high = Math.min(line * 0.86, 52),
      icon = high * 0.86;
    hours.forEach((times, index) => {
      const at = middle + (index - (hours.length - 1) / 2) * line,
        platform = platforms[index],
        after = HOURS + 24 + icon + 18;
      if (index >= streams.length) paint.chequer(HOURS + 24, at - icon / 2, icon);
      else if (platform) paint.contain(platform, HOURS + 24, at - icon / 2, icon, icon);
      paint.run(times, after, at, high, X + WIDTH - 20 - after);
    });
  });
  if (left)
    text(
      `+ ${left} autre${left > 1 ? 's' : ''} course${left > 1 ? 's' : ''} sur le site`,
      W / 2,
      H - 104,
      face(800, 36),
      accent.text,
      'center'
    );
  const photos = [...new Set(races.map(race => PHOTO_CREDITS[race.facts.photo]).filter(Boolean))];
  paint.credits(
    [
      ...(races.some(race => race.facts.outline && !race.badge) ? ['Tracés : © contributeurs OpenStreetMap'] : []),
      ...photos.map((author, index) => (index ? author : `Photos : ${author}`))
    ],
    44,
    15,
    560
  );
  return paint.canvas;
}
