// The morning announcement as a poster (Nathan, 2026-11-01): one picture per message, made once at 7h30 by Cloudflare's
// browser (Browser Rendering, free 10 min/day; a poster takes a few seconds), sent as the message's image. Same facts as
// the text, which stays the fallback when no picture can be made (not set up, quota, outage).
// - A day with a stream: the community's banner, « STREAM 13H45 » in big (both times when two streams), the streamer,
//   each streamed race, then « AUSSI AUJOURD'HUI » and the day's other races, on the same poster (Nathan, 2026-11-13:
//   one announcement). The banner only goes with a stream: it shows the streamer, who may not race otherwise.
// - A day without a stream: the day on top, then the races, no banner.
// - Per race: its sim, OPEN / SAFE / type, its logo (EVENT TDZ), circuit, start, entries (places, waiting list); an
//   endurance gets one line per crew with its pilots (6 at most, then « + N autres »), a Gridfest its streamers.
import type {Community, Env, Row, Site} from './types.ts';
import {catalogForGame, normalizeTdzEventType} from '../shared/catalog.ts';
import {drawFlags, flagEmoji} from '../shared/circuit-flags.ts';
import {durationLabel} from '../shared/duration.ts';
import {accentLook} from '../shared/accent.ts';
import {streamPlatform} from '../shared/stream.ts';

const TIME_ZONE = 'Europe/Paris';
const SIMS: Record<string, string[]> = {
  lmu: ['LMU', '#d8322c'],
  iracing: ['iRacing', '#2f6fd6'],
  ams2: ['AMS2', '#f08a24'],
  ace: ['AC EVO', '#2fae5b'],
  acrally: ['AC Rally', '#8b5cf6'],
  stream: ['Stream', '#9146ff']
};
const GRIDFEST = '#ff7b00';
const MAX_LINES = 6,
  MAX_BLOCKS = 6;
const circuitNames = new Map([...catalogForGame('lmu').circuits, ...catalogForGame('iracing').circuits].map(item => [item.id, item.name]));
const clock = new Intl.DateTimeFormat('fr-FR', {timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
const longDay = new Intl.DateTimeFormat('fr-FR', {timeZone: TIME_ZONE, weekday: 'long', day: 'numeric', month: 'long'});
const shortDay = new Intl.DateTimeFormat('fr-FR', {timeZone: TIME_ZONE, weekday: 'short', day: 'numeric', month: 'short'});
const weekday = new Intl.DateTimeFormat('fr-FR', {timeZone: TIME_ZONE, weekday: 'short'});
const hhmm = (timestamp: number) => clock.format(timestamp).replace(':', 'h');
const plural = (count: number, word: string) => `${count} ${word}${count > 1 ? 's' : ''}`;
const text = (value: unknown) =>
  String(value ?? '')
    .replace(/[\u0000-\u001f]/g, ' ')
    .trim();
// A long description keeps its first sentences, never a word cut in half (2026-12-01).
export function shortNote(value: unknown, max = 320) {
  const all = text(value).replace(/\s+/g, ' ');
  if (all.length <= max) return all;
  const head = all.slice(0, max + 1),
    sentence = head.match(/^.*[.!?…](?=\s)/)?.[0] || '';
  if (sentence.length >= max / 3) return sentence;
  return `${head.slice(0, head.lastIndexOf(' ') > 0 ? head.lastIndexOf(' ') : max).replace(/[\s,;:.\-–—]+$/, '')}…`;
}
const html = (value: unknown) => text(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Discord markdown: a name typed on the site must not become a mention, a link or a title.
const md = (value: unknown) => text(value).replace(/[\\*_~`|[\]<>@#]/g, match => `\\${match}`);
// Une information d'une carte : [picto ou titre, valeur en gras, suite].
type Fact = string[];
const isGridfest = (type: string) => ['Gridfest', 'Grindfest'].includes(type);
const crewLabel = (name: string) => (/^\d{1,3}$/.test(text(name)) ? `Équipage ${text(name)}` : text(name));
const timeOf = (value: unknown) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(value || '')) ? String(value).replace(':', 'h') : '');

// A fact is [label, strong]: « 🇵🇹 » + « Portimão » in bold; a pin when the country is not known.
const pin = (circuit: string) => flagEmoji(circuit) || '📍';
const roundCircuit = (round: Row) => text(circuitNames.get(round.circuit) || round.circuit);
function eventBlock(event: Row, url: string) {
  const sim = SIMS[event.sim] ? event.sim : 'lmu',
    rounds = Array.isArray(event.rounds) ? event.rounds : [];
  const type = isGridfest(event.type) ? 'Gridfest' : normalizeTdzEventType(event.type);
  const chips: Fact[] = [];
  if (event.tdz && event.access && type !== 'Gridfest' && !event.training) chips.push([event.access.toUpperCase(), 'outline']);
  if (event.tdz && type && !['OPEN', 'SAFE', 'Gridfest'].includes(type)) chips.push([type.toUpperCase(), 'outline']);
  const facts: Fact[] = [],
    lines: Row[] = [];
  const random = rounds.some((round: Row) => round.randomCategory || ['random', 'iracing-random'].includes(round.circuit));
  const circuits = [...new Set(rounds.map(roundCircuit).filter(Boolean))];
  if (event.rally) {
    const stages = (event.rally.stages || []).map(text).filter(Boolean);
    if (stages.length) facts.push(['🏔️', plural(stages.length, 'spéciale'), stages.join(', ')]);
    const car =
      event.rally.carMode === 'car' && rounds[0]?.car
        ? rounds[0].car
        : event.rally.carMode === 'category' && rounds[0]?.category
          ? rounds[0].category
          : '';
    if (car) facts.push(['🚗', text(car), 'imposée']);
    if (event.rally.host) facts.push(['🏠 Hôte', text(event.rally.host)]);
  } else if (random) facts.push(['🎲', 'Circuit et catégorie surprise']);
  else if (circuits.length === 1) facts.push([pin(rounds[0].circuit), circuits[0]]);
  const cars = [...new Set(rounds.map((round: Row) => [round.category, round.car].filter(Boolean).map(text).join(' · ')).filter(Boolean))];
  if (!event.rally && !random && cars.length === 1) facts.push(['🚗', cars[0]]);
  // A training: its window (« 20h–22h »), a moment to drop in rather than a start.
  const length = rounds.reduce((sum: number, round: Row) => sum + (Number(round.durationMinutes) || 0), 0);
  facts.push(
    event.training && !event.timePending
      ? ['🕑 Entraînement', `${hhmm(event.startsAt)}–${hhmm(Number(event.startsAt) + length * 60000)}`]
      : ['🕑 Départ', event.timePending ? 'à confirmer' : hhmm(event.startsAt)]
  );
  if (type === 'Gridfest') facts.push(['🎙️', plural(event.streamers?.length || 0, 'streamer')]);
  else if (event.capacity) {
    const full = event.entered >= event.capacity,
      waiting = Math.max(0, event.entered - event.capacity);
    facts.push(['👥', `${Math.min(event.entered, event.capacity)} / ${event.capacity}`, waiting ? `· ${waiting} en attente` : '']);
    if (full) chips.push(['COMPLET', 'red']);
  } else if (event.entered) facts.push(['👥', String(event.entered), event.entered > 1 ? 'inscrits' : 'inscrit']);
  // Rounds one after the other: each after the previous one's practice, qualifying and race.
  if (rounds.length > 1 && !event.rally) {
    let at = Number(event.startsAt);
    rounds.forEach((round: Row, index: number) => {
      // The time shown is the race's own start, after its practice and qualifying (2026-11-07).
      const race = at + ((Number(round.practice) || 0) + (Number(round.qualifying) || 0)) * 60000;
      lines.push({
        time: event.timePending ? '' : hhmm(race),
        label: `Manche ${index + 1}`,
        text: [
          circuits.length > 1 && [flagEmoji(round.circuit), roundCircuit(round)].filter(Boolean).join(' '),
          round.durationMinutes && `Course de ${durationLabel(round.durationMinutes)}`,
          [round.practice && `essais ${round.practice} min`, round.qualifying && `qualif ${round.qualifying} min`]
            .filter(Boolean)
            .join(' + ')
        ]
          .filter(Boolean)
          .join(' · ')
      });
      at += ((Number(round.practice) || 0) + (Number(round.qualifying) || 0) + (Number(round.durationMinutes) || 0)) * 60000;
    });
  }
  return {
    sim,
    name: event.name,
    url,
    logo: event.logoUrl || '',
    chips,
    facts,
    lines,
    streamers:
      type === 'Gridfest'
        ? (event.streamers || []).map((item: Row) => ({
            name: item.name,
            logo: item.logoUrl || '',
            entered: item.entered,
            capacity: item.capacity
          }))
        : null
  };
}
function streamBlock(event: Row, url: string, streamer: string) {
  const stream = event.stream || {},
    facts: Fact[] = [],
    lines: Row[] = [];
  if (stream.activity) facts.push(['🎮', text(stream.activity)]);
  if (stream.raceTime) facts.push(['🏁 Course à', timeOf(stream.raceTime)]);
  // The streamer is already named first (📺): not twice in the crew's pilots.
  if (stream.crew)
    lines.push({
      time: timeOf(stream.raceTime) || timeOf(stream.streamTime),
      label: crewLabel(stream.crew.crew),
      text: [
        text(stream.crew.eventName),
        ...(stream.crew.pilots || []).map(text).filter((pilot: string) => pilot.toLowerCase() !== text(streamer).toLowerCase())
      ]
        .filter(Boolean)
        .join(' · '),
      star: streamer
    });
  return {
    sim: 'stream',
    icon: '🎙️',
    name: event.name,
    url,
    logo: stream.logoUrl || '',
    chips: [],
    facts,
    lines,
    note: shortNote(stream.description)
  };
}
function raceBlock(race: Row, url: string) {
  const sim = String(race.circuit || '').startsWith('iracing-') ? 'iracing' : 'lmu';
  const kind =
    race.eventType === 'lmu'
      ? 'CHAMPIONNAT'
      : race.official
        ? sim === 'iracing'
          ? 'SPÉCIALE'
          : 'OFFICIELLE'
        : race.eventType === 'private'
          ? 'PRIVÉE'
          : '';
  const facts = [[pin(race.circuit), text(circuitNames.get(race.circuit) || race.circuit || 'Circuit à préciser')]];
  if (race.durationMinutes) facts.push(['⏱️', durationLabel(race.durationMinutes)]);
  const departures = race.departures || [];
  const last = departures.at(-1);
  // A race that ends another day (24 h): when.
  if (last?.endsAt && !last.timePending && shortDay.format(last.endsAt) !== shortDay.format(last.startsAt))
    facts.push(['🏁 fin', `${weekday.format(last.endsAt)} ${hhmm(last.endsAt)}`]);
  // One time per start, then its crews (2026-11-07: « 14H00 » was repeated before each crew).
  const lines = departures.flatMap((departure: Row) =>
    (departure.crews || [])
      .filter((crew: Row) => crew.pilots?.length)
      .map((crew: Row, index: number) => ({
        time: departure.timePending ? '' : hhmm(departure.startsAt),
        same: index > 0,
        label: crewLabel(crew.name),
        text: crew.pilots.map(text).join(' · ')
      }))
  );
  return {sim, name: race.name, url, logo: race.logoUrl || '', chips: kind ? [[kind, 'grey']] : [], facts, lines};
}

// The poster of the day. items: [{kind:'event'|'stream'|'race', data, url}]. site: {name, url, bannerUrl, streamUrl,
// streamName, streams:[{item, time}]}. live: items are the stream's; rest: the day's other races, below them.
export function posterModel(
  items: Row[],
  site: Site,
  {live = false, timestamp = Date.now(), rest = []}: {live?: boolean; timestamp?: number; rest?: Row[]} = {}
) {
  const own = items.find((item: Row) => item.kind === 'event' && item.data.streamUrl)?.data;
  const streamUrl =
    items.find((item: Row) => item.kind === 'stream' && item.data.stream?.streamUrl)?.data.stream.streamUrl ||
    own?.streamUrl ||
    site.streamUrl ||
    '';
  const channel = URL.canParse(streamUrl) ? new URL(streamUrl).pathname.split('/').filter(Boolean)[0] || '' : '';
  const streamer = text(
    items.find((item: Row) => item.kind === 'stream' && item.data.stream?.streamerName)?.data.stream.streamerName ||
      own?.streamerName ||
      (own ? '' : site.streamName) ||
      channel
  );
  const block = (item: Row) =>
    item.kind === 'race'
      ? raceBlock(item.data, item.url)
      : item.kind === 'stream'
        ? streamBlock(item.data, item.url, streamer)
        : eventBlock(item.data, item.url);
  // A streamed race below the stream keeps its live time (no stream link set: it is not one of the stream's races).
  const others = (list: Row[]) =>
    list.map((item: Row) => {
      const result: Row = block(item),
        time = timeOf((site.streams || []).find(stream => stream.item === item.data?.id)?.time);
      if (time && result.sim !== 'stream') result.facts.push(['📺 Stream', time]);
      return result;
    });
  const shown = live ? items.slice(0, MAX_BLOCKS) : [],
    below = (live ? rest : items).slice(0, MAX_BLOCKS - shown.length);
  const blocks = live ? shown.map(block) : others(below);
  const model: Row = {
    day: longDay.format(timestamp).toUpperCase(),
    blocks,
    more: Math.max(0, items.length + (live ? rest.length : 0) - shown.length - below.length),
    live
  };
  if (!live) {
    // The day alone: the message is the announcement (Nathan, 2026-11-03: « on sait que c’est une annonce »).
    model.head = `📅 ${model.day}`;
    if (site.accent) model.accent = site.accent;
    return model;
  }
  model.rest = others(below);
  const times = [
    ...new Set(
      items
        .map((item: Row) =>
          item.kind === 'stream'
            ? item.data.stream?.streamTime || item.data.stream?.raceTime
            : (site.streams || []).find(stream => stream.item === item.data.id)?.time
        )
        .map(timeOf)
        .filter(Boolean)
    )
  ].sort();
  const gridfest = items.length === 1 && Boolean((blocks[0] as Row).streamers);
  Object.assign(model, {
    banner: site.bannerUrl || '',
    platform: streamPlatform(streamUrl),
    streamUrl,
    streamer,
    // An endurance on the stream's poster is one the streamer drives (« Je streame ce départ »).
    driving: items.some((item: Row) => item.data.stream?.crew || item.kind === 'race')
  });
  if (gridfest)
    Object.assign(model, {
      gridfest: true,
      big: `GRIDFEST ${hhmm(items[0].data.startsAt).toUpperCase()}`,
      who: `${times[0] ? `stream dès <b>${html(times[0])}</b> · ` : ''}pilote pour ton streamer`
    });
  else
    Object.assign(model, {
      big: times.length ? `STREAM${times.length > 1 ? 'S' : ''} ${times.join(' & ').toUpperCase()}` : 'STREAM',
      who: streamer ? `avec <b>${html(streamer)}</b>${model.driving ? ' au volant' : ''}` : ''
    });
  return model;
}

const CSS = `*{box-sizing:border-box;margin:0}body{width:720px;font-family:"Barlow Condensed","Noto Sans","DejaVu Sans",Arial,sans-serif;color:#fff;background:#0b0d12}
.card{width:720px;background:linear-gradient(180deg,#141821,#0b0d12);border-left:10px solid var(--c)}
.ban{display:block;width:710px;height:177px;object-fit:cover}.in{padding:26px 30px 30px;position:relative}
.top{font-weight:800;letter-spacing:2px;font-size:22px;line-height:1.5;color:var(--t)}
.dot{display:inline-block;margin-right:10px;width:14px;height:14px;border-radius:50%;background:#ff4d6d;box-shadow:0 0 18px #ff4d6d}.day{color:#9aa0b0;font-weight:600;margin-left:10px}
.big{font-size:69px;font-weight:900;line-height:1.05;margin-top:10px;letter-spacing:-1px;max-width:520px}
.gf .big{font-size:55px;background:linear-gradient(90deg,#ffcf4d,#ff7b00);-webkit-background-clip:text;color:transparent}
.who{font-size:30px;max-width:520px;font-weight:600;color:#d7d9e0}.who b{color:#b78bff}.gf .who b{color:#ffcf4d}
.logo{position:absolute;right:26px;top:20px;width:130px;height:130px;object-fit:contain}
/* One frame only: the rendez-vous are rows split by a line (Nathan, 2026-11-03: « un cadre dans le cadre »). */
.blk{margin-top:16px;padding:20px 0 4px;border-top:1px solid rgba(255,255,255,.12);position:relative}
/* The event's logo takes the free column on the right of its title and facts; the lines below use the whole width
   (Nathan, 2026-11-03). */
.hd{display:flex;gap:18px;align-items:center}.tx{flex:1;min-width:0}
.blk .lg{flex:none;width:150px;height:150px;object-fit:contain}
.name{font-size:37px;font-weight:800;overflow-wrap:anywhere}
.row{display:flex;gap:14px;margin-top:12px;align-items:center;flex-wrap:wrap}
.chip{background:var(--rc);padding:5px 14px;border-radius:8px;font-weight:800;font-size:21px;letter-spacing:1px}
.chip.outline{background:transparent;border:2px solid var(--rc)}.chip.grey{background:#3a3f4b}.chip.red{background:#b91c1c}
.fact{font-size:26px;color:#c9ccd6}.fact b{color:#fff}.track-flag{width:1.35em;height:.9em;border-radius:3px;vertical-align:-.08em}.note{margin-top:10px;font-size:25px;color:#c9ccd6;font-style:italic}
.line{display:flex;align-items:center;gap:18px;margin-top:14px}
.time{background:#fff;color:#0b0d12;font-weight:900;font-size:25px;border-radius:8px;padding:4px 12px;min-width:92px;text-align:center;flex:none}
.time.same{visibility:hidden}.time.tbd{background:#3a3f4b;color:#fff;font-size:18px;line-height:1.1}
.cn{font-size:26px;font-weight:800;min-width:120px;flex:none}.pi{font-size:23px;color:#c9ccd6}.pi b{color:#b78bff}
.also{margin-top:34px;font-weight:800;letter-spacing:2px;font-size:22px;color:#ffb35c}
.also+.blk{margin-top:8px}
.more{margin-top:14px;font-size:25px;color:#9aa0b0;font-weight:700}
.grid{display:grid;grid-template-columns:1fr;gap:14px;margin-top:18px}
.st{display:flex;align-items:center;justify-content:space-between;background:rgba(255,123,0,.12);border:2px solid #ff7b00;border-radius:12px;padding:8px 20px 8px 10px}
.st.full{border-color:#555}.st span{display:flex;align-items:center;gap:16px;font-size:32px;font-weight:800}.st img{width:80px;height:80px}
.st em{font-style:normal;font-size:28px;font-weight:800;color:#ffcf4d}.st.full em{color:#9aa0b0}`;
const factHtml = ([label, strong, after]: Fact) =>
  `<span class=fact>${drawFlags(html(label))} <b>${html(strong)}</b>${after ? ` ${html(after)}` : ''}</span>`;
function blockHtml(block: Row) {
  const [simLabel, color] = SIMS[block.sim] || SIMS.lmu;
  const color2 = block.streamers ? GRIDFEST : color;
  const lines = block.lines
    .slice(0, MAX_LINES)
    .map(
      (
        line: Row
      ) => `<div class=line><span class="time${line.same ? ' same' : line.time ? '' : ' tbd'}">${line.time ? html(line.time.toUpperCase()) : 'HORAIRE<br>À CONFIRMER'}</span>
<span class=cn>${html(line.label)}</span><span class=pi>${line.star ? `<b>📺 ${html(line.star)}</b>${line.text ? ' · ' : ''}` : ''}${drawFlags(html(line.text))}</span></div>`
    )
    .join('');
  const more =
    block.lines.length > MAX_LINES ? `<div class=more>+ ${block.lines.length - MAX_LINES} autres équipages sur le site</div>` : '';
  const streamers = block.streamers
    ? `<div class=grid>${block.streamers
        .map((item: Row) => {
          const full = item.capacity && item.entered >= item.capacity;
          return `<div class="st${full ? ' full' : ''}"><span>${/^(https:|data:image\/)/.test(item.logo) ? `<img src="${html(item.logo)}">` : '🎙️'}${html(item.name)}</span><em>${full ? 'COMPLET' : `${Math.min(item.entered, item.capacity)} / ${item.capacity}`}</em></div>`;
        })
        .join('')}</div>`
    : '';
  return `<div class=blk style="--rc:${color2}"><div class=hd><div class=tx>
<div class=name>${block.icon ? `${block.icon} ` : ''}${html(block.name)}</div>
<div class=row><span class=chip>${html(block.sim === 'stream' ? 'STREAM' : simLabel.toUpperCase())}</span>${block.chips.map(([label, kind]: Fact) => `<span class="chip ${kind}">${html(label)}</span>`).join('')}${block.facts.map(factHtml).join('')}</div>
${block.note ? `<div class=note>${html(block.note)}</div>` : ''}</div>${/^(https:|data:image\/)/.test(block.logo || '') ? `<img class=lg src="${html(block.logo)}" onerror="this.remove()">` : ''}</div>${lines}${more}${streamers}</div>`;
}
// The day's poster without a stream, for a community without a colour of its own.
export const POSTER_ORANGE = '#e8792b';
// The poster's page, for the browser. Pictures: https addresses (the site's) or inline ones only.
export function posterHtml(model: Row) {
  const accent = model.gridfest ? GRIDFEST : model.live ? '#9146ff' : model.accent || POSTER_ORANGE;
  const title = model.live ? (model.gridfest ? '#ffcf4d' : '#ff4d6d') : model.accent ? accentLook(model.accent).text : '#ffb35c';
  const top = model.live
    ? model.gridfest
      ? '🎉 C’EST LE GRIDFEST'
      : `AUJOURD’HUI SUR ${html(model.platform).toUpperCase()}`
    : html(model.head);
  const logo =
    model.gridfest && model.blocks[0]?.logo ? `<img class=logo src="${html(model.blocks[0].logo)}" onerror="this.remove()">` : '';
  const blocks = model.gridfest ? model.blocks.map((block: Row) => ({...block, logo: ''})) : model.blocks;
  return `<!doctype html><html lang=fr><meta charset=utf-8><style>${CSS}</style><body><div class="card${model.gridfest ? ' gf' : ''}" style="--c:${accent};--t:${title}">
${model.live && /^https:/.test(model.banner) ? `<img class=ban src="${html(model.banner)}" onerror="this.remove()">` : ''}<div class=in>${logo}
<div class=top>${top}${model.live ? `<span class=day>· ${html(model.day)}</span>` : ''}</div>
${model.big ? `<div class=big>${html(model.big)}</div>` : ''}${model.who ? `<div class=who>${model.who}</div>` : ''}
${blocks.map(blockHtml).join('')}${model.rest?.length ? `<div class=also>AUSSI AUJOURD’HUI</div>${model.rest.map(blockHtml).join('')}` : ''}${model.more ? `<div class=more>+ ${plural(model.more, 'autre rendez-vous')} sur le site</div>` : ''}</div></div></body></html>`;
}

// The same poster as text (the fallback): Discord titles, the sim and type as `étiquettes`, the pilots in small.
export function posterText(model: Row) {
  const block = (item: Row) => {
    const [simLabel] = SIMS[item.sim] || SIMS.lmu;
    const title = item.url ? `[${md(item.name)}](${item.url})` : md(item.name);
    const tags = [item.sim === 'stream' ? 'Stream' : simLabel, ...item.chips.map(([label]: Fact) => label)]
      .map(label => `\`${text(label).replace(/`/g, '')}\``)
      .join(' ');
    const facts = item.facts
      .map(([label, strong, after]: Fact) => [label, `**${md(strong)}**`, after && md(after)].filter(Boolean).join(' '))
      .join(' · ');
    const lines = item.lines
      .slice(0, MAX_LINES)
      .map(
        (line: Row) =>
          `${line.same ? '↳' : `**${line.time || 'Horaire à confirmer'}** ·`} ${md(line.label)}${line.star || line.text ? `\n-# ${[line.star && `📺 ${md(line.star)}`, md(line.text)].filter(Boolean).join(' · ')}` : ''}`
      );
    if (item.lines.length > MAX_LINES) lines.push(`-# + ${item.lines.length - MAX_LINES} autres équipages sur le site`);
    const streamers = (item.streamers || []).map(
      (s: Row) =>
        `🎙️ **${md(s.name)}** · ${s.capacity && s.entered >= s.capacity ? 'complet' : `${Math.min(s.entered, s.capacity)} / ${s.capacity}`}`
    );
    return [
      `### ${item.icon ? `${item.icon} ` : ''}${title}`,
      [tags, facts].filter(Boolean).join(' · '),
      item.note && `*${md(item.note)}*`,
      ...lines,
      ...streamers
    ]
      .filter(Boolean)
      .join('\n');
  };
  const head = model.live
    ? [
        `# ${model.gridfest ? '🎉' : '📺'} ${
          model.gridfest
            ? model.big.replace('GRIDFEST', 'Gridfest')
            : model.big
                .replace(/^STREAMS?/, (match: string) => (match === 'STREAMS' ? 'Streams à' : 'Stream à'))
                .replace(' & ', ' et ')
                .toLowerCase()
                .replace(/^streams? à/, (match: string) => match[0].toUpperCase() + match.slice(1))
        }`,
        model.streamer && !model.gridfest
          ? `**avec ${model.streamUrl ? `[${md(model.streamer)}](${model.streamUrl})` : md(model.streamer)}${model.driving ? ' au volant' : ''}**`
          : model.gridfest
            ? '**Pilote pour ton streamer**'
            : ''
      ]
        .filter(Boolean)
        .join('\n')
    : `## ${model.head.replace(/^(\S+) (.+)$/, (all: string, icon: string, words: string) => `${icon} ${words.charAt(0)}${words.slice(1).toLowerCase()}`)}`;
  const rest = model.rest?.length ? ['## Aussi aujourd’hui', ...model.rest.map(block)] : [];
  return [head, ...model.blocks.map(block), ...rest, model.more ? `-# + ${plural(model.more, 'autre rendez-vous')} sur le site` : '']
    .filter(Boolean)
    .join('\n\n')
    .slice(0, 4000);
}

const base64 = (bytes: Uint8Array & {toBase64?: () => string}) => {
  if (typeof bytes.toBase64 === 'function') return bytes.toBase64();
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
};
// The site's own pictures (banner, event logos) put inside the page: Cloudflare's browser does not get them from the
// site itself (a test on 2026-11-01 came back without the banner).
async function inlineImage(env: Env, community: Community | null, origin: string, address: string) {
  try {
    const url = new URL(address.replace(/&amp;/g, '&'));
    if (!origin || url.origin !== new URL(origin).origin) return null;
    let bytes, type;
    if (url.pathname === '/api/community/banner' && community?.id) {
      const row = await env.DB.prepare('SELECT image, content_type FROM community_banners WHERE community_id=?').bind(community.id).first();
      if (!row) return null;
      bytes = new Uint8Array(row.image);
      type = row.content_type;
    } else if (url.pathname.startsWith('/images/') && env.ASSETS) {
      const response = await env.ASSETS.fetch(new Request(new URL(url.pathname, origin)));
      if (!response.ok) return null;
      bytes = new Uint8Array(await response.arrayBuffer());
      type = response.headers.get('content-type') || '';
    } else return null;
    return /^image\/(png|jpeg|webp|gif)$/.test(String(type).split(';')[0]) && bytes.length < 2_000_000
      ? `data:${String(type).split(';')[0]};base64,${base64(bytes)}`
      : null;
  } catch {
    return null;
  }
}

// The poster's font (Nathan, 2026-11-03: police 4, « Barlow Condensed », 15 % plus grande), put inside the page like
// the pictures: Cloudflare's browser does not have it.
export const POSTER_FONTS = [400, 600, 700, 800, 900].map(weight => ({
  weight,
  path: `/images/fonts/barlow-condensed-latin-${weight}-normal.woff2`
}));
export const fontFaces = (fonts: Row[]) =>
  fonts
    .map(
      ({weight, data}) =>
        `@font-face{font-family:"Barlow Condensed";font-weight:${weight};src:url(data:font/woff2;base64,${data}) format("woff2")}`
    )
    .join('');
async function posterFontFaces(env: Env, origin: string) {
  if (!env.ASSETS || !origin) return '';
  try {
    const fonts = await Promise.all(
      POSTER_FONTS.map(async ({weight, path}) => {
        const response = await env.ASSETS.fetch(new Request(new URL(path, origin)));
        return response.ok ? {weight, data: base64(new Uint8Array(await response.arrayBuffer()))} : null;
      })
    );
    return fontFaces(fonts.filter(font => font !== null));
  } catch {
    return '';
  }
}

// The picture of a poster from Cloudflare's browser (REST API: CF_ACCOUNT_ID + BROWSER_RENDERING_TOKEN), or null.
// where: {community, origin} of the site, to put its pictures inside the page.
export async function renderPoster(
  env: Env,
  page: string,
  {community = null, origin = ''}: {community?: Community | null; origin?: string} = {}
) {
  const account = String(env.CF_ACCOUNT_ID || '').trim(),
    token = String(env.BROWSER_RENDERING_TOKEN || '').trim();
  if (!account || !token) return null;
  try {
    for (const address of new Set([...page.matchAll(/src="(https:[^"]+)"/g)].map(match => match[1]))) {
      const inline = await inlineImage(env, community, origin, address);
      if (inline) page = page.split(`src="${address}"`).join(`src="${inline}"`);
    }
    page = page.replace('<style>', `<style>${await posterFontFaces(env, origin)}`);
    // A short window: the full-page picture takes the poster's own height (a 600 px window left a short poster half empty).
    const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/browser-rendering/screenshot`, {
      method: 'POST',
      signal: AbortSignal.timeout(45000),
      headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
      body: JSON.stringify({
        html: page,
        viewport: {width: 720, height: 100, deviceScaleFactor: 2},
        gotoOptions: {waitUntil: 'networkidle0', timeout: 20000},
        screenshotOptions: {fullPage: true, type: 'png'}
      })
    });
    if (!response.ok || !String(response.headers.get('content-type') || '').startsWith('image/')) return null;
    const bytes = await response.arrayBuffer();
    return bytes.byteLength > 1000 ? bytes : null;
  } catch {
    return null;
  }
}
