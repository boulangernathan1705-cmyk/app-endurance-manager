// The official LMU programme seen from the planning: the races of a day that a streamer can announce, and what changed
// there since an announcement was made. The programme itself stays in its module (lmu-weekly-solo.mjs).
import type {RaceEvent, Row} from '../types.ts';
import {api, circuitLabel} from './core.ts';
import {championshipStarts, dailyCadence, rankFromRequirement, sessionMinutes, trackTitle, translateRaceName} from './lmu-weekly-solo.ts';
import {timeAt, timeLabel} from '../dates.ts';
import {addDays} from '../../shared/start-times.ts';
import {weeklyRaceStarts} from '../../shared/lmu-schedule.ts';
import {raceNextDay} from '../../shared/stream.ts';

export const LEVELS = [
  ['bronze', 'Bronze'],
  ['silver', 'Argent'],
  ['gold', 'Or']
];
const parisDate = (at: number) =>
  new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit'}).format(at);
const parisClock = (at: number) =>
  new Intl.DateTimeFormat('en-GB', {timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'}).format(at);
// Practice, qualifying and race, to say when the stream ends.
const sessionLength = (series: Row, round = series) => {
  const {practice, quali} = sessionMinutes(series);
  return (Number(practice) || 0) + (Number(quali) || 0) + (Number(round.durationMinutes || series.durationMinutes) || 60);
};

let programme: Promise<any> | null = null,
  readAt = 0;
// Read once for the page, again after ten minutes; null while it cannot be read.
export function officialProgramme() {
  if (!programme || Date.now() - readAt > 600000) {
    readAt = Date.now();
    programme = api('/api/lmu/weekly-solo').catch(() => {
      programme = null;
      return null;
    });
  }
  return programme;
}
// The Dailies of that week by level, and the Hebdo and championship races that start on that day. `all`: those already
// started too (to compare an announcement).
export function racesOfDay(data: any, date: string, {all = false} = {}) {
  const week = (data?.weeks || []).find((item: Row) => item.weekStart <= date && date < addDays(item.weekStart, 7));
  const ofDay = (starts: number[]) => starts.filter(at => parisDate(at) === date && (all || at > Date.now()));
  const text = (circuit: string, starts: number[]) => `${circuit} · ${starts.map(timeAt).join(', ')}`;
  const daily = Object.fromEntries(
    LEVELS.map(([rank, level]) => {
      const group = week?.daily?.[rank];
      return [
        rank,
        (group?.races || []).map((race: Row, index: number) => {
          const name = translateRaceName(race.name || race.title),
            circuit = trackTitle(race);
          return {
            key: `${rank}:${index}`,
            name,
            text: [circuit, dailyCadence(race, group)].filter(Boolean).join(' · '),
            join: {
              kind: 'daily',
              label: `Daily ${level} · ${name}`,
              race: name,
              circuit,
              circuitId: race.circuit || '',
              category: (race.categories || []).join(', '),
              rank
            }
          };
        })
      ];
    })
  );
  const weekly = [week, (data?.weeks || []).find((item: Row) => item.weekStart === addDays(date, -7))].flatMap((item, past) =>
    (item?.weekly || []).flatMap((race: Row, index: number) => {
      const starts = ofDay(weeklyRaceStarts(race, item.weekStart));
      if (!starts.length) return [];
      const name = translateRaceName(race.name || race.title),
        circuit = trackTitle(race);
      return [
        {
          key: `weekly:${past}${index}`,
          name,
          text: text(circuit, starts),
          starts: starts.map(parisClock),
          minutes: sessionLength(race),
          join: {
            kind: 'weekly',
            label: `Hebdo · ${name}`,
            race: name,
            circuit,
            circuitId: race.circuit || '',
            category: (race.categories || []).join(', '),
            rank: rankFromRequirement(race.requirement, '')
          }
        }
      ];
    })
  );
  const championships = (data?.season?.soloChampionships || []).flatMap((series: Row, index: number) =>
    (series.rounds || []).flatMap((round: Row) => {
      const starts = ofDay(championshipStarts(series, round, true));
      if (!starts.length) return [];
      const circuit = round.circuit ? circuitLabel(round.circuit, 'lmu') : trackTitle(round);
      return [
        {
          key: `championship:${index}`,
          name: series.name,
          text: text(circuit, starts),
          starts: starts.map(parisClock),
          minutes: sessionLength(series, round),
          join: {
            kind: 'championship',
            label: `${series.name} · Manche ${round.weekNumber || ''}`.trim(),
            race: series.name,
            circuit,
            circuitId: round.circuit || '',
            category: (series.categories || []).join(', '),
            rank: rankFromRequirement(series.requirement, 'platinum')
          }
        }
      ];
    })
  );
  return {
    daily,
    timed: [...weekly, ...championships],
    known: Boolean(week),
    season: Boolean(data?.season?.soloChampionships?.length) && !(data.season.endDate < date)
  };
}
// The day of the race announced: the next morning when the stream starts before midnight and the race after.
export const raceDate = (event: RaceEvent) => {
  const {streamTime, raceTime} = event.details || {},
    date = event.departures[0].date;
  return date && raceNextDay(streamTime, raceTime) ? addDays(date, 1) : date;
};
// What the official programme now says otherwise, in a few words, or ''. Not announced yet, or no precise race: nothing.
export function officialChange(event: RaceEvent, data: any) {
  const join = event.details?.join;
  if (!join?.race || !data) return '';
  const {daily, timed, known, season} = racesOfDay(data, raceDate(event)!, {all: true});
  const list = join.kind === 'daily' ? daily[String(join.rank)] || [] : timed;
  if (join.kind === 'championship' ? !season : !known || (join.kind === 'daily' && !list.length)) return '';
  const race = list.find((item: Row) => item.join.label === join.label);
  if (!race) return 'Plus au programme officiel';
  const {raceTime} = event.details;
  if (raceTime && race.starts && !race.starts.includes(raceTime))
    return `Départ officiel changé : ${race.starts.map(timeLabel).join(', ')}`;
  return race.join.circuit !== join.circuit ? `Circuit officiel changé : ${race.join.circuit}` : '';
}
