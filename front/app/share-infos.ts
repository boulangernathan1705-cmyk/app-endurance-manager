// What a pilot wants to know before entering, on the shared picture of a race (Nathan 2026-12-30): its sessions, its grid, its
// conditions. The places of the grid, never how many are taken; never the password or the note of the event.
import {TRACK_LIMITS, isTraining, simCatalog, simForEvent} from '../../shared/catalog.ts';
import {shortCircuitName} from '../../shared/circuit-names.ts';
import {durationLabel} from '../../shared/duration.ts';
import {isStream} from '../../shared/stream.ts';
import {calendarWeather} from '../calendar-card-labels.ts';
import type {Row} from '../types.ts';
import {ICONS, RACE_INFO_ICONS, TILE_ICONS, WEATHERS, lineIcon} from './info-icons.ts';

const SKY: Record<string, [icon: string, label: string]> = {
  dry: ['dry', 'Sec'],
  sun: ['dry', 'Soleil'],
  partly: ['mixed', 'Éclaircies'],
  mixed: ['mixed', 'Variable'],
  cloud: ['cloud', 'Nuageux'],
  overcast: ['cloud', 'Couvert'],
  rain: ['rain', 'Pluie'],
  storm: ['storm', 'Orage'],
  random: ['mixed', 'Aléatoire']
};
export interface RaceInfo {
  icon: string;
  label: string;
  value: string;
}
export interface RaceRound {
  name: string;
  flag: string;
  format: string;
}
export function raceInfos(race: Row): {tiles: RaceInfo[]; rounds: RaceRound[]} {
  if (isStream(race)) return {tiles: [], rounds: []};
  const details: Row = race.details || {},
    sim = simForEvent(race),
    rally = sim === 'acrally',
    all: Row[] = race.rounds?.length ? race.rounds : [race],
    minutes = (value: unknown) => (Number(value) > 0 ? `${Number(value)} min` : '');
  if (all.length > 1)
    return {
      tiles: [],
      rounds: all.map(round => {
        const id = String(round.circuit || ''),
          known = simCatalog(sim)?.circuits.find(item => item.id === id);
        return {
          name: known?.random
            ? 'Circuit surprise'
            : known
              ? shortCircuitName(id, known.name) || known.name
              : (sim !== 'lmu' && id) || 'À venir',
          flag: rally ? '' : id,
          format: rally ? '' : [round.practice, round.qualifying, round.durationMinutes].filter(Number).join(' · ') + ' min'
        };
      })
    };
  const [round] = all,
    solo = race.format === 'solo',
    weather = solo ? WEATHERS.find(([value]) => value === round.weather)?.[0] : calendarWeather(details)?.kind,
    sky = SKY[weather || ''],
    length = Number(round.durationMinutes || race.durationMinutes) || Number(race.durationHours) * 60 || 0,
    places = Number(race.capacity ?? round.capacity) || 0;
  const tiles: [icon: string, label: string, value: unknown][] = rally
    ? [[lineIcon(ICONS.time), 'Durée', details.rallyEstimatedMinutes && `environ ${details.rallyEstimatedMinutes} min`]]
    : [
        [lineIcon(TILE_ICONS.practice), 'Essais', solo && minutes(round.practice)],
        [lineIcon(TILE_ICONS.qualifying), 'Qualifs', solo && minutes(round.qualifying)],
        [lineIcon(ICONS.time), isTraining(race) ? 'Durée' : 'Course', length && durationLabel(length)]
      ];
  tiles.push(
    [RACE_INFO_ICONS.grid, 'Grille', solo ? places && `${places} places` : details.grid && `${details.grid} voitures`],
    [RACE_INFO_ICONS[sky?.[0]], 'Météo', sky?.[1]],
    [lineIcon(ICONS.fuel), 'Carburant', solo && round.fuel != null && `×${round.fuel}`],
    [RACE_INFO_ICONS.tyres, solo ? 'Usure pneus' : 'Pneus', solo ? round.tyres != null && `×${round.tyres}` : details.tyres],
    [RACE_INFO_ICONS.trackLimits, 'Limites', TRACK_LIMITS[details.trackLimits]],
    [RACE_INFO_ICONS.fairShare, 'Volant partagé', !solo && typeof details.fairShare === 'boolean' && (details.fairShare ? 'Oui' : 'Non')],
    [lineIcon(ICONS.car), 'Voiture', solo && (round.car || round.category)]
  );
  return {
    // Eight at most: two lines of four.
    tiles: tiles
      .filter(([, , value]) => value)
      .map(([icon, label, value]) => ({icon, label, value: String(value)}))
      .slice(0, 8),
    rounds: []
  };
}
