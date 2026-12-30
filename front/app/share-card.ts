// The picture of a race to share (X, Instagram, Discord): the card of the calendar in large (Nathan 2026-12-30), drawn in the
// page, nothing on the server. When the stream starts and ends, when the race starts, never when it ends; never a pilot, a
// crew, a number of entries or a password.
import {SIMS, parisHour, simCatalog, simForEvent} from '../../shared/catalog.ts';
import {circuitFinish, circuitOutline} from '../../shared/circuit-outlines.ts';
import {shortCircuitName} from '../../shared/circuit-names.ts';
import {PHOTO_CREDITS} from '../../shared/photo-credits.ts';
import {hourLabel, isStream, streamDetails, streamJoin} from '../../shared/stream.ts';
import {departureCalendarStreams} from '../calendar-streams.ts';
import type {Row} from '../types.ts';
import {raceInfos} from './share-infos.ts';
import {
  CARD,
  HEAD,
  SOFT,
  STREAM_TEXT,
  circuitPhoto,
  drawFrame,
  face,
  flagPicture,
  markPicture,
  nightPhoto,
  painter,
  picture,
  simColor,
  type ShareLook
} from './share-paint.ts';
import {streamMark} from './stream-mark.ts';

const {width: W, height: H} = CARD;
const part = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('fr-FR', {timeZone: 'Europe/Paris', ...options});
const weekday = part({weekday: 'long'}),
  shortDay = part({weekday: 'short', day: 'numeric'}),
  dayMonth = part({day: 'numeric', month: 'long'});
const first = (label: string) => label.replace(/^1 /, '1er ');
const clock = (time: string) =>
  time === '00:00' || time === '0h'
    ? 'minuit'
    : hourLabel(time)
        .replace(/h00$/, 'h')
        .replace(/^0(?=\d)/, '');

export interface CardStream {
  day: string;
  from: string;
  to: string;
  url: string;
}
export function cardFacts(race: Row) {
  const sim = simForEvent(race),
    join = streamJoin(race),
    rounds: Row[] = race.rounds?.length > 1 ? race.rounds : [],
    stream = isStream(race) ? streamDetails(race) : null;
  const all: {at: number; tbd: boolean; departure: Row}[] = (race.departures || [])
    .map((item: Row) => ({at: Number(item.startsAt), tbd: Boolean(race.schedulePending || item.tbd), departure: item}))
    .filter((item: {at: number}) => item.at > 0)
    .sort((a: {at: number}, b: {at: number}) => a.at - b.at);
  // A common start kept for its entries stays beside the real ones: only these count then.
  const confirmed = all.filter(item => !item.tbd),
    pending = !confirmed.length && all.length > 0,
    starts = pending ? all : confirmed;
  const several = new Set(starts.map(item => dayMonth.format(item.at))).size > 1,
    dayOf = (at: number) => (several ? shortDay.format(at).replace('.', '').toUpperCase() : '');
  let date = starts.length ? first(dayMonth.format(starts[0].at)) : '';
  if (several) {
    const [from, month] = date.split(' '),
      to = first(dayMonth.format(starts.at(-1)!.at));
    date = `du ${from}${to.endsWith(` ${month}`) ? '' : ` ${month}`} au ${to}`;
  }
  // The starts, one line per day when the race runs over several.
  const rows: {day: string; times: string[]}[] = [];
  if (stream) {
    if (stream.raceTime) rows.push({day: '', times: [clock(stream.raceTime)]});
  } else if (!pending)
    for (const {at} of starts) {
      const day = dayOf(at);
      if (rows.at(-1)?.day !== day) rows.push({day, times: []});
      rows.at(-1)!.times.push(clock(parisHour(at)));
    }
  // The streams: its own hours, else those of the starts that a member streams. The same hours are told once.
  const live: CardStream[] = [];
  const announce = (info: Row, day = '') => {
    const [from, to] = [info.streamTime, info.streamEnd].map(time => (time ? clock(String(time)) : ''));
    if ((from || to) && !live.some(item => item.day === day && item.from === from && item.to === to))
      live.push({day, from, to, url: String(info.streamUrl || '')});
  };
  announce(stream || race.details || {});
  if (!stream && !live.length)
    for (const {at, departure} of starts) for (const entry of departureCalendarStreams(departure as never)) announce(entry, dayOf(at));
  const id = String(join?.circuitId || rounds[0]?.circuit || race.rounds?.[0]?.circuit || race.circuit || ''),
    known = simCatalog(join ? 'lmu' : sim)?.circuits.find(item => item.id === id),
    shown = known && !known.random && !id.endsWith('-tbd') ? known : null;
  const circuit: string = stream
    ? String(join?.circuit || stream.activity)
    : rounds.length
      ? `${rounds.length} ${sim === 'acrally' ? 'spéciales' : 'manches'}`
      : shown
        ? shortCircuitName(id, shown.name) || shown.name
        : known?.random
          ? 'Circuit surprise'
          : known || sim === 'lmu'
            ? 'Circuit à venir'
            : id;
  return {
    sim: join ? 'lmu' : sim,
    name: String(race.name),
    weekday: starts.length && !several ? weekday.format(starts[0].at) : '',
    date,
    streams: live,
    starts: rows,
    pending,
    circuit,
    flag: sim === 'acrally' || rounds.length || (stream && !join) ? '' : id || circuit,
    photo: shown ? shown.assetId || shown.id : '',
    // Several rounds are run on several circuits: no single track to draw.
    outline: shown && !rounds.length ? circuitOutline(shown.id) : '',
    finish: shown && !rounds.length ? circuitFinish(shown.id) : '',
    categories: (join
      ? String(join.category || '')
          .split(', ')
          .filter(Boolean)
      : race.categories || []) as string[]
  };
}
export type CardFacts = ReturnType<typeof cardFacts>;

// What a race needs to be drawn, on its own picture as in a week.
export async function cardPictures(facts: CardFacts, badgeUrl?: string) {
  const [photo, flag, badge, ...marks] = await Promise.all([
    circuitPhoto(facts.photo),
    picture(flagPicture(facts.flag)),
    picture(badgeUrl),
    ...facts.categories.map(name => {
      const info = simCatalog(facts.sim)?.categories[name];
      return picture(info && `/images/${info.image}`);
    })
  ]);
  return {photo: photo || (await nightPhoto(facts.sim)), night: !photo, flag, badge, marks};
}
export const streamPicture = (url?: string) => markPicture(streamMark(url), STREAM_TEXT);

const X = 32,
  WIDTH = 1016,
  TOP = 392,
  BOTTOM = H - 104,
  PHOTO = 440,
  LINE = 126,
  TILE = 124,
  ROUND = 62,
  // The least left to the photo, the name and the circuit.
  RACE = 330;
export async function drawCard(race: Row, look: ShareLook, badgeUrl?: string): Promise<HTMLCanvasElement> {
  const facts = cardFacts(race),
    paint = painter(),
    {c, text, measure, box} = paint,
    color = simColor(facts.sim),
    streams = facts.streams.slice(0, 2),
    infos = raceInfos(race);
  // Its foot: the hours of the stream beside those of the starts, one line each when they are many; then the settings, as many
  // as leave its room to the race itself.
  const days = facts.starts.length > 3 ? facts.starts.slice(0, 2) : facts.starts,
    later = facts.starts.slice(days.length).reduce((sum, row) => sum + row.times.length, 0),
    startLines = days.length + (later ? 1 : 0) || (facts.pending ? 1 : 0),
    beside = streams.length === 1 && startLines === 1 && !streams[0].day && (days[0]?.times.length || 0) < 4,
    startsHigh = Math.max(LINE, startLines * 66 + 34),
    hoursHigh = beside ? LINE : (streams.length ? LINE : 0) + (startLines ? startsHigh : 0),
    spare = BOTTOM - TOP - RACE - hoursHigh,
    tileLines = Math.min(2, Math.floor(spare / TILE)),
    tiles = infos.tiles.slice(0, tileLines * 4),
    columns = tiles.length > 4 ? Math.ceil(tiles.length / 2) : tiles.length,
    infosHigh = columns ? Math.ceil(tiles.length / columns) * TILE : 0,
    roundLines = Math.min(5, Math.floor((spare - 36) / ROUND)),
    rounds = infos.rounds.length > roundLines ? infos.rounds.slice(0, roundLines - 1) : infos.rounds,
    left = infos.rounds.length - rounds.length,
    roundsHigh = rounds.length ? (rounds.length + (left ? 1 : 0)) * ROUND + 36 : 0,
    foot = hoursHigh + infosHigh + roundsHigh,
    up = BOTTOM - TOP - foot;
  const [accent, {photo, night, flag, badge, marks}, twitch, icons, flags, ...platforms] = await Promise.all([
    drawFrame(paint, look),
    cardPictures(facts, badgeUrl),
    streamPicture(look.streamUrl),
    Promise.all(tiles.map(tile => markPicture(tile.icon, SOFT))),
    Promise.all(rounds.map(round => picture(flagPicture(round.flag)))),
    ...streams.map(stream => streamPicture(stream.url || look.streamUrl))
  ]);
  paint.run(
    [{text: facts.weekday.toUpperCase()}, {text: facts.date.toUpperCase(), color: accent.text}].filter(item => item.text),
    40,
    HEAD + 78,
    88,
    W - 80
  );

  c.save();
  c.beginPath();
  c.roundRect(X, TOP, WIDTH, BOTTOM - TOP, 30);
  c.clip();
  paint.shade(
    [X, TOP, X + WIDTH * 0.75, TOP + 300],
    [
      [0, '#161c1f'],
      [1, '#0b0f11']
    ],
    [X, TOP, WIDTH, BOTTOM - TOP]
  );
  const slant = up * 0.15,
    middle = X + (PHOTO - slant / 2) / 2,
    centre = TOP + up / 2;
  paint.tinted(photo, color, [X, TOP, PHOTO, up], {night});
  // Over the photo: the logo of the event, or the track, or the mark of the stream.
  const size = Math.min(378, up - 40);
  if (badge) paint.logo(badge, middle - size / 2, centre - size / 2, size, size);
  else if (facts.outline) paint.track(facts.outline, facts.finish, middle - 160, centre - 100, 320, 200, 7);
  else if (facts.sim === 'stream' && twitch) paint.logo(twitch, middle - 105, centre - 105, 210, 210);

  // Beside it: the simulator and the categories, the name, the circuit.
  const x = X + PHOTO + 26,
    width = X + WIDTH - 34 - x,
    chip = 58,
    labels = facts.categories.map((name, index) => {
      // iRacing's pictures say it all; on LMU, which LMP2 it is.
      const label = marks[index] ? ({'LMP2 ELMS': 'ELMS', 'LMP2 WEC': 'WEC'} as Record<string, string>)[name] || '' : name,
        mark = marks[index],
        w = mark ? Math.min(chip * 1.7, (mark.width / mark.height) * chip) : 0;
      return {label, mark, w, full: w + (label ? measure(label, face(800, 32)) + (w ? 8 : 0) : 0)};
    }),
    sim = (SIMS.find(item => item.id === facts.sim)?.short || facts.sim).toUpperCase(),
    simWidth = measure(sim, face(900, 42)) + 30;
  const lines: (typeof labels)[] = [[]];
  let room = width - simWidth - 14;
  for (const label of labels) {
    if (label.full > room && lines.at(-1)!.length) {
      lines.push([]);
      room = width;
    }
    lines.at(-1)!.push(label);
    room -= label.full + 14;
  }
  const chips = lines.length * (chip + 12) - 12,
    title = paint.wrap(facts.name.toUpperCase(), width, up * 0.52 - (lines.length - 1) * 70, 158),
    circuit = facts.circuit ? 66 : 0;
  let y = centre - (chips + 24 + title.height + circuit) / 2;
  lines.forEach((line, index) => {
    let at = x;
    if (!index) {
      box(x, y, simWidth, chip, color);
      text(sim, x + 15, y + chip / 2 + 15, face(900, 42));
      at += simWidth + 14;
    }
    for (const {label, mark, w, full} of line) {
      if (mark) paint.contain(mark, at, y, w, chip);
      if (label) text(label, at + (w ? w + 8 : 0), y + chip / 2 + 11, face(800, 32), SOFT);
      at += full + 14;
    }
    y += chip + 12;
  });
  y += 12;
  paint.words(title, x, y);
  y += title.height;
  if (facts.circuit) {
    const flagWidth = paint.flag(flag, x, y + 58, 48);
    text(facts.circuit, x + flagWidth, y + 58, paint.fit(facts.circuit, 800, 48, width - flagWidth));
  }

  // The hours.
  y = TOP + up;
  c.fillStyle = '#080b0c';
  c.fillRect(X, y, WIDTH, foot);
  c.fillStyle = color;
  if (foot) c.fillRect(X, y, WIDTH, 4);
  // The mark of the stream and the flag say it all: no word beside them (Nathan 2026-12-30).
  const rule = (x: number, y: number, w: number, h: number) => {
    c.fillStyle = 'rgba(255,255,255,.13)';
    c.fillRect(x, y, w, h);
  };
  const half = WIDTH / 2,
    big = 72,
    icon = 54,
    at = X + 32 + icon + 24;
  streams.forEach((stream, index) => {
    const line = y + LINE / 2 + 2,
      from = index * half,
      mark = platforms[index],
      times = stream.from && stream.to ? [stream.from, '→', stream.to] : [stream.from || `jusqu’à ${stream.to}`];
    if (mark) paint.contain(mark, X + 32 + from, line - icon / 2, icon, icon);
    paint.run(
      [
        ...(stream.day ? [{text: stream.day, scale: 0.6}] : []),
        ...times.map(text => ({text})),
        ...(index && facts.streams.length > 2 ? [{text: `+${facts.streams.length - 2}`, scale: 0.6}] : [])
      ].map(item => ({
        ...item,
        color: STREAM_TEXT
      })),
      at + from,
      line,
      big,
      (beside || streams.length > 1 ? half : WIDTH) - 140
    );
  });
  if (beside || streams.length > 1) rule(X + half, y + 22, 3, LINE - 40);
  if (streams.length && !beside) {
    y += LINE;
    if (startLines) rule(X, y, WIDTH, 3);
  }
  if (startLines) {
    const shift = beside ? half : 0,
      line = y + startsHigh / 2 + 2,
      x = at + shift,
      end = WIDTH - shift - 140;
    paint.chequer(X + 32 + shift, line - icon / 2, icon);
    if (facts.pending) paint.run([{text: 'à venir', color: SOFT}], x, line, 60, end);
    else if (startLines === 1) paint.run(dotted(days[0].times), x, line, big, end);
    else {
      const step = (startsHigh - 24) / startLines,
        middle = (index: number) => y + 14 + step * (index + 0.5);
      days.forEach((row, index) => {
        text(row.day, x, middle(index) + 14, face(800, 40), SOFT);
        paint.run(dotted(row.times), x + 130, middle(index), 58, end - 130);
      });
      if (later)
        text(`+ ${later} autre${later > 1 ? 's' : ''} départ${later > 1 ? 's' : ''}`, x, middle(days.length) + 13, face(800, 38), SOFT);
    }
  }

  // The settings, one tile each; the rounds, one line each.
  y = TOP + up + hoursHigh;
  tiles.forEach((tile, index) => {
    const column = index % columns,
      // The last line, shorter, fills the width too.
      count = Math.min(columns, tiles.length - (index - column)),
      w = WIDTH / count,
      left = X + column * w,
      top = y + Math.floor(index / columns) * TILE,
      picto = icons[index];
    if (!column) rule(X, top, WIDTH, 3);
    else rule(left, top + 24, 3, TILE - 45);
    if (picto) paint.contain(picto, left + 28, top + TILE / 2 - 21, 44, 44);
    text(tile.label, left + 88, top + 50, face(700, 30), SOFT);
    text(tile.value, left + 88, top + 94, paint.fit(tile.value, 900, 44, w - 100));
  });
  if (rounds.length) rule(X, y, WIDTH, 3);
  y += 18;
  rounds.forEach((round, index) => {
    const line = y + ROUND * (index + 0.5) + 15;
    text(String(index + 1), X + 44, line, face(900, 44), color);
    const flagWidth = paint.flag(flags[index], X + 88, line, 44);
    text(round.length, X + WIDTH - 34, line, face(800, 38), SOFT, 'right');
    text(round.name, X + 88 + flagWidth, line, paint.fit(round.name, 800, 44, 560));
  });
  if (left) text(`+ ${left} autre${left > 1 ? 's' : ''}`, X + 44, y + ROUND * (rounds.length + 0.5) + 13, face(800, 38), SOFT);
  c.restore();
  c.strokeStyle = color;
  c.lineWidth = 4;
  c.beginPath();
  c.roundRect(X + 2, TOP + 2, WIDTH - 4, BOTTOM - TOP - 4, 28);
  c.stroke();
  paint.credits(
    [
      ...(facts.outline && !badge ? ['Tracé : © contributeurs OpenStreetMap'] : []),
      ...(PHOTO_CREDITS[facts.photo] ? [`Photo : ${PHOTO_CREDITS[facts.photo]}`] : [])
    ],
    44,
    17,
    700
  );
  return paint.canvas;
}
// « 15h · 21h »; more than five: the first ones, then how many are left.
export const dotted = (times: string[]): {text: string; color?: string}[] => {
  const shown = times.length > 5 ? [...times.slice(0, 4), `+${times.length - 4}`] : times;
  return shown.flatMap((time, index) => (index ? [{text: '·', color: 'rgba(255,255,255,.45)'}, {text: time}] : [{text: time}]));
};
