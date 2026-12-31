// Solo races: one entry per driver, limited places with a waiting list, one or two rounds and an
// OPEN / SAFE access. They reuse the race cards, the race page and the registration window; this module
// only holds what differs from endurance events.
import type {Departure, RaceEvent, Registration, Row} from '../types.ts';
import {circuitDrawing} from './solo-look.ts';
import {state, tdzEvent, esc, pilotNameTip, button, can, logo, badge, categories} from './core.ts';
import {SIMS, simCatalog, simForEvent, eventLogoName, isTraining, trainingSpan} from '../../shared/catalog.ts';
import {trackFlag} from '../../shared/circuit-flags.ts';
import {isGrindfest} from '../../shared/grindfest.ts';
import {enduranceArtwork, endurancePanoramaClass, eventBackdrop} from '../endurance-card.ts';
import {ICONS, TILE_ICONS, WEATHERS} from './info-icons.ts';
import {pilotName} from './pilot-card.ts';
export {WEATHERS};
import {RANK_LABEL} from './race-card.ts';
import {initials} from '../discord-display-identity.ts';
import {streamMark} from './stream-mark.ts';
import {
  isStream,
  streamUrl,
  streamDetails,
  hourLabel,
  streamPlatform,
  streamSpan,
  streamDuringEndurance,
  streamJoin,
  joinableStream
} from '../../shared/stream.ts';

export const ANY_CATEGORY = '*';
export const isSolo = (event: RaceEvent) => event?.format === 'solo';
export const isOfficialSolo = (event: RaceEvent) => Boolean(event?.official && isSolo(event));
// The endurance starts the community streams (« Je streame ce départ »): [{event, departure, reg, startsAt, endsAt}].
export const streamedStarts = (events: RaceEvent[]) =>
  events
    .filter((event: RaceEvent) => !isSolo(event))
    .flatMap((event: RaceEvent) =>
      (event.departures || [])
        .map((departure: Departure) => {
          const reg = (departure.availability || []).find(item => item.streamTime && item.status !== 'unavailable');
          return reg ? {event, departure, reg, startsAt: departure.startsAt, endsAt: departure.endsAt} : null;
        })
        .filter(start => start !== null)
    );
// « Annoncer un stream » during one of them: that endurance's stream, shown once (Nathan, 2026-11-08).
export const mergedStream = (event: RaceEvent, starts: {startsAt: number; endsAt?: unknown}[]) =>
  isStream(event) && !joinableStream(event) && streamDuringEndurance(event.departures?.[0]?.startsAt, starts);

// The logo a community sent for its solo events (Administration → Apparence).
const communityEventLogo = (event: RaceEvent): string =>
  isSolo(event) && !isOfficialSolo(event) && !isGrindfest(event) && !isStream(event)
    ? (event.site ? event.site.eventLogoUrl : state.community?.appearance?.eventLogoUrl) || ''
    : '';
// Supplied OPEN/SAFE artwork, shared by the calendar, event and personal entries.
export function eventLogo(event: RaceEvent, {header = false} = {}): {src: string; alt: string} | null {
  const own = tdzEvent(event) ? '' : communityEventLogo(event);
  if (own) return {src: own, alt: ''};
  if ((!header && !tdzEvent(event)) || !isSolo(event) || isOfficialSolo(event) || isGrindfest(event) || isStream(event)) return null;
  const sim = SIMS.find(item => item.id === simForEvent(event))!;
  const access = event.access === 'safe' ? 'safe' : 'open';
  const name = eventLogoName({sim: sim.id, access, type: event.details?.type});
  return {
    src: `/images/event-access/${name}.png`,
    alt: `${name.startsWith('training') ? 'TRAINING' : access.toUpperCase()} · ${sim.name}`
  };
}
export function eventAccessLogo(event: RaceEvent, options = {}) {
  const logo = eventLogo(event, options);
  return logo
    ? `<img class="event-access-logo" src="${esc(logo.src)}" alt="${esc(logo.alt)}" width="300" height="300" loading="lazy" decoding="async">`
    : '';
}

export function simBadge(event: RaceEvent) {
  const sim = SIMS.find(item => item.id === simForEvent(event))!;
  return `<span class="event-sim-badge sim-${sim.id}" title="${esc(sim.name)}">${esc(sim.short)}</span>`;
}
const JOIN_KINDS: Record<string, string> = {daily: 'Daily', weekly: 'Hebdo', championship: 'Championnat'};
// An official race run with the streamer has the header of the other LMU races: its circuit across the frame, and the
// streamer's logo where they draw the track (Nathan 2026-12-23).
const joinCircuit = (event: RaceEvent) => ({circuit: streamJoin(event)?.circuitId || ''}) as RaceEvent;
export const joinHeaderClass = (event: RaceEvent) =>
  ` is-endurance-detail is-joined-race endurance-sim-lmu${endurancePanoramaClass(joinCircuit(event), 'lmu') || ' endurance-pano'}`;
// « Hebdo » and « Daily » are already on the badge above: the title is the race alone, unless the streamer wrote his own.
export function joinedTitle(event: RaceEvent) {
  const join = streamJoin(event);
  return join && join.kind !== 'championship' && join.race && event.name === join.label ? String(join.race) : event.name;
}
export function joinHero(event: RaceEvent, content: string) {
  const join = streamJoin(event)!;
  const caption = `<span class="endurance-card-caption"><span class="endurance-card-label"><span class="endurance-card-kind">${JOIN_KINDS[join.kind]}</span><span class="endurance-card-brand">LMU</span></span>${join.rank ? `<span class="endurance-card-duration">${RANK_LABEL[String(join.rank)]}</span>` : ''}</span>`;
  return `<div class="endurance-detail-hero">${enduranceArtwork(joinCircuit(event), 'lmu', caption)}<span class="joined-race-streamer">${streamPanel(event)}</span>${content}</div>`;
}
// Every other event of the calendar has the same header: its simulator and its type, then the circuit in the colour of
// the simulator, as on its calendar card, and its logo where the endurances draw the track (Nathan 2026-12-30).
// No photo of its circuit: the colour alone.
const heroPhoto = (event: RaceEvent) => {
  const {night, photo} = eventBackdrop(event);
  return isStream(event) || night ? '' : photo;
};
export const soloHeroClass = (event: RaceEvent) =>
  ` is-endurance-detail is-joined-race is-event-hero endurance-pano sim-${simForEvent(event)}${heroPhoto(event) ? ' has-photo' : ''}`;
function soloKind(event: RaceEvent) {
  if (isStream(event)) return streamDetails(event).activity;
  if (!tdzEvent(event)) return 'Event';
  const access = event.access === 'safe' ? 'SAFE' : 'OPEN',
    type = String(event.details?.type || '');
  return type && type.toUpperCase() !== access ? `${type} · ${access}` : access;
}
export function soloHero(event: RaceEvent, content: string) {
  const sim = SIMS.find(item => item.id === simForEvent(event))!,
    kind = soloKind(event),
    logo = isStream(event) ? streamPanel(event) : eventAccessLogo(event, {header: true});
  const photo = heroPhoto(event);
  return `<div class="endurance-detail-hero"${photo ? ` style="--event-backdrop:url('${esc(photo)}')"` : ''}><span class="endurance-card-head"><span class="endurance-card-caption"><span class="endurance-card-label">${kind ? `<span class="endurance-card-kind">${esc(kind)}</span>` : ''}<span class="endurance-card-brand">${esc(sim.short)}</span></span></span></span>${logo ? `<span class="joined-race-streamer">${logo}</span>` : circuitDrawing(event.circuit)}${content}</div>`;
}
export const joinNote = (event: RaceEvent) =>
  joinableStream(event)
    ? '<p class="solo-join-note">Ici, tu préviens la commu. L’inscription à la course se fait aussi dans le jeu.</p>'
    : '';
// Its stream, at the same place on every event: next to the start.
export function headerStream(event: RaceEvent) {
  const details = event.details || {},
    span = streamSpan(details.streamTime, details.streamEnd).replace(/(^|–)0(?=\d)/g, '$1'),
    url = streamUrl(details.streamUrl || state.communityStreamUrl);
  if (!span) return '';
  const content = `${streamMark(url || '')}<span>Stream · ${esc(span)}</span>`;
  return url
    ? `<a class="race-header-time race-header-stream" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${content}</a>`
    : `<span class="race-header-time race-header-stream">${content}</span>`;
}
// The simulator, the event type, then OPEN or SAFE (unless the type already says it).
export function accessBadge(event: RaceEvent) {
  const join = streamJoin(event);
  if (join)
    return `<span class="event-badge-row"><span class="event-sim-badge sim-lmu">LMU</span><span class="event-type-badge">${JOIN_KINDS[join.kind]}</span>${join.rank ? `<span class="event-type-badge">${RANK_LABEL[String(join.rank)]}</span>` : ''}</span>`;
  // A stream: its violet badge, then the freely chosen activity.
  if (isStream(event)) {
    const {activity} = streamDetails(event);
    return `<span class="event-badge-row">${simBadge(event)}${activity ? `<span class="event-type-badge stream-activity">${esc(activity)}</span>` : ''}</span>`;
  }
  if (!tdzEvent(event)) return `<span class="event-badge-row">${simBadge(event)}</span>`;
  const safe = event.access === 'safe',
    type = isGrindfest(event) ? 'Gridfest' : event.details?.type || '';
  const typeBadge = type ? `<span class="event-type-badge">${esc(type)}</span>` : '';
  if (type.toLowerCase() === (safe ? 'safe' : 'open'))
    return `<span class="event-badge-row">${simBadge(event)}<span class="event-access-badge ${safe ? 'is-safe' : 'is-open'}">${esc(type)}</span></span>`;
  return `<span class="event-badge-row">${simBadge(event)}${typeBadge}<span class="event-access-badge ${safe ? 'is-safe' : 'is-open'}" title="${safe ? 'Réservé aux pilotes SAFE' : 'Ouvert à tous les pilotes connectés'}">${safe ? 'SAFE' : 'OPEN'}</span></span>`;
}

// « Annoncer un stream » (shared/stream.ts): its times (« Stream 19h45 · Départ 20h00 »), the streamer's crew when he
// races it, its uploaded logo (or initials/microphone), and on its page the links to the stream and to the
// endurances.
export function streamTimes(event: RaceEvent) {
  const {streamTime, streamEnd, raceTime} = streamDetails(event);
  return [(streamTime || streamEnd) && `Stream ${streamSpan(streamTime, streamEnd)}`, raceTime && `Départ ${hourLabel(raceTime)}`]
    .filter(Boolean)
    .join(' · ');
}
export function streamCrewLine(event: RaceEvent) {
  const crew = event.streamCrew;
  return crew ? `${esc(crew.eventName)} avec l’${esc(crew.crew)}${crew.pilots.length ? ` · ${crew.pilots.map(esc).join(', ')}` : ''}` : '';
}
const streamMicrophone = () =>
  '<span class="stream-panel" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4M8 22h8"/></svg></span>';
// A supplied raster logo keeps its aspect ratio; old streams retain the microphone fallback.
export function streamPanel(event: Pick<RaceEvent, 'details'>) {
  const {logoUrl, streamerName} = streamDetails(event);
  if (logoUrl)
    return `<span class="stream-panel"><img class="stream-logo" src="${esc(logoUrl)}" alt="Logo de ${esc(streamerName || 'la chaîne')}"></span>`;
  if (streamerName)
    return `<span class="stream-panel"><span class="stream-initials" aria-hidden="true">${esc(initials(streamerName))}</span></span>`;
  return streamMicrophone();
}
export function streamBlock(event: RaceEvent) {
  const {raceSim, streamUrl} = streamDetails(event),
    crew = streamCrewLine(event);
  const watch = streamUrl
    ? `<a class="primary-button stream-button" href="${esc(streamUrl)}" target="_blank" rel="noopener">Regarder sur ${esc(streamPlatform(streamUrl))}</a>`
    : '';
  const endurance = raceSim ? `<a class="secondary-button" href="/${raceSim}/">Inscriptions endurance</a>` : '';
  return `<section class="stream-block"><p class="stream-block-copy"><strong>🎙 ${esc(streamTimes(event))}</strong>${crew ? `<small>${crew}</small>` : ''}</p>${watch || endurance ? `<span class="stream-block-actions">${watch}${endurance}</span>` : ''}</section>`;
}
// Circuit of an event: from the catalog (LMU, older iRacing events), or as typed (AMS2, iRacing, ACE).
export function eventCircuitName(event: RaceEvent, id: string) {
  const sim = simForEvent(event),
    circuit = simCatalog(sim)?.circuits.find(item => item.id === id);
  if (sim === 'acrally' && !id) return 'Spéciales à définir';
  if (circuit) return circuit.random ? 'Circuit aléatoire' : circuit.name;
  return (sim !== 'lmu' && id) || 'Circuit à préciser';
}
// Its flag; the stages of a rally have none.
export const roundFlag = (event: RaceEvent, id?: string | null) => (simForEvent(event) === 'acrally' ? '' : trackFlag(id));

const infoChip = (icon: string, value: unknown, title: string, variant = '') =>
  `<span class="solo-info-chip${variant}" title="${esc(title)}"><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[icon]}</svg><span>${esc(value)}</span></span>`;
// The event's details on the calendar card: per round its sessions, weather, multipliers and car, then the
// schedule of an open session, the server password and the note.
export function soloCardInfo(event: RaceEvent) {
  if (isStream(event)) {
    const crew = streamCrewLine(event);
    return crew ? `<span class="solo-card-info"><span class="solo-info-row"><span class="stream-crew">🏁 ${crew}</span></span></span>` : '';
  }
  if (simForEvent(event) === 'acrally') {
    const round = event.rounds?.[0] || {},
      details = event.details || {};
    return `<span class="solo-card-info"><span class="solo-info-row">${infoChip('car', round.car || round.category || 'Voitures libres', 'Voitures autorisées')}${details.rallyEstimatedMinutes ? infoChip('time', `Environ ${details.rallyEstimatedMinutes} min`, 'Durée estimée de la soirée') : ''}${details.note ? infoChip('info', details.note, 'Consignes') : ''}</span></span>`;
  }
  const details = event.details || {},
    rounds = event.rounds?.length ? event.rounds : [{circuit: event.circuit, durationMinutes: event.durationMinutes}];
  // A training shows its window instead of the sessions (« 20h–22h »).
  const training = isTraining(event) ? trainingSpan(event.departures?.[0]?.startsAt, rounds[0]?.durationMinutes) : '';
  const roundRow = (round: Row) => {
    const weather = WEATHERS.find(([value]) => value === round.weather);
    const car = [(round.categories || []).length ? '' : round.category, round.car].filter(Boolean).join(' · ');
    const chips = [
      rounds.length > 1
        ? `<span class="solo-info-circuit">${roundFlag(event, round.circuit)}${esc(eventCircuitName(event, round.circuit))}</span>`
        : '',
      round.randomCategory
        ? '<span class="solo-info-chip" title="Catégorie aléatoire"><span aria-hidden="true">❓</span><span>Catégorie aléatoire</span></span>'
        : '',
      ...(round.categories || []).map(
        (category: string) => `<span class="solo-info-category" title="${esc(category)}">${logo(category)}</span>`
      ),
      training
        ? infoChip('time', `Entraînement ${training}`, 'Horaires de l’entraînement', ' solo-card-training')
        : infoChip('format', roundFormat(round).replaceAll('/', ' · '), 'Essais · Qualifs · Course (min)'),
      weather
        ? `<span class="solo-info-chip solo-info-weather" title="Météo : ${esc(weather[2])}"><span aria-hidden="true">${weather[1]}</span><span class="sr-only">${esc(weather[2])}</span></span>`
        : '',
      round.fuel != null ? infoChip('fuel', `×${round.fuel}`, 'Consommation de carburant') : '',
      round.tyres != null ? infoChip('tyres', `×${round.tyres}`, 'Usure des pneus') : '',
      car ? infoChip('car', car, 'Catégorie et voiture') : ''
    ].filter(Boolean);
    return `<span class="solo-info-row">${chips.join('')}</span>`;
  };
  // Several rounds: one aligned line each (number, circuit, categories, sessions); the rest is on the event page.
  const roundLine = (round: Row, index: number) =>
    `<span class="solo-round-line"><span class="solo-round-label">Manche ${index + 1}</span><span class="solo-round-name">${roundFlag(event, round.circuit)}${esc(eventCircuitName(event, round.circuit))}</span><span class="solo-round-cats">${round.randomCategory ? '<span class="solo-info-chip" title="Catégorie aléatoire">❓</span>' : (round.categories || []).map((category: string) => `<span class="solo-info-category" title="${esc(category)}">${logo(category)}</span>`).join('')}</span>${infoChip('format', roundFormat(round).replaceAll('/', ' · '), 'Essais · Qualifs · Course (min)')}</span>`;
  // The server password is not on the card: on the event page, for its pilots only.
  const extra = [
    details.streamTime
      ? `<span class="solo-info-chip solo-card-stream" title="Stream"><span aria-hidden="true">📺</span><span>${esc(streamSpan(details.streamTime, details.streamEnd))}</span></span>`
      : '',
    details.note ? infoChip('info', details.note, 'Info') : ''
  ].filter(Boolean);
  if (rounds.length > 1)
    return `<span class="solo-card-info"><span class="solo-round-lines">${rounds.map(roundLine).join('')}</span>${extra.length ? `<span class="solo-info-row">${extra.join('')}</span>` : ''}</span>`;
  return `<span class="solo-card-info">${rounds.map(roundRow).join('')}${extra.length ? `<span class="solo-info-row">${extra.join('')}</span>` : ''}</span>`;
}
// Pilots doing a round (a pilot may leave a round out).
export function roundPilots(event: RaceEvent, index: number, departure = event.departures?.[0]) {
  return (departure?.availability || []).filter(
    (reg: Registration) =>
      reg.status !== 'unavailable' && !reg.waitlistPosition && !reg.roundWaitlist?.[index] && !reg.roundChoices?.[index]?.skip
  ).length;
}
// Event page: every detail shown at once, one tile with its icon each (« Essais 5 min », « Usure des pneus ×1 »);
// several rounds side by side, each with its pilots.
// The race page shows the password only to its entered pilots.
export function canSeePassword(event: RaceEvent) {
  return (
    !isGrindfest(event) &&
    (event.departures || []).some((departure: Departure) =>
      (departure.availability || []).some((reg: Registration) => reg.mine && reg.status !== 'unavailable')
    )
  );
}
const detailSvg = (path: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
const detailTile = (icon: string, label: string, value: unknown, extra = '') =>
  value
    ? `<div class="solo-detail${extra}"><span class="solo-detail-icon">${icon}</span><span class="solo-detail-copy"><span class="solo-detail-label">${esc(label)}</span><strong>${value}</strong></span></div>`
    : '';
// The format of a round, one small frame per item: practice, qualifying and race, then weather, fuel, tyres and the
// categories; an icon, a small label and the value each.
export function roundTiles(round: Row, training = '') {
  const weather = WEATHERS.find(([value]) => value === round.weather);
  const item = (icon: string, label: string, value: unknown) =>
    `<span class="round-item" data-tip="${esc(label)}"><span class="round-item-icon">${icon}</span><span class="round-item-copy"><small>${esc(label)}</small><strong>${value}</strong></span></span>`;
  const minutes = (value: unknown) => (Number(value) > 0 ? `${Number(value)} min` : '');
  const items = [
    minutes(round.practice) && item(detailSvg(TILE_ICONS.practice), 'Essais', minutes(round.practice)),
    minutes(round.qualifying) && item(detailSvg(TILE_ICONS.qualifying), 'Qualifs', minutes(round.qualifying)),
    training
      ? item(detailSvg(ICONS.time), 'Entraînement', esc(training))
      : minutes(round.durationMinutes) && item(detailSvg(TILE_ICONS.race), 'Course', minutes(round.durationMinutes)),
    weather && item(`<span class="round-item-emoji">${weather[1]}</span>`, 'Météo', esc(weather[2])),
    round.fuel != null && item(detailSvg(ICONS.fuel), 'Carburant', `×${esc(round.fuel)}`),
    round.tyres != null && item(detailSvg(ICONS.tyres), 'Pneus', `×${esc(round.tyres)}`),
    round.car && item(detailSvg(ICONS.car), 'Voiture', esc(round.car)),
    round.randomCategory
      ? item('<span class="round-item-emoji">❓</span>', 'Catégorie', 'Aléatoire')
      : (round.categories || []).length
        ? `<span class="round-item round-item-categories">${round.categories.map((category: string) => `<span title="${esc(category)}">${logo(category)}</span>`).join('')}</span>`
        : round.category
          ? item(detailSvg(ICONS.car), 'Catégorie', esc(round.category))
          : ''
  ].filter(Boolean);
  return items.length ? `<div class="round-info">${items.join('')}</div>` : '';
}
// Compact Endurance-style chips for Event rounds (single round in header, multi-round cards below).
export function roundCompactChips(round: Row, training = '') {
  const weather = WEATHERS.find(([value]) => value === round.weather);
  const chip = (icon: string, label: string, value: unknown) =>
    `<span class="race-info-chip" data-tip="${esc(label)} : ${esc(value)}" aria-label="${esc(label)} : ${esc(value)}">${icon}<span>${esc(label)} ·</span><b>${esc(value)}</b></span>`;
  const minutes = (value: unknown) => (Number(value) > 0 ? `${Number(value)} min` : '');
  const items = [
    minutes(round.practice) && chip(detailSvg(TILE_ICONS.practice), 'Essais', minutes(round.practice)),
    minutes(round.qualifying) && chip(detailSvg(TILE_ICONS.qualifying), 'Qualifs', minutes(round.qualifying)),
    training
      ? chip(detailSvg(ICONS.time), 'Entraînement', training)
      : minutes(round.durationMinutes) && chip(detailSvg(TILE_ICONS.race), 'Course', minutes(round.durationMinutes)),
    weather && chip(`<span class="round-chip-emoji" aria-hidden="true">${weather[1]}</span>`, 'Météo', weather[2]),
    round.fuel != null && chip(detailSvg(ICONS.fuel), 'Carburant', `×${round.fuel}`),
    round.tyres != null && chip(detailSvg(ICONS.tyres), 'Pneus', `×${round.tyres}`),
    round.car && chip(detailSvg(ICONS.car), 'Voiture', round.car),
    round.randomCategory
      ? chip('<span class="round-chip-emoji" aria-hidden="true">❓</span>', 'Catégorie', 'Aléatoire')
      : (round.categories || []).length
        ? `<span class="race-info-chip solo-categories-chip" aria-label="Catégories">${round.categories.map((category: string) => `<span title="${esc(category)}">${logo(category)}</span>`).join('')}</span>`
        : round.category
          ? chip(detailSvg(ICONS.car), 'Catégorie', round.category)
          : ''
  ].filter(Boolean);
  return items.length ? `<span class="race-info-chips solo-round-chips">${items.join('')}</span>` : '';
}
// Event page header: a single round shows its tiles; several rounds show theirs in their own cards, below.
// Then the note, and the password for the pilots entered.
export function soloEventDetails(event: RaceEvent) {
  if (isStream(event)) {
    const {description} = streamDetails(event);
    return description ? `<p class="stream-description">${esc(description)}</p>` : '';
  }
  if (simForEvent(event) === 'acrally') {
    const details = event.details || {},
      stages = details.rallyStages || event.rounds?.map((r: Row) => r.circuit).filter(Boolean) || [];
    const extra =
      (details.note ? `<p class="solo-header-note">${esc(details.note)}</p>` : '') +
      (stages.length > 1 ? `<ol class="solo-header-note">${stages.map((stage: string) => `<li>${esc(stage)}</li>`).join('')}</ol>` : '');
    return extra ? `<div class="solo-event-details">${extra}</div>` : '';
  }
  const details = event.details || {},
    rounds = event.rounds?.length ? event.rounds : [{circuit: event.circuit, durationMinutes: event.durationMinutes}];
  // Gridfest: the pilots entered get the password by Discord MP, not on the page.
  const extra = detailTile(detailSvg(ICONS.info), 'Info', esc(details.note || ''), ' is-wide');
  return extra ? `<div class="solo-event-details"><div class="solo-detail-grid solo-detail-extra">${extra}</div></div>` : '';
}
export function soloPasswordBlock(event: RaceEvent) {
  if (!isSolo(event) || roundPage(event)) return '';
  const entered = (event.departures || []).some((departure: Departure) =>
    (departure.availability || []).some((reg: Registration) => reg.mine && reg.status !== 'unavailable')
  );
  const password = canSeePassword(event) ? event.details?.password : isGrindfest(event) && entered ? 'Par MP Discord' : '';
  return password ? `<div class="solo-password-near-entry">${detailTile(detailSvg(ICONS.lock), 'Mot de passe', esc(password))}</div>` : '';
}
// The page of a solo event (Nathan 2026-12-23): the entry, then one card per round, one round or several. Gridfest, a
// rally and an official race streamed by the community keep their own page.
export const roundPage = (event: RaceEvent) =>
  isSolo(event) &&
  !isGrindfest(event) &&
  !isStream(event) &&
  ((event.rounds || []).length > 1 || (simForEvent(event) !== 'acrally' && (event.departures || []).length < 2));
export function soloHeaderChips(event: RaceEvent, {icons = false} = {}) {
  const join = streamJoin(event),
    rally = simForEvent(event) === 'acrally';
  if (isGrindfest(event) || (isStream(event) && !join) || (!rally && roundPage(event))) return '';
  const round = event.rounds?.[0] || {durationMinutes: event.durationMinutes},
    weather = WEATHERS.find(([value]) => value === round.weather);
  const chipIcons: Record<string, string> = {
    Essais: TILE_ICONS.practice,
    Qualifs: TILE_ICONS.qualifying,
    Course: TILE_ICONS.race,
    Entraînement: ICONS.time,
    Météo: '<path d="M6 17a4 4 0 1 1 1-7.9A6 6 0 0 1 18.5 11a3 3 0 0 1-.5 6z"/>',
    Carburant: ICONS.fuel,
    Pneus: ICONS.tyres,
    Voiture: ICONS.car,
    Catégorie: ICONS.car,
    Durée: ICONS.time,
    Hôte: ICONS.info,
    Streamer: '<circle cx="12" cy="8" r="4"/><path d="M5 21v-1a7 7 0 0 1 14 0v1"/>'
  };
  const chip = (label: string, value: unknown) =>
    value
      ? `<span class="solo-session-pill">${icons && chipIcons[label] ? detailSvg(chipIcons[label]) : ''}${esc(label)} · ${esc(value)}</span>`
      : '';
  const minutes = (value: unknown) => (Number(value) > 0 ? `${Number(value)} min` : '');
  const training = isTraining(event) ? trainingSpan(event.departures?.[0]?.startsAt, round.durationMinutes) : '';
  const session = training
    ? chip('Entraînement', training)
    : [
        chip('Essais', minutes(round.practice)),
        chip('Qualifs', minutes(round.qualifying)),
        chip('Course', minutes(round.durationMinutes))
      ].join('');
  const conditions = [
    chip('Météo', weather?.[2]),
    chip('Carburant', round.fuel != null ? `×${round.fuel}` : ''),
    chip('Pneus', round.tyres != null ? `×${round.tyres}` : '')
  ].join('');
  const cars =
    chip('Voiture', round.car) ||
    chip('Catégorie', round.randomCategory ? 'Aléatoire' : (round.categories || []).join(' / ') || round.category);
  const details = event.details || {};
  const rows = join
    ? [
        chip('Streamer', details.streamerName) +
          chip(
            'Catégorie',
            String(join.category || '')
              .split(', ')
              .join(' / ')
          )
      ]
    : rally
      ? [
          chip('Durée', details.rallyEstimatedMinutes ? `environ ${details.rallyEstimatedMinutes} min` : '') +
            cars +
            chip('Météo', weather?.[2]) +
            chip('Hôte', details.rallyHost)
        ]
      : [session, conditions, cars].filter(Boolean);
  return rows.length
    ? `<section class="solo-session-chips" aria-label="Réglages de course">${rows.map(row => `<div class="solo-session-row">${row}</div>`).join('')}</section>`
    : '';
}
// Above the card's details: the circuit, or the number of rounds.
export function soloCardMeta(event: RaceEvent) {
  const rounds = event.rounds || [];
  if (streamJoin(event)) return esc(streamJoin(event)!.circuit || 'Circuit à voir en stream');
  if (isStream(event)) {
    const {streamerName} = streamDetails(event);
    return esc(streamerName ? `Avec ${streamerName} · ${streamTimes(event)}` : streamTimes(event));
  }
  if (simForEvent(event) === 'acrally') {
    const stages = event.details?.rallyStages || rounds.map((r: Row) => r.circuit).filter(Boolean);
    return stages.length > 1 ? `${stages.length} spéciales prévues` : esc(stages[0] || 'Spéciales à définir');
  }
  return rounds.length > 1 ? `${rounds.length} manches` : esc(eventCircuitName(event, rounds[0]?.circuit ?? event.circuit));
}

// The flag of a race that runs on one circuit whose country is known: before the circuit, or before the name of the race
// where the circuit is not written (month, « Mes courses », Équipages).
export function eventFlag(event: RaceEvent) {
  const rounds = event.rounds || [],
    join = streamJoin(event);
  const circuit = join ? join.circuitId || join.circuit : isStream(event) || rounds.length > 1 ? '' : (rounds[0]?.circuit ?? event.circuit);
  return roundFlag(event, String(circuit || ''));
}
export const soloCardTrack = (event: RaceEvent) => eventFlag(event) + soloCardMeta(event);

export function soloCounts(event: RaceEvent, departure: Departure) {
  const entries = (departure?.availability || []).filter((reg: Registration) => reg.status !== 'unavailable');
  const waiting = entries.filter((reg: Registration) => reg.waitlistPosition);
  return {entries, confirmed: entries.length - waiting.length, waiting: waiting.length, capacity: Number(event.capacity) || null};
}

// Places taken / places available, and the waiting list.
export function soloFill(
  event: RaceEvent,
  departure = event.departures?.[0],
  counts: {confirmed: number; waiting: number; capacity: number | null} = soloCounts(event, departure)
) {
  const {confirmed, waiting, capacity} = counts;
  const full = capacity && confirmed >= capacity;
  return `<span class="solo-fill${full ? ' is-full' : ''}"><span class="solo-fill-copy"><strong>${confirmed}${capacity ? ` / ${capacity}` : ''}</strong> ${confirmed > 1 ? 'inscrits' : 'inscrit'}${waiting ? ` · <em>${waiting} en attente</em>` : ''}${full && !waiting ? ' · <em>complet</em>' : ''}</span></span>`;
}

// Why the driver cannot enter, or '' when they can.
export function soloEntryBlock(event: RaceEvent) {
  if (!state.user) return 'Connecte-toi avec Discord pour participer.';
  if (!state.eventTdz) return can('endurance') ? '' : 'Tu n’as pas accès aux événements de cette communauté.';
  if (event.access === 'safe' && !can('solo_safe')) return 'Événement réservé aux pilotes SAFE.';
  if (!can('solo_safe') && !can('solo_open')) return 'Tu n’as pas accès aux événements de cette communauté.';
  return '';
}

// A SAFE event, the pilot is not SAFE: a button to the Discord channel that explains how to become SAFE.
export function safeGuideLink(event: RaceEvent) {
  if (event.access !== 'safe' || can('solo_safe') || !state.safeGuideUrl || !state.user) return '';
  return `<a class="planning-quick-button is-labelled is-safe-guide" href="${esc(state.safeGuideUrl)}" target="_blank" rel="noopener"><span class="planning-quick-label">Comment devenir SAFE</span></a>`;
}

// Participants of a solo race: the grid, then the waiting list, in order of arrival.
export function renderSoloEntries(event: RaceEvent, departure: Departure) {
  const {entries} = soloCounts(event, departure);
  return soloEntryList(event, departure, entries, {title: 'Participants', capacity: event.capacity});
}
interface EntryListOptions {
  round?: number;
  title?: string;
  capacity?: number | null;
  // Rang dans la file d'attente ; vide : une place est réservée.
  waitOf?: (reg: Registration) => number | null | undefined;
}
// The pilots of a solo event (or of one of its rounds), all together: by category in the order of the round
// (« Peu importe » last), then in the order they entered; small cards with the category logo (no car).
const EDIT_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4ZM14 6l4 4"/></svg>';
// The pilots who race here for the first time, told to everybody before the start (Nathan 2026-12-24).
export function firstRaceLine(departure: Departure) {
  if (departure.startsAt <= Date.now()) return '';
  // Entered in two categories: named once.
  const pilots = new Map((departure.availability || []).filter(reg => reg.firstRace).map(reg => [reg.participantId || reg.id, reg]));
  return pilots.size
    ? `<p class="solo-first-race"><strong>Première course ici</strong>${[...pilots.values()].map(reg => pilotName(reg)).join('')}</p>`
    : '';
}
export function soloEntryList(
  event: RaceEvent,
  departure: Departure,
  entries: Registration[],
  {round = 0, title = 'Pilotes', capacity = null, waitOf = reg => reg.waitlistPosition}: EntryListOptions = {}
) {
  const current = (event.rounds || [])[round] || {},
    order = current.randomCategory ? [] : current.categories?.length ? current.categories : event.categories || [];
  const categoryOf = (reg: Registration) => (current.randomCategory ? '' : (reg.roundChoices?.[round]?.category ?? reg.category) || '');
  // What he chose for this round, where there was something to choose.
  const mark = (category: string) =>
    category === ANY_CATEGORY
      ? '<span class="solo-entry-logo is-any" title="Peu importe">✱</span>'
      : category
        ? `<span class="solo-entry-logo" title="${esc(category)}">${logo(category)}</span>`
        : '';
  const offered = (item: Row) => (item.randomCategory ? 0 : (item.categories?.length ? item.categories : event.categories || []).length);
  const choice = (reg: Registration) => (offered(current) > 1 ? mark(categoryOf(reg)) : '');
  const edit = (reg: Registration) =>
    reg.canEdit && departure.startsAt > Date.now() && reg.managed
      ? `<button type="button" class="solo-entry-edit" data-action="edit-registration" data-id="${reg.id}" data-departure="${departure.id}" data-tip="Modifier" aria-label="Modifier l’inscription de ${esc(reg.name)}">${EDIT_ICON}</button>`
      : '';
  const pill = (reg: Registration, rank: number) =>
    `<li class="solo-entry${reg.mine ? ' is-mine' : ''}"><span class="solo-entry-rank">${rank}</span><span class="solo-entry-name">${pilotName(reg)}${isGrindfest(event) ? `<small class="gridfest-game-name">${reg.gameName ? esc(reg.gameName) : 'Nom en jeu manquant'}</small>` : ''}</span>${choice(reg)}${edit(reg)}</li>`;
  const grid = entries.filter((reg: Registration) => !waitOf(reg)),
    waiting = entries.filter((reg: Registration) => waitOf(reg)).sort((a, b) => Number(waitOf(a)) - Number(waitOf(b)));
  // One list, sorted by category (each pilot with its logo), then by order of entry.
  const keys = [...order, ANY_CATEGORY, ''],
    rankOf = (reg: Registration) => {
      const index = keys.indexOf(categoryOf(reg));
      return index < 0 ? keys.length : index;
    };
  const sorted = grid
    .map((reg, index) => [reg, index] as const)
    .sort((a, b) => rankOf(a[0]) - rankOf(b[0]) || a[1] - b[1])
    .map(([reg]) => reg);
  const gridList = sorted.length
    ? `<ol class="solo-entries">${sorted.map((reg: Registration, index: number) => pill(reg, index + 1)).join('')}</ol>`
    : '<p class="empty">Aucun inscrit pour l’instant.</p>';
  const waitingList = waiting.length
    ? `<h3 class="solo-subtitle">Liste d’attente <span class="count-pill">${waiting.length}</span></h3><ol class="solo-entries is-waiting">${waiting.map((reg: Registration) => pill(reg, Number(waitOf(reg)))).join('')}</ol>`
    : '';
  const catCounts =
    order.length >= 2 && grid.length
      ? order
          .map((cat: string) => ({
            cat,
            count: grid.filter((reg: Registration) => categoryOf(reg) === cat).length
          }))
          .filter((item: {count: number}) => item.count > 0)
      : [];
  const categoryBadges = catCounts.length
    ? `<span class="solo-category-counts" aria-label="Inscrits par catégorie">${catCounts.map((item: {cat: string; count: number}) => `<span class="solo-category-count" title="${esc(item.cat)} : ${item.count}">${logo(item.cat)}<b>${item.count}</b></span>`).join('')}</span>`
    : '';
  return `<section class="solo-participants"><h3 class="solo-subtitle">${title} <span class="count-pill">${grid.length}${capacity ? ` / ${capacity}` : ''}</span>${categoryBadges}</h3>${gridList}${waitingList}</section>`;
}

// « P5/Q10/C40 »: the session lengths of a round.
export function roundFormat(round: Row) {
  return [round.practice ? `P${round.practice}` : '', round.qualifying ? `Q${round.qualifying}` : '', `C${round.durationMinutes}`]
    .filter(Boolean)
    .join('/');
}
export function roundExtras(round: Row) {
  const weather = WEATHERS.find(([value]) => value === round.weather)?.[1];
  return [weather, round.fuel != null ? `carburant ×${round.fuel}` : '', round.tyres != null ? `usure pneus ×${round.tyres}` : '']
    .filter(Boolean)
    .join(' · ');
}
