import type {Crew, CrewStart, Registration, Row} from '../types.ts';
// The gestures of the « Équipages » page (crews-page.ts draws it, Nathan 2026-12-23): a pilot's card is taken with the
// mouse, or held with the finger, and dropped in a crew, back in « À placer » or on « Nouvel équipage ». Without
// dragging: touch the pilot, then choose his crew. Every change is saved at once, one after the other, and « Annuler »
// takes the last one back; a question is asked only when something would be lost for good.
import {app, state, api, esc, showError, invalidateOtherEndurances, otherGameReady, activeGame} from './core.ts';
import {invalidateStaticHtml} from './static-render.ts';
import {confirmDialog} from './confirm-dialog.ts';
import {refresh} from './refresh.ts';
import {openCall} from './crew-call.ts';
import {entryChangeMessage, allowEntryChange, changeCrewEntry, undoEntryMessage} from './crews.ts';
import type {CrewEntryChange} from './crews.ts';
import {entryPending} from './crew-entry.ts';
import {blockedPilots, concurrentEntries} from '../crews-overview.ts';
import {
  board,
  crewStarts,
  currentStart,
  renderCrewsPage,
  crewBar,
  crewDiscordSummary,
  crewOf,
  crewRegs,
  day,
  gainText,
  hour,
  isTarget,
  pilotRegs,
  requestAvailable
} from './crews-page.ts';

export async function copyToClipboard(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {}
  try {
    const area = document.createElement('textarea');
    area.value = value;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    (document.querySelector('dialog[open]') || document.body).append(area);
    area.select();
    try {
      return document.execCommand('copy');
    } finally {
      area.remove();
    }
  } catch {
    return false;
  }
}

type Undo = (() => void) | null;
const draw = () => state.page === 'crews' && renderCrewsPage(state.crewsFocus, {scroll: false});
// The page as it is now: each reload brings new objects, so a crew is always looked up again by its id.
const startOf = (departureId: string) =>
  (crewStarts(Date.now(), Infinity, {includeEmpty: true}) as CrewStart[]).find(start => start.departure.id === departureId) || null;

/* ---------- Saving: one change after the other, then one reload ---------- */
let queue: Promise<void> = Promise.resolve(),
  waiting = 0;
const typing = () => document.activeElement?.matches?.('.crews-page input');
const doneTyping = () =>
  new Promise<void>(resolve => {
    const check = () => (typing() ? document.addEventListener('focusout', () => setTimeout(check), {once: true}) : resolve());
    check();
  });
// `show` puts the change on the page at once; it is applied again before `send`, as a reload may have come between.
function save(
  departureId: string,
  show: (start: CrewStart) => void,
  send: (start: CrewStart) => Promise<unknown>,
  entryIds: string[] = [],
  onFailure: (error: unknown) => void = showError
) {
  for (const id of entryIds.filter(Boolean)) entryPending.set(id, 'saving');
  const now = startOf(departureId);
  if (now) show(now);
  waiting++;
  document.documentElement.classList.add('crews-saving');
  draw();
  const result = queue.then(async () => {
    try {
      const start = startOf(departureId);
      if (!start) throw new Error('Ce départ n’est plus disponible. Actualise la page.');
      show(start);
      await send(start);
      return true;
    } catch (error) {
      hideToast();
      onFailure(error);
      return false;
    } finally {
      waiting--;
    }
  });
  queue = result.then(async () => {
    if (waiting) return;
    await doneTyping();
    if (waiting) return;
    invalidateOtherEndurances();
    try {
      await refresh();
      if (!waiting) entryPending.clear();
    } catch (error) {
      if (!waiting) for (const id of entryPending.keys()) entryPending.set(id, 'unknown');
      showError(error);
    }
    if (!waiting) {
      document.documentElement.classList.remove('crews-saving');
      draw();
    }
  });
  const refreshed = queue;
  return result.then(async saved => {
    if (!saved) await refreshed;
    return saved;
  });
}

/* ---------- « Jules Martin rejoint Team Dune · Annuler » ---------- */
let toast: HTMLElement | null = null,
  toastTimer: ReturnType<typeof setTimeout> | undefined,
  lastUndo: Undo = null;
function hideToast() {
  clearTimeout(toastTimer);
  toast?.replaceChildren();
  lastUndo = null;
}
export function say(text: string, undo: Undo = null) {
  if (!toast) {
    toast = document.createElement('div');
    toast.className = 'crews-toast';
    toast.setAttribute('role', 'status');
    document.body.append(toast);
  }
  clearTimeout(toastTimer);
  lastUndo = undo;
  toast.innerHTML = `<span>${esc(text)}</span>${undo ? '<button type="button" class="link-button" data-crews-undo>Annuler</button>' : ''}`;
  toastTimer = setTimeout(hideToast, 8000);
}

/* ---------- Moving a pilot ---------- */
const without = (crew: Crew, id: string) => (crew.registrationIds = (crew.registrationIds || []).filter(item => String(item) !== id));
function put(start: CrewStart, regId: string, target: string) {
  for (const crew of start.departure.crews || []) {
    if (crew.id === target) {
      if (!(crew.registrationIds || []).map(String).includes(regId)) crew.registrationIds = [...(crew.registrationIds || []), regId];
    } else without(crew, regId);
  }
}
const versioned = (start: CrewStart, id: string) => {
  const crew = start.crews.find(item => item.id === id);
  if (!crew) throw new Error('Cet équipage n’existe plus. Actualise la page.');
  return crew;
};
const bump = (crew: Crew) => (crew.version = Number(crew.version) + 1);
// The version ties the returned status to the composed roster; a newer server state requires a refresh.
export function reconcileEntry(crew: Crew, states: Row[] = []) {
  const entry = states.find(row => row.id === crew.id && row.version === crew.version);
  if (entry) {
    crew.gameEntered = Boolean(entry.gameEntered);
    crew.gameReview = Boolean(entry.gameReview);
  }
}

// Sends one move. `from` and `to` are crew ids, '' for « À placer ».
function sendMove(departureId: string, regId: string, from: string, to: string) {
  return save(
    departureId,
    start => put(start, regId, to),
    async start => {
      const source = from ? versioned(start, from) : null,
        target = to ? versioned(start, to) : null;
      let result: Row = {};
      if (source && target)
        result = await api(`/api/crews/${from}/members/${regId}`, 'PATCH', {
          version: source.version,
          targetCrewId: to,
          targetVersion: target.version,
          composing: true
        });
      else if (source) result = await api(`/api/crews/${from}/members/${regId}`, 'DELETE', {version: source.version});
      else if (target)
        result = await api(`/api/crews/${to}/members`, 'POST', {registrationId: regId, version: target.version, composing: true});
      for (const crew of [source, target])
        if (crew) {
          bump(crew);
          reconcileEntry(crew, result.entryStates);
        }
    },
    [from, to]
  );
}
// Placed in a crew, a pilot leaves his other categories and his other starts of the day (server/api-crews.ts): asked
// before, since « Annuler » could not bring them back.
function lost(start: CrewStart, reg: Registration) {
  return concurrentEntries(start.event, start.departure, [reg], {
    categoryEntry: state.categoryEntry,
    communityId: state.community?.id
  }).map(({reg: other, departure}) =>
    departure.id === start.departure.id ? other.category : `${other.category} ${day(departure.startsAt)} ${hour(departure.startsAt)}`
  );
}
const confirmLoss = async (reg: Registration, category: string, entries: string[]) =>
  !entries.length ||
  (await confirmDialog(
    `Placer ${reg.name} en ${category} ?`,
    `${entries.length > 1 ? 'Ses autres inscriptions seront retirées' : 'Son autre inscription sera retirée'} : ${entries.join(', ')}.`,
    'Placer'
  ));

async function move(key: string, to: string) {
  board.selected = '';
  const start = currentStart(),
    regs = start ? pilotRegs(start, key) : [];
  if (!start || !regs.length) return void draw();
  const from = crewOf(start, key),
    departureId = start.departure.id;
  if (to === 'new') {
    const categories = [...new Set(regs.map(reg => reg.category))];
    if (categories.length > 1) {
      board.choosing = {pilot: key, categories};
      return void draw();
    }
    return createCrew(categories[0], key);
  }
  if (to === 'pool') {
    if (!from) return void draw();
    const reg = regs[0];
    say(`${reg.name} est à placer`, () => void sendMove(departureId, reg.id, '', from.id));
    return void sendMove(departureId, reg.id, from.id, '');
  }
  const target = start.crews.find(crew => crew.id === to);
  if (!target || target === from) return void draw();
  if (!isTarget(start, target, regs)) {
    draw();
    return say(`${regs[0].name} n’est pas inscrit en ${target.category}`);
  }
  const reg = regs.find(item => item.category === target.category)!;
  const entries = from ? [] : lost(start, reg);
  if (!(await confirmLoss(reg, target.category, entries))) return void draw();
  const back = from?.id || '';
  say(`${reg.name} rejoint ${target.name}`, entries.length ? null : () => void sendMove(departureId, reg.id, to, back));
  void sendMove(departureId, reg.id, back, to);
}

/* ---------- Creating and changing a crew ---------- */
const DRAFT = 'nouvel-equipage';
function freeName(start: CrewStart) {
  const names = new Set((start.event.departures || []).flatMap(item => (item.crews || []).map((crew: Row) => crew.name)));
  for (let number = 1; ; number++) if (!names.has(`Équipage ${number}`)) return `Équipage ${number}`;
}
async function createCrew(category: string, key = '') {
  board.choosing = null;
  const start = currentStart();
  if (!start) return;
  const reg = key ? pilotRegs(start, key).find(item => item.category === category) : undefined,
    from = key ? crewOf(start, key) : undefined;
  if (key && !reg) return void draw();
  const entries = reg && !from ? lost(start, reg) : [];
  if (reg && !(await confirmLoss(reg, category, entries))) return void draw();
  const name = freeName(start),
    departureId = start.departure.id;
  return create(departureId, {name, category, car: ''}, reg && !from ? [reg.id] : [], {
    ...(reg && from ? {transfer: {crewId: from.id, registrationId: reg.id}} : {}),
    after: id => {
      board.naming = id;
      say(
        reg ? `${reg.name} rejoint ${name}` : `${name} créé`,
        entries.length ? null : () => void (from && reg ? undoSplit(departureId, reg.id, id, from.id) : removeCrew(departureId, id))
      );
    }
  });
}
async function undoSplit(departureId: string, regId: string, id: string, back: string) {
  if (await sendMove(departureId, regId, id, back)) void removeCrew(departureId, id, true);
}
function create(
  departureId: string,
  crew: {name: string; category: string; car: string},
  registrationIds: string[],
  options: {
    transfer?: {crewId: string; registrationId: string};
    requestId?: string;
    requestPartialConfirmed?: boolean;
    after?: (id: string) => void;
  } = {}
) {
  return save(
    departureId,
    start => {
      const crews = (start.departure.crews ||= []);
      if (!crews.some(item => item.id === DRAFT))
        crews.push({...crew, id: DRAFT, version: 0, registrationIds, canManage: false} as unknown as Crew);
      start.crews = crews;
    },
    async start => {
      try {
        const source = options.transfer ? versioned(start, options.transfer.crewId) : null;
        const result = await api(`/api/events/${start.event.id}/departures/${departureId}/crews`, 'POST', {
          ...crew,
          join: false,
          registrationIds,
          ...(source ? {transferFrom: {...options.transfer, version: source.version}} : {}),
          ...(options.requestId ? {requestId: options.requestId, requestPartialConfirmed: options.requestPartialConfirmed === true} : {}),
          composing: true
        });
        if (source) {
          without(source, options.transfer!.registrationId);
          bump(source);
          reconcileEntry(source, result.entryStates);
        }
        options.after?.(result.id);
      } finally {
        start.departure.crews = (start.departure.crews || []).filter(item => item.id !== DRAFT);
      }
    },
    options.transfer ? [options.transfer.crewId] : []
  );
}
const removeCrew = (departureId: string, id: string, onlyEmpty = false) =>
  save(
    departureId,
    () => {},
    async start => {
      const crew = versioned(start, id);
      if (onlyEmpty && crew.registrationIds.length) return;
      await api(`/api/crews/${id}`, 'DELETE', {version: crew.version});
      start.departure.crews = (start.departure.crews || []).filter(crew => crew.id !== id);
    }
  );
// Entry confirmation must use exactly the crew and version the manager saw.
const confirming = new Set<string>();
async function changeEntry(start: CrewStart, crew: Crew, entered: boolean, undoToken?: string): Promise<CrewEntryChange | null> {
  const {id, version} = crew;
  if (!crew.canConfirmEntry || confirming.has(id) || entryPending.has(id)) return null;
  confirming.add(id);
  try {
    if (entered && !undoToken && !(await allowEntryChange(crew))) return null;
    say('Enregistrement…');
    let result: CrewEntryChange | null = null;
    const saved = await save(
      start.departure.id,
      () => {},
      async current => {
        const row = versioned(current, id);
        if (!row.canConfirmEntry || row.version !== version) throw Error('Cet équipage a changé. Vérifie sa composition.');
        result = await changeCrewEntry(row, entered, undoToken);
        row.gameEntered = result.gameEntered;
        row.gameReview = result.gameReview;
        row.version = result.version;
      },
      [id]
    );
    if (!saved && start.game !== activeGame) await otherGameReady('upcoming');
    return saved ? result : null;
  } finally {
    confirming.delete(id);
  }
}
async function toggleEntry(start: CrewStart, crew: Crew) {
  const entered = !crew.gameEntered;
  const result = await changeEntry(start, crew, entered);
  if (!result) return;
  const undoToken = result.undoToken;
  say(
    crew.name + ' · ' + entryChangeMessage(entered),
    undoToken
      ? () => {
          const latest = startOf(start.departure.id),
            item = latest?.crews.find(c => c.id === crew.id);
          if (!latest || !item || item.version !== result.version || item.gameEntered !== entered)
            return say('Cet équipage a changé. Vérifie sa composition.');
          // Wait until the board has reconciled its pending save; a queued undo must not bypass that version check.
          void queue.then(async () => {
            const current = startOf(start.departure.id),
              row = current?.crews.find(c => c.id === crew.id);
            if (!current || !row || row.version !== result.version || row.gameEntered !== entered || entryPending.has(row.id))
              return say('Cet équipage a changé. Vérifie sa composition.');
            const changed = await changeEntry(current, row, !entered, undoToken);
            if (changed) say(undoEntryMessage(changed));
          });
        }
      : null
  );
}

function changeCrew(id: string, change: Row): Promise<boolean> {
  const start = currentStart();
  if (!start) return Promise.resolve(false);
  const initial = start.crews.find(crew => crew.id === id);
  const affectsEntry =
    initial &&
    ((change.car !== undefined && change.car !== initial.car) || (change.category !== undefined && change.category !== initial.category));
  return save(
    start.departure.id,
    item => Object.assign(item.crews.find(crew => crew.id === id) || {}, change),
    async item => {
      const crew = versioned(item, id);
      const body = {name: crew.name, category: crew.category, car: crew.car || ''};
      const result = await api(`/api/crews/${id}`, 'PATCH', {...body, version: crew.version});
      bump(crew);
      reconcileEntry(crew, result.entryStates);
    },
    affectsEntry ? [id] : []
  );
}
async function moveCrew(id: string, departureId: string) {
  const start = currentStart(),
    crew = start?.crews.find(item => item.id === id),
    target = start?.event.departures?.find(item => item.id === departureId);
  if (!start || !crew || !target) return;
  const blocked = start.departure.tbd ? [] : blockedPilots(start.departure, crew, target);
  if (blocked.length) return showError(new Error(`Pas disponible sur ce départ : ${blocked.join(', ')}.`));
  if (
    !(await confirmDialog(
      `Passer ${crew.name} au ${day(target.startsAt)} · ${hour(target.startsAt)} ?`,
      'Tous ses pilotes changent de départ.',
      'Changer'
    ))
  )
    return;
  void save(
    start.departure.id,
    () => {},
    async item => {
      const source = versioned(item, id);
      const result = await api(`/api/crews/${id}`, 'PATCH', {departureId, version: source.version});
      bump(source);
      reconcileEntry(source, result.entryStates);
      state.crewsFocus = '';
      state.crewsDeparture = departureId;
    },
    [id]
  );
}

async function act(button: HTMLElement) {
  const {crewsDo: what, id = '', category = '', departure = ''} = button.dataset,
    start = currentStart();
  button.closest('details')?.removeAttribute('open');
  if (!start) return;
  const crew = start.crews.find(item => item.id === id),
    request = start.requests.find((item: Row) => item.id === id);
  if (what === 'new') {
    const categories = start.event.categories || [];
    if (categories.length === 1) return void createCrew(categories[0]);
    board.selected = '';
    board.choosing = {pilot: '', categories};
    draw();
    app.querySelector('.crews-new button')?.focus();
  } else if (what === 'category') void createCrew(category, board.choosing?.pilot || '');
  else if (what === 'cancel') {
    board.choosing = null;
    draw();
  } else if (what === 'call' && crew) {
    void openCall(id, text => {
      say(text);
      draw();
    });
  } else if (what === 'copy-discord' && crew) {
    const ok = await copyToClipboard(crewDiscordSummary(start, crew));
    if (ok) {
      const count = crewRegs(start, crew).length;
      say(`Résumé copié pour Discord : ${crew.name} (${count} pilote${count > 1 ? 's' : ''}, lien inclus)`);
    } else showError(new Error('Impossible de copier le résumé.'));
  } else if (what === 'copy-lmu' && crew) {
    const regs = crewRegs(start, crew),
      unknown = regs.filter(reg => !reg.lmuName?.trim()).map(reg => reg.name);
    if (await copyToClipboard(regs.map(reg => reg.lmuName?.trim() || reg.name).join('\n')))
      say(unknown.length ? `Noms copiés. Nom LMU inconnu, pseudo Discord à la place : ${unknown.join(', ')}` : 'Noms LMU copiés');
    else showError(new Error('Impossible de copier les noms.'));
  } else if (what === 'entered' && crew) {
    await toggleEntry(start, crew);
  } else if (what === 'start') void moveCrew(id, departure);
  else if (what === 'delete' && crew) {
    if (!(await confirmDialog(`Supprimer « ${crew.name} » ?`, 'Ses pilotes restent inscrits.', 'Supprimer'))) return;
    if (await removeCrew(start.departure.id, id)) say(`${crew.name} supprimé`);
  } else if (what === 'accept' && request) {
    const regs = requestAvailable(start, request);
    const ids = regs.map(reg => reg.id);
    if (!ids.length || !ids.includes(String(request.registrationIds[0])))
      return showError(new Error('Le pilote demandeur n’est plus disponible. Actualise la page.'));
    const partial = ids.length !== request.registrationIds.length;
    const entries = regs.flatMap(reg => lost(start, reg).map(text => `${reg.name} (${text})`));
    if (partial || entries.length) {
      const message = [
        partial ? `Certains invités ne sont plus disponibles. Composition restante : ${regs.map(reg => reg.name).join(', ')}.` : '',
        entries.length ? `Ces autres inscriptions seront retirées : ${entries.join(', ')}.` : ''
      ]
        .filter(Boolean)
        .join(' ');
      if (
        !(await confirmDialog(
          partial ? `Créer « ${request.name} » avec ${ids.length} pilote${ids.length === 1 ? '' : 's'} ?` : `Créer « ${request.name} » ?`,
          message,
          'Créer',
          {danger: false}
        ))
      )
        return;
    }
    const {name, category: asked, car} = request;
    if (
      await create(start.departure.id, {name, category: asked, car: car || ''}, ids, {
        requestId: String(request.id),
        requestPartialConfirmed: partial
      })
    )
      say(`${name} créé`);
  } else if (what === 'refuse' && request) {
    if (!(await confirmDialog(`Refuser la demande de ${request.requester} ?`, 'Le pilote est prévenu sur le site.', 'Refuser'))) return;
    void save(
      start.departure.id,
      () => {},
      async () => {
        await api(`/api/crew-requests/${id}/refuse`, 'POST', {});
      }
    );
  }
}

/* ---------- Mouse, finger and keyboard ---------- */
interface Press {
  card: HTMLElement;
  key: string;
  id: number;
  x: number;
  y: number;
  touch: boolean;
  timer?: ReturnType<typeof setTimeout>;
}
interface Drag extends Press {
  ghost: HTMLElement;
  dx: number;
  dy: number;
  over: HTMLElement | null;
}
const HOLD = 280,
  EDGE = 70;
let press: Press | null = null,
  drag: Drag | null = null,
  dragged = false,
  frame = 0;
const zoneAt = (x: number, y: number) => document.elementFromPoint(x, y)?.closest('.crews-page [data-crews-drop]') as HTMLElement | null;

function lift(from: Press) {
  const start = currentStart(),
    regs = start ? pilotRegs(start, from.key) : [];
  if (!start || !regs.length || !from.card.isConnected) return;
  const box = from.card.getBoundingClientRect(),
    ghost = from.card.cloneNode(true) as HTMLElement;
  ghost.classList.add('is-ghost');
  ghost.removeAttribute('data-crews-pilot');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.style.width = `${box.width}px`;
  from.card.classList.add('is-lifted');
  from.card.closest('.crews-page')!.append(ghost);
  board.selected = '';
  const place = app.querySelector('.crews-place');
  if (place) place.hidden = true;
  hideToast();
  drag = {...from, ghost, dx: from.x - box.left, dy: from.y - box.top, over: null};
  dragged = true;
  document.documentElement.classList.add('crews-dragging');
  const source = crewOf(start, from.key);
  app.querySelector('.crews-new[data-crews-drop]')?.classList.add('can-drop');
  if (source) app.querySelector('.crews-pool')?.classList.add('can-drop');
  // Each crew says what he would bring, or why he cannot go there.
  for (const crew of start.crews) {
    const zone = app.querySelector(`[data-crews-drop="${CSS.escape(crew.id)}"]`);
    if (!zone || crew === source) continue;
    const reg = regs.find(item => item.category === crew.category),
      text = zone.querySelector('[data-crews-state]')!;
    zone.classList.add(reg ? 'can-drop' : 'no-drop');
    text.className = `crews-state${reg ? ' is-gain' : ''}`;
    text.textContent = reg ? gainText(start.event, start.departure, crewRegs(start, crew), reg) : `Pas inscrit en ${crew.category}`;
    if (reg) zone.querySelector('[data-crews-bar]')!.innerHTML = crewBar(start.event, start.departure, crewRegs(start, crew), reg);
  }
  follow();
}
function follow() {
  if (!drag) return;
  const speed = drag.y < EDGE ? -10 : drag.y > innerHeight - EDGE ? 10 : 0;
  if (speed) scrollBy(0, speed);
  drag.ghost.style.transform = `translate(${drag.x - drag.dx}px,${drag.y - drag.dy}px)`;
  const zone = zoneAt(drag.x, drag.y);
  if (zone !== drag.over) {
    drag.over?.classList.remove('is-over');
    drag.over = zone;
    if (zone?.matches('.can-drop')) zone.classList.add('is-over');
  }
  frame = requestAnimationFrame(follow);
}
function release(zone: HTMLElement | null) {
  if (!drag) return;
  cancelAnimationFrame(frame);
  const {ghost, key} = drag;
  drag = null;
  ghost.remove();
  document.documentElement.classList.remove('crews-dragging');
  // The marks of the drag are on the live page only: it is drawn again from scratch.
  invalidateStaticHtml(app);
  if (zone) void move(key, zone.dataset.crewsDrop || '');
  else draw();
  setTimeout(() => (dragged = false));
}
function dropPress() {
  clearTimeout(press?.timer);
  press = null;
}
const card = (key: string) => app.querySelector(`[data-crews-pilot="${CSS.escape(key)}"]`);
function unselect() {
  const key = board.selected;
  board.selected = '';
  draw();
  card(key)?.focus({preventScroll: true});
}

if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', event => {
    const target = event.target!.closest?.('[data-crews-pilot]') as HTMLElement | null;
    if (!target || event.button || drag) return;
    dropPress();
    dragged = false;
    const next: Press = {
      card: target,
      key: target.dataset.crewsPilot!,
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      touch: event.pointerType !== 'mouse'
    };
    press = next;
    if (next.touch)
      next.timer = setTimeout(() => {
        if (press !== next) return;
        press = null;
        lift(next);
        navigator.vibrate?.(12);
      }, HOLD);
  });
  document.addEventListener('pointermove', event => {
    if (drag?.id === event.pointerId) {
      drag.x = event.clientX;
      drag.y = event.clientY;
    } else if (press?.id === event.pointerId && Math.hypot(event.clientX - press.x, event.clientY - press.y) > (press.touch ? 10 : 5)) {
      const taken = press;
      dropPress();
      // A finger that moves at once scrolls the page.
      if (taken.touch) return;
      lift(taken);
    }
  });
  const stop = (event: PointerEvent) => {
    dropPress();
    if (drag?.id === event.pointerId) release(event.type === 'pointerup' ? zoneAt(event.clientX, event.clientY) : null);
  };
  document.addEventListener('pointerup', stop);
  document.addEventListener('pointercancel', stop);
  addEventListener('blur', () => release(null));
  document.addEventListener('touchmove', event => drag && event.preventDefault(), {passive: false});
  document.addEventListener('contextmenu', event => {
    if (event.target!.closest?.('[data-crews-pilot]') && (drag || press?.touch)) event.preventDefault();
  });

  document.addEventListener('click', event => {
    const target = event.target!;
    if (target.closest?.('[data-crews-undo]')) {
      const undo = lastUndo;
      hideToast();
      return undo?.();
    }
    if (state.page !== 'crews') return;
    for (const menu of app.querySelectorAll('.crews-more[open]')) if (!menu.contains(target)) menu.open = false;
    const button = target.closest?.('.crews-page button') as HTMLButtonElement | null;
    if (!button || dragged) return;
    const data = button.dataset;
    if ('crewsPilot' in data) {
      if (board.selected === data.crewsPilot) return unselect();
      board.selected = data.crewsPilot!;
      board.choosing = null;
      hideToast();
      draw();
      app.querySelector('.crews-place button')?.focus({preventScroll: true});
    } else if ('crewsTo' in data) {
      const key = board.selected;
      if (!data.crewsTo) return unselect();
      void move(key, data.crewsTo).then(() => card(key)?.focus({preventScroll: true}));
    } else if ('crewsStart' in data) {
      state.crewsFocus = '';
      state.crewsDeparture = data.crewsStart!;
      board.selected = '';
      board.choosing = null;
      hideToast();
      draw();
      app.querySelector(`[data-crews-start="${CSS.escape(data.crewsStart!)}"][aria-pressed="true"]`)?.focus({preventScroll: true});
    } else if ('crewsDo' in data) void act(button);
  });
  document.addEventListener('change', event => {
    const field = event.target as HTMLInputElement;
    if (field.matches?.('[data-crews-car]')) changeCrew(field.dataset.crewsCar, {car: field.value});
    else if (field.matches?.('[data-crews-name]')) {
      const name = field.value.trim();
      if (name) {
        const crew = currentStart()?.crews.find(c => c.id === field.dataset.crewsName);
        const remind = crew?.gameEntered && name !== crew.name;
        void changeCrew(field.dataset.crewsName, {name}).then(ok => {
          if (ok && remind) say('Nom modifié. Pense à le mettre à jour dans le jeu.');
        });
      } else field.value = field.defaultValue;
    }
  });
  document.addEventListener('keydown', event => {
    if (state.page !== 'crews') return;
    if (event.key === 'Enter' && event.target!.matches?.('[data-crews-name]')) (event.target as HTMLInputElement).blur();
    if (event.key !== 'Escape' || document.querySelector('dialog[open],[data-crew-builder-panel]')) return;
    const menu = app.querySelector('.crews-more[open]');
    if (drag) release(null);
    else if (menu) {
      menu.open = false;
      menu.querySelector('summary')?.focus();
    } else if (board.choosing) {
      board.choosing = null;
      draw();
    } else if (board.selected) unselect();
  });
}
