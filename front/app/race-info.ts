import type {RaceEvent} from '../types.ts';
import {esc} from './core.ts';
import {RACE_INFO_ICONS} from './info-icons.ts';
export {RACE_INFO_ICONS};
import {TRACK_LIMITS, RACE_WEATHERS, RACE_SKIES, WEATHER_SLOTS} from '../../shared/catalog.ts';

// Endurance settings (all optional): track limits, tyres available, cars on track, fair share, forecast weather. On the race
// page each one is an icon with its value; its name is in the info bubble.
// One icon per sky of the LMU weather slots.
const SKY_ICON: Record<string, string> = {
  clear: 'dry',
  lightClouds: 'mixed',
  partlyCloudy: 'mixed',
  mostlyCloudy: 'cloud',
  overcast: 'cloud',
  cloudyDrizzle: 'drizzle',
  cloudyLightRain: 'drizzle',
  overcastLightRain: 'drizzle',
  overcastRain: 'rain',
  overcastHeavyRain: 'rain',
  overcastStorm: 'storm'
};
const TRACK_SHORT: Record<string, string> = {strict: 'Strict', normal: 'Normal'};

export function raceInfoChips(event: RaceEvent) {
  const info = event?.details || {},
    chips = [];
  const chip = (key: string, value: unknown, tip: string, label = '') =>
    chips.push(
      `<span class="race-info-chip" data-tip="${esc(tip)}" aria-label="${esc(tip)}">${RACE_INFO_ICONS[key]}${label ? `<span>${label} ·</span>` : ''}<b>${esc(value)}</b></span>`
    );
  if (TRACK_LIMITS[info.trackLimits || ''])
    chip(
      'trackLimits',
      TRACK_SHORT[info.trackLimits || ''],
      `Limites de piste : ${TRACK_LIMITS[info.trackLimits || ''].toLowerCase()}`,
      'Limites'
    );
  if (info.tyres) chip('tyres', info.tyres, `Pneus disponibles pour la course : ${info.tyres}`, 'Pneus');
  if (info.grid) chip('grid', info.grid, `Voitures sur la piste : ${info.grid}`, 'Grille');
  const slots = (info.weatherSlots || []).slice(0, WEATHER_SLOTS),
    last = slots.findLastIndex((sky: string) => RACE_SKIES[sky]);
  if (last >= 0) {
    const tip = `Météo prévue : ${slots
      .slice(0, last + 1)
      .map((sky: string, index: number) => `${index + 1} ${RACE_SKIES[sky] || '—'}`)
      .join(' · ')}${info.weatherNote ? `. ${info.weatherNote}` : ''}`;
    chips.push(
      `<span class="race-info-chip race-weather-chip" data-tip="${esc(tip)}" aria-label="${esc(tip)}">${slots
        .slice(0, last + 1)
        .map((sky: string) => (RACE_SKIES[sky] ? RACE_INFO_ICONS[SKY_ICON[sky]] : '<i>—</i>'))
        .join('')}</span>`
    );
  } else if (RACE_WEATHERS[info.weather || ''] || info.weatherNote)
    chip(
      RACE_WEATHERS[info.weather || ''] ? info.weather! : 'weather',
      RACE_WEATHERS[info.weather || ''] || 'Météo',
      [
        'Météo prévue',
        RACE_WEATHERS[info.weather || ''] && ` : ${RACE_WEATHERS[info.weather || ''].toLowerCase()}`,
        info.weatherNote && `${RACE_WEATHERS[info.weather || ''] ? '.' : ' :'} ${info.weatherNote}`
      ]
        .filter(Boolean)
        .join('')
    );
  if (typeof info.fairShare === 'boolean')
    chip('fairShare', info.fairShare ? 'Oui' : 'Non', `Partage du volant : ${info.fairShare ? 'activé' : 'désactivé'}`, 'Volant partagé');
  return chips.length ? `<span class="race-info-chips">${chips.join('')}</span>` : '';
}

// Event form, step 1: the settings in a grid, each optional.
export function raceInfoFields(event: RaceEvent | null) {
  const info = event?.details || {};
  const option = (value: unknown, label: string, current?: string) =>
    `<option value="${value}" ${String(current ?? '') === value ? 'selected' : ''}>${label}</option>`;
  const fair = typeof info.fairShare === 'boolean' ? String(info.fairShare) : '';
  return (
    `<div class="race-info-fields" data-format-section="endurance"><span class="form-label">Infos de la course <small>(facultatif)</small></span><div class="race-info-grid">` +
    `<label class="form-label"><span>${RACE_INFO_ICONS.trackLimits}Limites de piste</span><select name="raceTrackLimits">${option('', '—', info.trackLimits)}${Object.entries(
      TRACK_LIMITS
    )
      .map(([key, label]) => option(key, label, info.trackLimits))
      .join('')}</select></label>` +
    `<label class="form-label"><span>${RACE_INFO_ICONS.tyres}Pneus</span><input name="raceTyres" type="number" inputmode="numeric" min="1" max="99" step="1" value="${esc(info.tyres ?? '')}" placeholder="Nombre"></label>` +
    `<label class="form-label"><span>${RACE_INFO_ICONS.grid}Grille</span><input name="raceGrid" type="number" inputmode="numeric" min="1" max="120" step="1" value="${esc(info.grid ?? '')}" placeholder="Voitures"></label>` +
    `<label class="form-label"><span>${RACE_INFO_ICONS.fairShare}Partage du volant <span class="tip-info" tabindex="0" role="button" data-tip="Fair share : chaque pilote de l’équipage doit rouler une part minimale de la course.">ⓘ</span></span><select name="raceFairShare">${option('', '—', fair)}${option('true', 'Activé', fair)}${option('false', 'Désactivé', fair)}</select></label>` +
    `<div class="race-weather-fields"><span class="form-label"><span>${RACE_INFO_ICONS.weather}Météo prévue (créneaux LMU)</span></span><div class="race-weather-slots">${Array.from(
      {length: WEATHER_SLOTS},
      (_, index) =>
        `<label class="race-weather-slot"><small>${index + 1}</small><select name="raceWeatherSlot" aria-label="Météo du créneau ${index + 1}">${option('', '—', info.weatherSlots?.[index])}${Object.entries(
          RACE_SKIES
        )
          .map(([key, label]) => option(key, label, info.weatherSlots?.[index]))
          .join('')}</select></label>`
    ).join('')}</div>` +
    `<input name="raceWeatherNote" maxlength="60" value="${esc(info.weatherNote ?? '')}" placeholder="Précision : pluie possible la nuit" aria-label="Précision météo"></div>` +
    `</div></div>`
  );
}
export function readRaceInfo(form: HTMLFormElement) {
  const value = (name: string) => form.elements[name]?.value || '';
  const fair = value('raceFairShare');
  return {
    trackLimits: value('raceTrackLimits'),
    tyres: value('raceTyres'),
    grid: value('raceGrid'),
    ...(fair ? {fairShare: fair === 'true'} : {}),
    weatherSlots: [...form.querySelectorAll('[name="raceWeatherSlot"]')].map(select => select.value),
    weatherNote: value('raceWeatherNote').trim()
  };
}
export function raceInfoRecap(form: HTMLFormElement) {
  const info = readRaceInfo(form),
    parts = [];
  if (info.trackLimits) parts.push(`Limites ${TRACK_LIMITS[info.trackLimits || ''].toLowerCase()}`);
  if (info.tyres) parts.push(`${info.tyres} pneus`);
  if (info.grid) parts.push(`${info.grid} voitures`);
  if ('fairShare' in info) parts.push(`Partage du volant ${info.fairShare ? 'activé' : 'désactivé'}`);
  const slots = info.weatherSlots.map((sky, index) => sky && `${index + 1} ${RACE_SKIES[sky].toLowerCase()}`).filter(Boolean);
  if (slots.length || info.weatherNote)
    parts.push(`Météo${slots.length ? ` ${slots.join(', ')}` : ''}${info.weatherNote ? ` (${info.weatherNote})` : ''}`);
  return parts.join(' · ');
}
