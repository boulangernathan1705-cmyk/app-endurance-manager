import {afterRaceCard} from './after-race.mjs';
import {enduranceHeader, enduranceSim, enduranceArtwork, enduranceDuration} from '../endurance-card.mjs';
// EVENT TDZ calendar (Nathan, 2026-11-07): the season's months as tabs (with their number of events), then the month
// as a grid. Each event sits in its day: logo, name, time, entries, ✓ when you are in, the stream in violet. The frame
// colour follows the simulator, except streams and Gridfest which retain their own identity. On a phone a day shows its logos and its
// time; a touch opens the day under its week. Events without a date go to « Date à confirmer ». The organisers set the
// season (first month, length); seasons then follow each other on their own (shared/season.mjs).
import {state,esc,button,siteBadge,foreignSite,siteEventHref} from './core.mjs';
import {eventHref} from '../event-links.mjs';
import {mySituation} from '../race-filters.mjs';
import {gameForEvent, normalizeTdzEventType, simForEvent, SIMS} from '../../shared/catalog.mjs';
import {isGrindfest} from '../../shared/grindfest.mjs';
import {isStream,streamDetails,streamSpan,hourLabel} from '../../shared/stream.mjs';
import {eventAccessLogo,soloCounts,isSolo,isOfficialSolo,streamPanel} from './solo.mjs';
import {parisMonth,seasonMonths} from '../../shared/season.mjs';

const MONTHS = ['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'];
const SHORT = ['janv.','févr.','mars','avr.','mai','juin','juil.','août','sept.','oct.','nov.','déc.'];
const DAYS = ['Lun','Mar','Mer','Jeu','Ven','Sam','Dim'];
const LONG_DAYS = ['lundi','mardi','mercredi','jeudi','vendredi','samedi','dimanche'];
const monthNumber = month => Number(month.slice(5, 7)) - 1;
const monthName = (month, short = false) => (short ? SHORT : MONTHS)[monthNumber(month)];
const parisToday = () => new Intl.DateTimeFormat('en-CA', {timeZone:'Europe/Paris', year:'numeric', month:'2-digit', day:'2-digit'}).format(Date.now());
const pad = value => String(value).padStart(2, '0');

// The event type is retained for logos, labels, filtering and format-specific details.
// A multi-start endurance with only one streamed start keeps its simulator identity and duration, with a stream marker.
const isStreamedCard = event => Boolean(event.streamedBy) && (event.departures || []).length <= 1;
const hasPartialStream = event => Boolean(event.streamedBy) && (event.departures || []).length > 1;
const usesTrackArtwork = event => !isSolo(event) || isOfficialSolo(event);
const daySituation = (event, departures) => mySituation(departures?.length ? {...event, departures} : event, {includePast: true});
export function calendarType(event) {
  if (isStreamedCard(event)) return 'stream';
  if (!isSolo(event)) return event.eventType === 'special' ? 'special' : event.eventType === 'lmu' ? 'championnat' : 'prive';
  if (isOfficialSolo(event)) return event.eventType === 'special' ? 'special' : event.eventType === 'lmu' ? 'championnat' : 'prive';
  if (isStream(event)) return 'stream';
  if (isGrindfest(event)) return 'gridfest';
  const type = String(normalizeTdzEventType(event.details?.type) || '').toUpperCase();
  if (type === 'TONDEUZ TRAINING') return 'training';
  if (type === 'BOULOULES') return 'bouloules';
  return event.access === 'safe' || type === 'SAFE' ? 'safe' : 'open';
}
// Colour identity is independent of the event type.
const calendarColor = event => calendarType(event) === 'stream' ? 'stream' : isGrindfest(event) ? 'gridfest' : isSolo(event) ? simForEvent(event) : enduranceSim(event);
const colorClass = event => `cal-color sim-${calendarColor(event)}`;
const undated = event => event.schedulePending || !(event.departures || []).some(departure => !departure.tbd && /^\d{4}-\d{2}-\d{2}$/.test(departure.date || ''));
// One entry per event and day, with the starts kept in chronological order.
function entries(events) {
  const byDay = new Map();
  for (const event of events) {
    if (undated(event)) continue;
    const seen = new Map();
    for (const departure of (event.departures || []).filter(item => !item.tbd && item.date).sort((a, b) => a.startsAt - b.startsAt)) {
      if (seen.has(departure.date)) { seen.get(departure.date).departures.push(departure); continue; }
      const entry = {event, departure, departures:[departure]};
      seen.set(departure.date, entry);
      if (!byDay.has(departure.date)) byDay.set(departure.date, []);
      byDay.get(departure.date).push(entry);
    }
  }
  for (const list of byDay.values()) list.sort((a, b) => a.departure.startsAt - b.departure.startsAt);
  return byDay;
}
function timeOf(departure) { const [hour, minute] = String(departure.time || '').split(':'); return /^\d{2}$/.test(hour || '') ? `${Number(hour)}h${minute && minute !== '00' ? minute : ''}` : ''; }
const TYPES = [['special', 'Événement spécial'], ['championnat', 'Championnat'], ['prive', 'Championnat privé'], ['open', 'OPEN'], ['safe', 'SAFE'], ['bouloules', 'BOULOULES'], ['training', 'Training'], ['gridfest', 'Gridfest'], ['stream', 'Stream']];
const typeLabel = type => TYPES.find(([key]) => key === type)?.[1] || '';
// An endurance start the community streams (« Je streame ce départ », Nathan 2026-11-08): the stream's time, then the
// start and the streamer's crew; it opens the endurance (on the other sim's site when it is there).
const streamed = event => event.streamedBy ? (streamSpan(event.streamedBy.streamTime,event.streamedBy.streamEnd)||'à définir') : '';
function streamCrew({event, departure}) {
  const announced=event.streamedBy.calendarCrew;
  if(announced)return [announced.crew,event.streamedBy.name,...(announced.pilots||[])].filter(Boolean).join(' · ');
  const crew = (departure.crews || []).find(item => (item.registrationIds || []).includes(event.streamedBy.id));
  const pilots = crew ? (crew.registrationIds || []).map(id => (departure.availability || []).find(reg => reg.id === id)?.name).filter(Boolean) : [event.streamedBy.name];
  return [crew && (/^\d{1,3}$/.test(crew.name) ? `Équipage ${crew.name}` : crew.name), ...pilots].filter(Boolean).join(' · ');
}
const opener = (event, departure, cls, inner) => foreignSite(event)
  ? `<a class="${cls}" href="${esc(siteEventHref(event, event.otherGame || gameForEvent(event), departure?.id ? {departureId:departure.id} : {}))}">${inner}</a>`
  : event.otherGame
    ? `<a class="${cls}" href="${esc(eventHref(event.otherGame, event.id, departure?.id ? {departureId:departure.id} : {}))}">${inner}</a>`
    : `<button type="button" class="${cls}" data-action="open" data-id="${esc(event.id)}" data-departure="${esc(departure.id)}">${inner}</button>`;
function entryHtml(item){return afterRaceCard(item.event,entryMarkup(item),{compact:true,departures:item.departures||[item.departure]});}
function entryMarkup({event, departure, departures = []}) {
  const endurance = !isSolo(event), trackCard = usesTrackArtwork(event);
  const mine = daySituation(event, departures);
  const more = Math.max(0, departures.length - 1);
  const starts = trackCard && more
    ? `<span class="cal-start-times">${departures.map(start => `<strong>${esc((!start.hideClock && timeOf(start)) || 'Horaire à définir')}</strong>`).join(' ')}</span>`
    : '';
  if (isStreamedCard(event)) {const streamedDeparture=departures.find(d=>d.id===event.streamedDepartureId)||departure; return opener(event, streamedDeparture, `cal-ev t-stream ${colorClass(event)} is-endurance endurance-sim-${enduranceSim(event)}`, `${enduranceHeader(event)}<b>${siteBadge(event,{official:true})}📺 ${esc(event.name)}</b><small><strong>Stream ${esc(streamed(event))}</strong> · départ ${esc(timeOf(streamedDeparture))} · ${esc(streamCrew({event, departure:streamedDeparture}))}${mine ? ' <span class="cal-me" title="Tu es inscrit">✓</span>' : ''}${starts}</small><span class="cal-go" aria-hidden="true">›</span>`);}
  const type = calendarType(event), stream = streamDetails(event);
  const {confirmed} = isStream(event) ? {confirmed:0} : soloCounts(event, departure);
  const training = type === 'training';
  const end = training && departure.endsAt ? new Date(departure.endsAt).toLocaleTimeString('fr-FR', {timeZone:'Europe/Paris', hour:'2-digit', minute:'2-digit'}).replace(':00', 'h').replace(':', 'h') : '';
  const info = endurance ? '' : isStream(event) ? 'Stream' : training ? (end ? `–${end}` : '') : ` · ${confirmed} inscrit${confirmed > 1 ? 's' : ''}`;
  const time = undated(event) ? 'Date à confirmer' : isStream(event) ? hourLabel(stream.streamTime || stream.raceTime || departure.time) : timeOf(departure);
  const streamedDeparture = hasPartialStream(event) ? (departures.find(d => d.id === event.streamedDepartureId) || departure) : null;
  const live = streamedDeparture
    ? `<span class="cal-live">● Stream ${esc(streamed(event))} · départ ${esc(timeOf(streamedDeparture))} · ${esc(streamCrew({event, departure:streamedDeparture}))}</span>`
    : !isStream(event) && event.details?.streamTime ? `<span class="cal-live">● Stream ${esc(streamSpan(event.details.streamTime, event.details.streamEnd))}</span>` : '';
  const logo = trackCard
    ? enduranceHeader(event)
    : isGrindfest(event)
      ? '<img class="event-access-logo" src="/images/event-access/gridfest-stacked.png" alt="Gridfest" width="308" height="320" loading="lazy" decoding="async">'
      : isStream(event)
        ? streamPanel(event)
        : eventAccessLogo(event) || '<span class="cal-logo-text" aria-hidden="true">🏁</span>';
  return opener(event, departure, `cal-ev t-${type} ${colorClass(event)}${trackCard?` is-endurance endurance-sim-${enduranceSim(event)}`:''}`, `${logo}<b><i class="cal-t">${esc(time)} </i>${siteBadge(event,{official:true})}${esc(event.name)}</b><small>${starts || `<strong>${esc(time)}</strong>`}${esc(info)}${type && type !== 'stream' && type !== 'training' ? `<em class="cal-type">${starts ? '' : ' · '}${esc(typeLabel(type))}</em>` : ''}${!trackCard && more ? ` · +${more}` : ''}${mine ? ' <span class="cal-me" title="Tu es inscrit">✓</span>' : ''}</small>${live}<span class="cal-go" aria-hidden="true">›</span>`);
}
// Monthly artwork reuses the same assets as the weekly cards.
function monthArtwork(event,mobile=false,compact=false) {
  if (usesTrackArtwork(event)) {
    const sim=enduranceSim(event), label=sim==="iracing" ? (mobile||compact?"IR":"iRacing") : "LMU";
    const mark=`<span class="cal-sim-mark">${label}</span>`;
    if (mobile&&compact) return mark;
    const duration=isStreamedCard(event) ? enduranceDuration(event,true) : "";
    return enduranceArtwork(event,sim,`<span class="cal-endurance-band">${mark}${duration&&!compact?`<span class="cal-duration">${esc(duration)}</span>`:""}</span>`);
  }
  if (isGrindfest(event)) return '<img class="event-access-logo" src="/images/event-access/gridfest-stacked.png" alt="" width="308" height="320" loading="lazy" decoding="async">';
  if (isStream(event)) return streamPanel(event);
  return eventAccessLogo(event) || '<span class="cal-logo-text" aria-hidden="true">🏁</span>';
}
// A normal endurance can have several starts: the grid shows race length, not an arbitrary start.
function monthShowsDuration(event) { return usesTrackArtwork(event) && !isStreamedCard(event); }
function monthTime(event, departure) {
  if (monthShowsDuration(event)) return enduranceDuration(event,true) || "—";
  return isStreamedCard(event) ? `Stream ${streamed(event)}` : isStream(event) ? hourLabel(streamDetails(event).streamTime || streamDetails(event).raceTime || departure.time) : departure.hideClock ? "À définir" : timeOf(departure) || "À définir";
}
// Mobile grid cells show start time only (no range) so times never truncate awkwardly on narrow phones.
function mobileMonthTime(event, departure) {
  if (monthShowsDuration(event)) return enduranceDuration(event, true) || '—';
  if (isStreamedCard(event)) return streamSpan(event.streamedBy.streamTime, '') || 'à déf.';
  if (isStream(event)) return streamSpan(streamDetails(event).streamTime || streamDetails(event).raceTime || departure.time, '') || 'À déf.';
  return departure.hideClock ? 'À déf.' : timeOf(departure) || 'À déf.';
}
function cellHtml({event, departure, departures=[]}, featured=false) {
  const type=calendarType(event), trackCard=usesTrackArtwork(event), time=monthTime(event,departure);
  const confirmed=!isSolo(event) || isStream(event) || type==="training" ? null : soloCounts(event,departure).confirmed;
  const info=confirmed===null ? "" : `${confirmed} inscrit${confirmed>1?"s":""}`;
  const more=Math.max(0,departures.length-1);
  const streamMark=hasPartialStream(event)?`<span class="cal-stream-mark" title="${esc(`Stream ${streamed(event)}`)}" aria-label="Départ streamé">📺</span>`:"";
  const mine=daySituation(event,departures)?'<span class="cal-me" title="Tu es inscrit" aria-label="Tu es inscrit">✓</span>':"";
  return opener(event,departure,`cal-cell t-${type} ${colorClass(event)}${featured?" cal-feature":""}${trackCard?` is-endurance endurance-sim-${enduranceSim(event)}`:""}`,`<span class="cal-art" aria-hidden="true">${monthArtwork(event,false,!featured)}</span><span class="cal-copy"><b>${siteBadge(event,{official:true})}${isStreamedCard(event)?"📺 ":""}${esc(event.name)}</b><small><strong${monthShowsDuration(event)?' class="cal-duration" title="Durée de la course"':""}>${esc(time)}</strong>${streamMark}${info?`<span class="cal-count">${esc(info)}</span>`:""}${more?`<span class="cal-count">+${more} départ${more>1?"s":""}</span>`:""}${mine}</small></span>`);
}
const shortName = name => String(name || '').replace(/^(OPEN|SAFE|BOULOULES|Training|Stream)\s+/i, '');
function dots(list) {
  const compact=list.length>1, limit=2;
  const line=({event,departure,departures})=>`<i class="cal-line t-${calendarType(event)} ${colorClass(event)}${usesTrackArtwork(event)?` is-endurance endurance-sim-${enduranceSim(event)}`:""}${hasPartialStream(event)?" has-stream":""}"><span class="cal-mobile-art">${monthArtwork(event,true,compact)}</span><span class="cal-mobile-foot"><b${monthShowsDuration(event)?' class="cal-duration" title="Durée de la course"':""}>${esc(mobileMonthTime(event,departure))}</b>${hasPartialStream(event)?'<span class="cal-mobile-stream" aria-hidden="true"></span>':""}${daySituation(event,departures)?'<span class="cal-mobile-me">✓</span>':""}</span><span class="cal-mobile-name">${event.streamedBy?"📺 ":""}${esc(shortName(event.name))}</span></i>`;
  return `<span class="cal-dots${list.length>1?" is-multiple":""}" aria-hidden="true">${list.slice(0,limit).map(line).join("")}${list.length>limit?`<em>+${list.length-limit}</em>`:""}</span>`;
}

// The season shown (state.calendarShift: 0 the current one) and the month chosen in it. The arrows step one month
// (state.calendarStep), into the next or previous season when needed.
const stepMonth = (month, step) => { const value = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + step; return `${Math.floor(value / 12)}-${pad(value % 12 + 1)}`; };
export function calendarMonths(setting = state.tdzSeason) {
  if (state.calendarStep && state.calendarMonth) {
    const target = stepMonth(state.calendarMonth, state.calendarStep);
    let shift = state.calendarShift || 0;
    for (let tries = 0; tries < 24 && !seasonMonths(setting, parisMonth(), shift).includes(target); tries++) shift += Math.sign(state.calendarStep);
    state.calendarShift = shift; state.calendarMonth = target;
  }
  state.calendarStep = 0;
  const months = seasonMonths(setting, parisMonth(), state.calendarShift || 0);
  if (!months.includes(state.calendarMonth)) state.calendarMonth = months.includes(parisMonth()) ? parisMonth() : months[0];
  return months;
}
const dayTitle = date => { const [year, month, day] = date.split('-').map(Number), column = (new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7; return `${LONG_DAYS[column].replace(/^./, letter => letter.toUpperCase())} ${day} ${MONTHS[month - 1]}`; };
// The day shown beside the month (Nathan 2026-11-07: everything on one screen, like an app): the one chosen, else
// today when it has events, else the month's next day with events, else today, else its first day with events.
function chosenDay(month, byDay) {
  if (state.calendarDay?.startsWith(month)) return state.calendarDay;
  const today = parisToday(), dates = [...byDay.keys()].filter(date => date.startsWith(month)).sort();
  if (today.startsWith(month) && byDay.has(today)) return today;
  return dates.find(date => date >= today) || (today.startsWith(month) ? today : dates[0]) || `${month}-01`;
}
// The month: each day shows two events, or one and « +N » when it has more (the day opens beside the month). On a phone, the times
// as small chips coloured by simulator.
function grid(month, byDay, selected) {
  const [year, number] = month.split('-').map(Number);
  const first = new Date(Date.UTC(year, number - 1, 1)), lead = (first.getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(year, number, 0)).getUTCDate(), weeks = Math.ceil((lead + days) / 7), today = parisToday();
  let cells = DAYS.map(day => `<div class="cal-dow">${day}</div>`).join(''), rows = '', mobileRows = '';
  for (let week = 0; week < weeks; week++) {
    // A week without a race stays short, so the month needs less scrolling (Nathan 2026-11-07).
    const busy = Array.from({length:7}, (_, column) => week * 7 + column - lead + 1).some(day => day >= 1 && day <= days && byDay.get(`${month}-${pad(day)}`)?.length);
    rows += busy ? ' minmax(150px,auto)' : ' 76px';
    const crowded = Array.from({length:7}, (_, column) => byDay.get(`${month}-${pad(week * 7 + column - lead + 1)}`) || []).some(list => list.length > 2);
    mobileRows += crowded ? ' 98px' : busy ? ' 84px' : ' 44px';
    for (let column = 0; column < 7; column++) {
      const day = week * 7 + column - lead + 1;
      if (day < 1 || day > days) { cells += '<div class="cal-day out" aria-hidden="true"></div>'; continue; }
      const date = `${month}-${pad(day)}`, list = byDay.get(date) || [];
      const css = ['cal-day', date < today && 'past', date === today && 'today', list.length && 'has', date === selected && 'sel'].filter(Boolean).join(' ');
      const label = `${LONG_DAYS[column]} ${day} ${monthName(month)}${list.length ? ` · ${list.length} événement${list.length > 1 ? 's' : ''}` : ''}`;
      cells += `<div class="${css}"><button type="button" class="cal-num" data-action="cal-day" data-day="${date}" aria-label="${esc(label)}" aria-pressed="${date === selected}"><span>${day}</span></button>${list.slice(0, 2).map(entry => cellHtml(entry, list.length === 1)).join('')}${list.length > 2 ? `<button type="button" class="cal-more" data-action="cal-day" data-day="${date}">+${list.length - 2} de plus</button>` : ''}<button type="button" class="cal-tap" data-action="cal-day" data-day="${date}" aria-label="${esc(label)}" tabindex="-1">${list.length ? dots(list) : ''}</button></div>`;
    }
  }
  return `<div class="cal-grid" role="grid" style="--weeks:${weeks};--rows:${rows.trim()};--mobile-rows:${mobileRows.trim()}" aria-label="${esc(`${monthName(month)} ${year}`)}">${cells}</div>`;
}
function seasonPanel(months) {
  const start = state.tdzSeason?.start || months[0], length = state.tdzSeason?.months || months.length;
  const [year] = parisMonth().split('-').map(Number);
  const options = [year - 1, year, year + 1].flatMap(item => MONTHS.map((name, index) => `${item}-${pad(index + 1)}`))
    .map(month => `<option value="${month}"${month === start ? ' selected' : ''}>${monthName(month)} ${month.slice(0, 4)}</option>`).join('');
  const lengths = Array.from({length:12}, (_, index) => `<option value="${index + 1}"${index + 1 === length ? ' selected' : ''}>${index + 1} mois</option>`).join('');
  return `<form class="cal-season-panel" data-season-form><label>Début <select name="seasonStart">${options}</select></label><label>Durée <select name="seasonMonths">${lengths}</select></label><button type="submit" class="primary-button">Enregistrer</button>${button('cal-season-edit', 'Annuler', '', 'link-button')}<p>Les saisons suivantes s’enchaînent toutes seules.</p></form>`;
}

// The months for the page's head, and the body: grid, chosen day, undated events. events: the filtered events, upcoming and past.
// setting: the season (EVENT TDZ); without it, the calendar quarter (endurances).
export function seasonCalendar(events, {mineOnly = false, canEdit = false, setting = state.tdzSeason, compactHeader = false} = {}) {
  const months = calendarMonths(setting), currentMonth = parisMonth(), list = mineOnly ? events.filter(event => mySituation(event, {includePast:true})) : events;
  const byDay = entries(list), count = month => [...byDay.entries()].filter(([date]) => date.startsWith(month)).reduce((sum, [, items]) => sum + items.length, 0);
  const away = state.calendarMonth !== currentMonth;
  const tabs = months.map(month => {
    const active = month === state.calendarMonth;
    const year = month.slice(0, 4);
    return `<button type="button" class="cal-month${active ? ' on' : ''}${active && away ? ' is-away' : ''}" data-action="cal-month" data-month="${month}" aria-pressed="${active}"><span class="cal-long">${monthName(month).replace(/^./, letter => letter.toUpperCase())}</span><span class="cal-short">${monthName(month, true).replace(/^./, letter => letter.toUpperCase())} <span class="cal-short-year">${year}</span></span> <small>${count(month) || '–'}</small></button>`;
  }).join('');
  const shift = (step, label) => `<button type="button" class="cal-shift" data-action="cal-step" data-step="${step}" aria-label="${label}">${step < 0 ? '‹' : '›'}</button>`;
  const later = list.filter(undated);
  const legend = [...SIMS.map(sim => [sim.id, sim.short]), ['gridfest', 'Gridfest']]
    .filter(([id]) => list.some(event => calendarColor(event) === id || (id === 'stream' && (event.details?.streamTime || event.streamedBy))))
    .map(([id, label]) => `<span class="cal-color sim-${id}">${esc(label)}</span>`).join('');
  const hasMine = list.some(event => mySituation(event, {includePast: true}));
  const selected = chosenDay(state.calendarMonth, byDay), day = byDay.get(selected) || [];
  const side = `<aside class="cal-side" aria-label="${esc(dayTitle(selected))}"><h3 tabindex="-1">${esc(dayTitle(selected))}</h3>${day.length ? day.map(entryHtml).join('') : '<p class="cal-none">Rien ce jour-là.</p>'}${later.length ? `<h3 class="cal-later-title">Date à confirmer <small>${later.length}</small></h3>${later.map(event => entryHtml({event, departure:event.departures?.[0] || {id:'', time:''}})).join('')}` : ''}</aside>`;
  // The months go up in the page's head, on the line of the other choices (Nathan 2026-11-07: more room for the month).
  const seasonButton=canEdit?button('cal-season-edit', 'Saison', `aria-expanded="${Boolean(state.calendarSeasonOpen)}"`, 'link-button cal-season-button'):'';
  const yearBadge = `<span class="cal-year" aria-hidden="true">${esc(state.calendarMonth.slice(0, 4))}</span>`;
  const todayButton = away ? button('cal-today', 'Ce mois-ci', 'aria-label="Revenir à ce mois-ci" title="Revenir à ce mois-ci"', 'link-button cal-today') : '';
  const head = `<div class="cal-tabs" role="group" aria-label="Mois">${shift(-1, 'Mois précédent')}<div class="cal-months">${tabs}</div>${shift(1, 'Mois suivant')}${yearBadge}${todayButton}${seasonButton}</div>`;
  const footItems = `${legend}${hasMine ? '<span class="cal-legend-me"><b>✓</b> Tu es inscrit</span>' : ''}${compactHeader && seasonButton ? `<span class="cal-season-mobile">${seasonButton}</span>` : ''}`;
  return {head, body:`<div class="cal">
${canEdit && state.calendarSeasonOpen ? seasonPanel(months) : ''}
<div class="cal-body"><div class="cal-main">${grid(state.calendarMonth, byDay, selected)}
${footItems ? `<div class="cal-legend">${footItems}</div>` : ''}</div>${side}</div>
</div>`};
}
