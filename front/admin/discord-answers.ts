// « Discord »: the answers of the admins (server/discord-layout.ts), as they are on the page: what was saved, what is being
// changed, and what is sent. No drawing here.
import type {Row} from '../types.ts';
import {state} from './state.ts';

// The bot's own names on Discord (as server/discord-layout.ts): an emoji in front makes them stand out.
export const BOT_NAMES: Record<string, string> = {
  main: '🏆 Endurance Manager',
  lmu: '🔴 LMU',
  iracing: '🔵 iRacing',
  pit: '🎙️ Pit talk'
};
export const SIM_NAMES: Record<string, string> = {lmu: 'LMU', iracing: 'iRacing'};
export const RACES_CHANNEL = '📅・endurances-de-la-semaine';
export const PING_DAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];

// The answers as saved, or those of a setting made before the questions, or the first ones shown.
export function savedAnswers(): Row {
  const config = state.setup.botRecap,
    modules = state.settings.modules || {},
    crews = state.settings.crews || {},
    general = config?.mode === 'general';
  const answers: Row = config?.layout
    ? {...config.layout}
    : {
        mode: config?.mode || 'events',
        sims: 'all',
        split: false,
        showEvents: modules.soloRaces === true,
        week: {all: general ? config.lmuId || config.iracingId || '' : ''},
        events: general && config.calendarId ? config.calendarId : 'same',
        voices: modules.crewChannels === true,
        pit: crews.voiceCategoryId ? 'existing' : 'bot',
        pitAt: crews.voiceCategoryId || 'top',
        reminders: modules.raceReminders === true
      };
  return {
    ...answers,
    calls: answers.calls || 'thread',
    week: {...answers.week},
    calendarPingDay: answers.calendarPing ? String(answers.calendarPing.day) : '',
    calendarPingTime: answers.calendarPing?.time || '08:00'
  };
}

export const hasEvents = () => state.settings.modules?.soloRaces === true;
export const eventChannel = () => (state.settings.modules?.eventTdzAvailable === true ? '🗓️・calendrier' : 'event-solo-de-la-semaine');
export const simsOf = (answers: Row): string[] => (answers.sims === 'all' ? ['lmu', 'iracing'] : [answers.sims]);
export const apart = (answers: Row) => answers.sims === 'all' && answers.split === true;
// Where the events go: apart, the bot's category is the one of a sim (« LMU » or « iRacing »).
export const eventsPlace = (answers: Row): string =>
  apart(answers) && answers.events === 'bot'
    ? `bot-${simsOf(answers).find(sim => answers.week?.[sim] === 'bot') || 'lmu'}`
    : !apart(answers) && answers.events?.startsWith('bot-')
      ? 'bot'
      : answers.events || '';
export const showsEvents = (answers: Row) =>
  hasEvents() && (answers.mode === 'events' ? answers.showEvents === true : eventsPlace(answers) !== '');
// The categories the bot makes for the races and the week's channels (as server/discord-layout.ts).
export function botCategories(answers: Row): string[] {
  if (answers.mode === 'events') return apart(answers) ? ['lmu', 'iracing'] : ['main'];
  if (apart(answers)) return simsOf(answers).filter(sim => answers.week?.[sim] === 'bot' || eventsPlace(answers) === `bot-${sim}`);
  return [answers.week?.all, eventsPlace(answers)].includes('bot') ? ['main'] : [];
}
// Apart, each sim's channel is « endurances-de-la-semaine »; both just below the same place, they need their own names.
export const weekChannel = (answers: Row, sim: string) => {
  const here = answers.week?.[sim],
    other = answers.week?.[sim === 'lmu' ? 'iracing' : 'lmu'];
  return apart(answers) && answers.mode === 'general' && here && here !== 'bot' && here === other
    ? `📅・endurances-${sim}-de-la-semaine`
    : RACES_CHANNEL;
};

export const isPrivate = (places: Row[], id: string) => places.some(item => item.id === id && item.type === 4 && item.private);
// What is sent. Copying the rights only means something below a private category.
export function layoutOf(answers: Row, places: Row[] | null): Row {
  const text = (name: string) => String(answers[name] ?? '').trim(),
    hidden = (id: string) => !places || isPrivate(places, id);
  const pinged = showsEvents(answers) && text('calendarPingDay');
  return {
    mode: answers.mode,
    sims: answers.sims,
    split: apart(answers),
    showEvents: answers.showEvents === true,
    week: {all: answers.week?.all || '', lmu: answers.week?.lmu || '', iracing: answers.week?.iracing || ''},
    events: eventsPlace(answers),
    under: answers.under || 'top',
    copy: answers.copy === true && hidden(answers.under),
    voices: answers.voices === true,
    pit: answers.pit || 'bot',
    pitAt: answers.pitAt || 'top',
    pitCopy: answers.pitCopy === true && hidden(answers.pitAt),
    reminders: answers.reminders === true,
    announce: text('announce'),
    stream: text('stream'),
    streamName: text('streamName'),
    requests: text('requests'),
    calls: text('calls') || 'thread',
    calendarPingDay: pinged || '',
    calendarPingTime: pinged ? text('calendarPingTime') : ''
  };
}

// The six things the bot does, and the answers each one holds (to say which one is being changed).
export type Task = 'fils' | 'cal' | 'voc' | 'aff' | 'dem' | 'cher';
export const TASKS: Record<Task, {name: string; keys: string[]}> = {
  fils: {name: 'Courses de la semaine', keys: ['mode', 'sims', 'split', 'week', 'under', 'copy']},
  cal: {name: 'Calendrier des events', keys: ['showEvents', 'events', 'calendarPingDay', 'calendarPingTime']},
  voc: {name: 'Vocaux d’équipage', keys: ['voices', 'pit', 'pitAt', 'pitCopy', 'reminders']},
  aff: {name: 'Affiche du jour', keys: ['announce', 'stream', 'streamName']},
  dem: {name: 'Demandes d’équipage', keys: ['requests']},
  cher: {name: 'Recherche de pilotes', keys: ['calls']}
};
const hasThreads = (answers: Row) =>
  answers.mode === 'events' || (apart(answers) ? simsOf(answers).some(sim => answers.week?.[sim]) : Boolean(answers.week?.all));
export const isOn = (task: Task, answers: Row): boolean =>
  ({
    fils: hasThreads(answers),
    cal: showsEvents(answers),
    voc: answers.voices === true,
    aff: Boolean(answers.announce),
    dem: Boolean(answers.requests),
    // In the race's thread by default: nothing without threads.
    cher: answers.calls === 'thread' ? hasThreads(answers) : answers.calls !== 'off'
  })[task];

// A new community: the channels that already have the right name, open to all, where the bot may write.
export function guessAnswers(places: Row[], answers: Row): Row {
  const parent = (item: Row) => places.find(place => place.id === item.parentId);
  const find = (name: RegExp, ready: string) =>
    places.find(item => item.type !== 4 && item[ready] === true && !item.private && !parent(item)?.private && name.test(item.name))?.id;
  const sim = (name: string) => find(new RegExp(`(^|[^a-z])${name}([^a-z]|$)`, 'i'), 'insideReady');
  const lmu = sim('lmu'),
    iracing = sim('iracing'),
    announce = find(/annonce|affiche/i, 'announceReady') || '';
  return {
    ...answers,
    announce,
    ...(lmu && iracing
      ? {mode: 'general', sims: 'all', split: true, week: {all: '', lmu: `in:${lmu}`, iracing: `in:${iracing}`}, events: 'same'}
      : {mode: 'events', sims: 'all', split: false, under: 'top'})
  };
}
