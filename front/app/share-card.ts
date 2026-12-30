// The picture of a race to share (X, Instagram, Discord): drawn in the page, nothing on the server. Same facts as the link's
// preview (server/link-preview.ts): never a pilot, a crew, a number of entries or a password.
import {SIMS, isTraining, parisHour, simCatalog, simForEvent, trainingSpan} from '../../shared/catalog.ts';
import {circuitFinish, circuitOutline} from '../../shared/circuit-outlines.ts';
import {durationLabel} from '../../shared/duration.ts';
import {PHOTO_CREDITS} from '../../shared/photo-credits.ts';
import {isStream, streamDetails, streamJoin, streamSpan} from '../../shared/stream.ts';
import type {Row} from '../types.ts';
import {CARD, INK, SOFT, circuitPhoto, dark, face, flagPicture, loadFace, painter, picture, simColor} from './share-paint.ts';

export interface CardCommunity {
  name: string;
  logoUrl: string;
  address: string;
  // The logo of an event, in the place of the track (Nathan 2026-12-29).
  badgeUrl?: string;
}
const {width: W, height: H} = CARD,
  M = 76;
const CATEGORY_COLORS: Record<string, string> = {
  hyper: '#ed2420',
  lmp2: '#2f86d6',
  lmp3: '#b04fa2',
  gt3: '#20b96b',
  gte: '#f07808',
  innovative: '#9a9a9a'
};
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
  const all: {at: number; tbd: boolean}[] = (race.departures || [])
    .map((item: Row) => ({at: Number(item.startsAt), tbd: Boolean(race.schedulePending || item.tbd)}))
    .filter((item: {at: number}) => item.at > 0)
    .sort((a: {at: number}, b: {at: number}) => a.at - b.at);
  // A common start kept for its entries stays beside the real ones: only these count then.
  const confirmed = all.filter(item => !item.tbd),
    pending = !confirmed.length && all.length > 0,
    starts = pending ? all : confirmed;
  const several = new Set(starts.map(item => dayMonth.format(item.at))).size > 1;
  const first = (label: string) => label.replace(/\b1 /, '1er ');
  let date = starts.length ? longDay.format(starts[0].at) : '';
  if (several) {
    const [from, month] = dayMonth.format(starts[0].at).split(' '),
      to = dayMonth.format(starts.at(-1)!.at);
    date = `du ${from === '1' ? '1er' : from}${to.endsWith(` ${month}`) ? '' : ` ${month}`} au ${to}`;
  }
  // One line per day when the race runs over several.
  const rows: {day: string; times: string[]}[] = [];
  if (stream) {
    const live = streamSpan(stream.streamTime, stream.streamEnd),
      start = streamSpan(stream.raceTime);
    if (start) rows.push({day: live ? 'DÉPART' : '', times: [start]});
    if (live) rows.push({day: start ? 'STREAM' : '', times: [live]});
  } else if (pending) rows.push({day: '', times: ['Horaire à venir']});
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
    flag: sim === 'acrally' || rounds.length || (stream && !join) ? '' : id || label,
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

export async function drawCard(race: Row, community: CardCommunity): Promise<HTMLCanvasElement> {
  const facts = cardFacts(race),
    paint = painter(),
    {c, text, measure, box} = paint;
  const infos = facts.categories.map(name => simCatalog(facts.sim === 'stream' ? 'lmu' : facts.sim)?.categories[name]);
  const [photo, flag, logo, badge, marks] = await Promise.all([
    circuitPhoto(facts.photo),
    picture(flagPicture(facts.flag)),
    picture(community.logoUrl),
    picture(community.badgeUrl),
    Promise.all(infos.map(info => picture(info && `/images/${info.image}`))),
    loadFace()
  ]);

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
    box(x, y, w, h, simColor(facts.sim));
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
      box(at, y, w, h, dark(0.86));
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
    while (fit > 30 && paint.flagWidth(flag, fit) + measure(facts.circuit, face(800, fit)) + measure(tail, face(700, fit)) > width)
      fit -= 2;
    x += paint.flag(flag, x, y, fit);
    const w = text(facts.circuit, x, y, face(800, fit));
    if (tail) text(tail, x + w, y, face(700, fit), SOFT);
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
    text(community.address, x, y + 71, face(700, 32), SOFT);
  };

  paint.cover(photo, facts.sim, 0, 0, W, H);
  paint.shade(
    [0, 0, 0, H],
    [
      [0, dark(0.8)],
      [0.46, dark(0.42)],
      [1, dark(0.94)]
    ],
    [0, 0, W, H]
  );
  const chip = simChip(M, M, 64),
    below = categories(M + chip + 12, M, 64, W - M * 2 - chip - 12);
  const high = facts.rows.length > 2 ? 76 : 88,
    foot = H - M - 76,
    startsAt = foot - 52 - timesHeight(high),
    nameTop = below + 48,
    track = badge ? '' : facts.outline;
  times(M, startsAt, high, W - M * 2);
  text(facts.when, M, startsAt - 40, face(800, 62));
  circuitLine(M, startsAt - 116, 50);
  // Between the title and the circuit: the track in one line, or the logo. A long name gives it some of its height.
  let size = 168,
    name = title(facts.name, W - M * 2, size, 3);
  const roomUnder = () => startsAt - 196 - (nameTop + name.height + 36);
  while ((track || badge) && roomUnder() < 330 && size > 96) name = title(facts.name, W - M * 2, (size -= 6), 3);
  drawTitle(name, M, nameTop);
  const top = nameTop + name.height + 36,
    room = roomUnder();
  if (track && room > 120) paint.track(track, facts.finish, M, top, W - M * 2, room, 11);
  if (badge && room > 120) paint.contain(badge, M, top + Math.max(0, room - 420) / 2, W - M * 2, Math.min(room, 420));
  footer(foot);
  paint.credits(
    [
      ...(track ? ['Tracé : © contributeurs OpenStreetMap'] : []),
      ...(PHOTO_CREDITS[facts.photo] ? [`Photo : ${PHOTO_CREDITS[facts.photo]}`] : [])
    ],
    M
  );
  return paint.canvas;
}
