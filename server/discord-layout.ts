// The « Discord » setting asked question by question (Administration → Modules), and what it means on the server.
// layout: the admins' answers (community_recap_settings.layout, JSON). cats: the categories the bot made for it.
//   mode: 'events' (une catégorie par course) or 'general' (récap de la semaine + pit talk)
//   sims: 'all', 'lmu' or 'iracing'; split: LMU and iRacing apart (only with both)
//   under: where the bot's categories go ('top' or a category)
//   events mode: # endurances-de-la-semaine (always: each race has its thread there) and showEvents, the channels of the
//     bot's category (« Endurance Manager », or « LMU » and « iRacing »)
//   general mode: week.all (together) or week.lmu / week.iracing (apart), events: where each goes, a place being
//     '' (not shown), 'bot' (in the bot's category), a channel / category of the server (the bot's channel goes just below)
//     or 'in:' + a text channel of the server (written in it, after the messages already there);
//     events may also be 'same' (with the endurances); apart, 'bot' means the sim's own category (« LMU » or « iRacing »),
//     and the events go in one of them ('bot-lmu' / 'bot-iracing')
//   voices, pit ('bot': the bot makes « Pit talk » just below pitAt, 'existing': in the category pitAt), reminders
//   copy / pitCopy: the bot's categories / « Pit talk » take the rights of the category they sit under (private like it)
//   announce: the text or announcement channel of the morning announcement (server/discord-announce.ts), '' for none
//   stream: the community's stream, linked in the intro of the announcement, '' for none
//   requests: the text channel where the bot posts the pilots' crew requests (server/crew-request-discord.ts), '' for none
//   calls: where « Chercher un pilote » is posted (server/crew-calls.ts): a text channel, 'off', absent for the race's thread
//   calendarPing: {day:1 (Monday) … 7 (Sunday), time:'HH:MM', from}, the weekly @everyone under the calendar
//     (server/discord-calendar-ping.ts); absent for none
// Discord shows every name in the same size: an emoji in front makes the bot's own stand out (custom emojis are not allowed
// in names).
import type {Form, Layout} from './types.ts';
export const CATEGORY_NAMES: Record<string, string> = {
  main: '🏆 Endurance Manager',
  lmu: '🔴 LMU',
  iracing: '🔵 iRacing',
  pit: '🎙️ Pit talk'
};
export const WEEK_EMOJI = '📅・';
// The names shown on Discord where they differ from the channel's first name (its topic keeps the first: found again, renamed).
const SHOWN: Record<string, string> = {'event-tdz-de-la-semaine': '🗓️・calendrier'};
const SIMS: Record<string, string[]> = {all: ['lmu', 'iracing'], lmu: ['lmu'], iracing: ['iracing']};
const ID = /^\d{15,22}$/,
  INSIDE = /^in:\d{15,22}$/;
const bad = (message: string) => Object.assign(new Error(message), {status: 400});

export function parseLayout(value: any) {
  try {
    const layout = typeof value === 'string' ? (value ? JSON.parse(value) : null) : value;
    return layout && typeof layout === 'object' ? layout : null;
  } catch {
    return null;
  }
}
export function parseCategories(value: any) {
  try {
    const cats = JSON.parse((value || '{}') as string);
    return cats && typeof cats === 'object' ? cats : {};
  } catch {
    return {};
  }
}

// The answers as sent by the page: checked and normalised (an unknown place is refused, not ignored).
export function layoutInput(input: Form) {
  const mode = input?.mode;
  if (!['events', 'general'].includes(mode)) throw bad('Choisis comment ranger les courses.');
  const sims = SIMS[input.sims] ? input.sims : null;
  if (!sims) throw bad('Choisis les simus à afficher.');
  const category = (value: unknown, label: string) => {
    if (value === 'top') return 'top';
    if (!ID.test(String(value || ''))) throw bad(`Choisis ${label}.`);
    return String(value);
  };
  const place = (value: unknown, extra: string[] = []) => {
    const text = String(value ?? '').trim();
    if (!text || text === 'bot' || extra.includes(text) || ID.test(text) || INSIDE.test(text)) return text;
    throw bad('Choisis un endroit sur le serveur Discord de cette communauté.');
  };
  const split = sims === 'all' && input.split === true;
  const layout: Layout = {v: 1, mode, sims, split, voices: input.voices === true, reminders: input.reminders === true};
  if (mode === 'events') Object.assign(layout, {showWeek: true, showEvents: input.showEvents === true});
  else {
    layout.week = split ? {lmu: place(input.week?.lmu), iracing: place(input.week?.iracing)} : {all: place(input.week?.all)};
    layout.events = place(input.events, ['same', 'bot-lmu', 'bot-iracing']);
    // Apart, the bot makes one category per sim: the events go in one of them; together, in « Endurance Manager ».
    layout.events = eventsPlace(layout);
    if (layout.voices) {
      layout.pit = input.pit === 'existing' ? 'existing' : 'bot';
      layout.pitAt = category(input.pitAt, layout.pit === 'bot' ? 'sous quelle catégorie créer « Pit talk »' : 'la catégorie des vocaux');
    }
  }
  if (wantedCategories(layout).some(key => key !== 'pit')) layout.under = category(input.under, 'où placer la catégorie du bot');
  // Private like the category they sit under (its rights copied), or open to all.
  if (layout.under && layout.under !== 'top' && input.copy === true) layout.copy = true;
  if (layout.pit === 'bot' && layout.pitAt !== 'top' && input.pitCopy === true) layout.pitCopy = true;
  const announce = String(input.announce ?? '').trim();
  if (announce && !ID.test(announce)) throw bad('Choisis le salon de l’annonce du jour.');
  if (announce) layout.announce = announce;
  // The stream linked in the intro of the announcement (a Twitch, YouTube… address), '' for none.
  const stream = String(input.stream ?? '').trim();
  if (stream && (!/^https:\/\/[^\s<>"]{3,300}$/.test(stream) || !URL.canParse(stream)))
    throw bad('Colle l’adresse complète du stream, en https://.');
  if (announce && stream) layout.stream = stream;
  const streamName = String(input.streamName ?? '').trim();
  if (streamName.length > 80) throw bad('Le nom du streamer est limité à 80 caractères.');
  if (announce && stream && streamName) layout.streamName = streamName;
  // « Demander un équipage »: each request posted there, without a ping.
  const requests = String(input.requests ?? '').trim();
  if (requests && !ID.test(requests)) throw bad('Choisis le salon des demandes d’équipage.');
  if (requests) layout.requests = requests;
  // « Chercher un pilote »: in the race's thread unless a channel, or nothing, is chosen.
  const calls = String(input.calls ?? '').trim();
  if (calls && calls !== 'thread' && calls !== 'off' && !ID.test(calls)) throw bad('Choisis le salon de la recherche de pilotes.');
  if (calls && calls !== 'thread') layout.calls = calls;
  const ping = calendarPingInput(input.calendarPingDay, input.calendarPingTime);
  if (ping) layout.calendarPing = ping;
  return layout;
}
// « Prévenir @everyone du calendrier ? »: a day (1 Monday … 7 Sunday) and an hour, or null for « Ne pas prévenir ».
export function calendarPingInput(day: string, time: string) {
  const number = Number(day);
  if (!day || !Number.isInteger(number) || number < 1 || number > 7) return null;
  const text = String(time || '').trim();
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(text)) throw bad('Choisis l’heure du ping du calendrier.');
  return {day: number, time: text};
}

const eventsPlace = (layout: Layout) =>
  layout.split && layout.events === 'bot'
    ? `bot-${SIMS.all.find(sim => layout.week?.[sim] === 'bot') || 'lmu'}`
    : !layout.split && layout.events?.startsWith('bot-')
      ? 'bot'
      : layout.events || '';
// The bot's categories for the week's channels: « Endurance Manager », or « LMU » and « iRacing » when the sims are apart.
const weekCategories = (layout: Layout) =>
  layout.split
    ? SIMS.all.filter(sim => layout.week?.[sim] === 'bot' || eventsPlace(layout) === `bot-${sim}`)
    : [...Object.values(layout.week || {}), eventsPlace(layout)].includes('bot')
      ? ['main']
      : [];
// The categories the bot makes for these answers.
export function wantedCategories(layout: Layout | null) {
  if (!layout) return [];
  const keys = layout.mode === 'events' ? (layout.split ? [...SIMS.all] : ['main']) : weekCategories(layout);
  if (layout.mode === 'general' && layout.voices && layout.pit === 'bot') keys.push('pit');
  return keys;
}

// Apart, each sim's channel is « endurances-de-la-semaine » in its place; both in the same place, « endurances-lmu-de-la-semaine »
// and « endurances-iracing-de-la-semaine ».
function weekChannel(layout: Layout, sim: string) {
  const here = layout.week?.[sim],
    other = layout.week?.[sim === 'lmu' ? 'iracing' : 'lmu'];
  return here && here !== 'bot' && here === other ? `endurances-${sim}-de-la-semaine` : 'endurances-de-la-semaine';
}
// What goes where: the week's messages (kind, the channel's place and name), the category each sim's races go under,
// and the category of the voices. eventChannel: the name of the events' channel (after the community's module).
// Un message de la semaine et le salon où il va.
interface WeekPlace {
  kind: string;
  destination: string;
  channel: string;
  sim: string | null;
  topic: string;
  inside?: boolean;
}
export function layoutPlan(
  layout: Layout,
  cats: Record<string, string>,
  {eventChannel = 'event-solo-de-la-semaine', calendar = true} = {}
) {
  const sims = SIMS[layout.sims] || SIMS.all,
    filter = layout.sims === 'all' ? null : layout.sims;
  const week: WeekPlace[] = [],
    anchors: Record<string, string> = {lmu: '', iracing: ''};
  const add = (kind: string, destination: string, channel: string, sim: string | null = null) => {
    if (!destination || (!calendar && kind.startsWith('calendar'))) return;
    // In a channel of the server: written there, no channel of the bot.
    if (INSIDE.test(destination)) return week.push({kind, destination: destination.slice(3), inside: true, channel: '', sim, topic: ''});
    week.push({
      kind,
      destination,
      channel: SHOWN[channel] || (channel.startsWith('endurances') ? WEEK_EMOJI + channel : channel),
      sim,
      topic: channel
    });
  };
  if (layout.mode === 'events') {
    const groups = layout.split ? sims.map((sim: string) => ({cat: cats[sim], sims: [sim]})) : [{cat: cats.main, sims}];
    for (const group of groups) {
      if (!group.cat) continue;
      for (const sim of group.sims) anchors[sim] = group.cat;
      for (const sim of group.sims) add(sim, group.cat, 'endurances-de-la-semaine');
      if (layout.showEvents)
        layout.split
          ? add(`calendar:${group.sims[0]}`, group.cat, eventChannel, group.sims[0])
          : add('calendar', group.cat, eventChannel, filter);
    }
  } else {
    const at = (value?: string, sim: string | null = null) =>
      value === 'bot' ? (sim ? cats[sim] : cats.main) || '' : value?.startsWith('bot-') ? cats[value.slice(4)] || '' : value || '';
    const races = layout.split
      ? sims.map((sim: string) => ({sims: [sim], at: at(layout.week?.[sim], sim), channel: weekChannel(layout, sim)}))
      : [{sims, at: at(layout.week?.all), channel: 'endurances-de-la-semaine'}];
    for (const group of races) for (const sim of group.sims) add(sim, group.at, group.channel);
    if (layout.events === 'same')
      for (const group of races)
        layout.split
          ? add(`calendar:${group.sims[0]}`, group.at, group.channel, group.sims[0])
          : add('calendar', group.at, group.channel, filter);
    else add('calendar', at(eventsPlace(layout)), eventChannel, filter);
  }
  const voiceCategory =
    layout.mode === 'events'
      ? cats.main || cats.lmu || cats.iracing || null
      : !layout.voices
        ? null
        : layout.pit === 'bot'
          ? cats.pit || null
          : layout.pitAt === 'top'
            ? null
            : layout.pitAt || null;
  return {week, anchors, voiceCategory};
}

// The places the admins chose on their server (to check the bot's rights there).
export function chosenPlaces(layout: Layout) {
  const ids = [layout.under, layout.pitAt, ...Object.values(layout.week || {}), layout.events].filter(
    value => ID.test(String(value || '')) || INSIDE.test(String(value || ''))
  );
  return [...new Set(ids)];
}
