import type {CrewGroup, CrewStart, Row} from '../types.ts';
import {app, state, esc, notifyRender, logo} from './core.ts';
import {pilotName, pilotCars, pilotNote} from './pilot-card.ts';
import {catalogForGame, gameEnteredLabel} from '../../shared/catalog.ts';
import {
  buildWorkshop,
  compatiblePairs,
  teamPreview,
  freePilots,
  movePilot,
  pairKey,
  assessPilot,
  workshopProgress,
  type Pair,
  type Team,
  type Workshop,
  type WorkshopPilot
} from '../crew-workshop-model.ts';
import {availableMinutes} from '../crews-overview.ts';
import {workshopExamples} from '../crew-workshop-examples.ts';
let groups: CrewGroup[] = [],
  active = '',
  scope = '',
  drafts = new Map(),
  selected = '',
  notice = '',
  classic: (() => void) | undefined,
  seq = 0,
  filter = 'all',
  lastSignature = '',
  categoryFilter = '',
  teamFilter = 'all',
  expanded = new Set();
const fmt = (m: number) => (m % 60 ? Math.floor(m / 60) + 'h' + String(m % 60).padStart(2, '0') : m / 60 + 'h');
const date = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit'
});
const key = (g: CrewGroup) => g.game + ':' + g.event.id;
const depLabel = (d: Row | undefined) =>
  d?.tbd || d?.hideClock ? 'Horaire à confirmer' : d ? date.format(Number(d.startsAt)) : 'Choisir un départ';
const clone = (teams: Team[]) => teams.map(x => ({...x, members: [...x.members]}));
const snapshot = (m: Row) =>
  JSON.stringify([
    m.teams,
    [...m.people],
    [...m.departures].map(([k, d]) => [k, d.startsAt, d.tbd]),
    m.event.officialScheduleStatus,
    m.event.version,
    m.event.durationMinutes,
    m.event.durationHours
  ]);
const current = () => drafts.get(active);
function load(group: CrewGroup) {
  const model = buildWorkshop(group, state.community?.id),
    signature = snapshot(model),
    k = key(group);
  let draft = drafts.get(k);
  if (!draft || (!draft.history.length && draft.signature !== signature)) {
    draft = {model, teams: clone(model.teams), signature, history: [], stale: false};
    drafts.set(k, draft);
  } else draft.stale = draft.signature !== signature;
  return draft;
}
function save(next: Team[]) {
  const d = current();
  if (!d || d.stale) return;
  d.history.push(clone(d.teams));
  d.teams = next;
  selected = '';
  notice = '';
  paint();
}
function drop(pilot: string, target: any) {
  const d = current();
  if (!d || d.stale) return;
  const result = movePilot(d.model, d.teams, pilot, target);
  if (result.error) {
    notice = result.error;
    paint();
    return;
  }
  if (result.teams === d.teams) {
    selected = '';
    paint();
    return;
  }
  save(result.teams!);
}
function add(pilot = '') {
  const d = current();
  if (!d || d.stale || d.model.event.officialScheduleStatus) return;
  const t = {
    id: 'draft-' + ++seq,
    name: 'Nouvel équipage ' + seq,
    category: '',
    departureId: '',
    car: '',
    gameEntered: false,
    editable: true,
    members: [],
    existing: false,
    missing: 0
  };
  let next = [...d.teams, t];
  if (pilot) {
    const result = movePilot(d.model, next, pilot, t.id);
    if (result.error) {
      notice = result.error;
      paint();
      return;
    }
    next = result.teams!;
  }
  save(next);
}
const bar = (slots: any[], coverage = false) =>
  '<div class="cw-bar" style="--cells:' +
  Math.max(1, slots.length) +
  '" aria-label="' +
  esc(slots.map((x: Row) => String(x)).join(', ')) +
  '">' +
  slots
    .map(
      (x: number) =>
        '<i class="' + (coverage ? (x === 0 ? 'hole' : x === 1 ? 'fragile' : 'safe') : x ? 'on' : '') + '">' + (coverage ? x : '') + '</i>'
    )
    .join('') +
  '</div>';
function pilotCard(p: WorkshopPilot, model: Workshop, game: string, compact = false, editable = true) {
  if (!p) return '';
  const pick = selected === p.id;
  // One line per category, whatever his number of starts.
  const regs = [...new Map(p.options.map(o => [o.category, o.reg])).values()];
  const opts = p.options
    .map(
      o =>
        '<div class="cw-option"><span>' +
        esc(depLabel(model.departures.get(o.departureId))) +
        ' · ' +
        esc(o.category) +
        '</span><b>' +
        fmt(availableMinutes(model.event, o.reg)) +
        '</b></div>' +
        bar(teamPreview(model, {members: [p.id], ...o}).slots.map(s => s.count))
    )
    .join('');
  return (
    '<article class="cw-pilot crews-pilot ' +
    (pick ? 'selected' : '') +
    (compact ? ' compact' : '') +
    '" ' +
    (editable ? 'draggable="true" data-cw-pilot="' + esc(p.id) + '"' : '') +
    '><button type="button" class="cw-pilot-head" ' +
    (editable ? 'data-cw-select="' + esc(p.id) + '" aria-pressed="' + pick + '"' : 'disabled') +
    '><span class="cw-grip" data-cw-handle aria-hidden="true">⠿</span>' +
    (regs[0] ? pilotName(regs[0]) : '<strong>' + esc(p.name) + '</strong>') +
    '<span>' +
    (pick ? '✓' : '') +
    '</span></button>' +
    (compact
      ? ''
      : pilotCars(regs, game as 'lmu' | 'iracing') +
        pilotNote(regs) +
        '<details class="cw-pilot-details" data-cw-details="pilot-' +
        esc(p.id) +
        '" ' +
        (expanded.has('pilot-' + p.id) ? 'open' : '') +
        '><summary>Disponibilités par départ</summary>' +
        opts +
        '</details>') +
    '</article>'
  );
}
function crewCard(team: Team, d: Row, game: string) {
  const m = d.model,
    pairs = compatiblePairs(m, team.members).filter(p => !team.category || p.category === team.category);
  const available = team.members.length
    ? pairs
    : [...m.departures.keys()].flatMap(departureId =>
        (m.event.categories || [])
          .filter((c: string) => !team.category || c === team.category)
          .map((category: string) => ({departureId, category}))
      );
  const result = teamPreview(m, team);
  const valid = team.members.length && pairs.some(p => p.departureId === team.departureId && p.category === team.category);
  const ready = valid && team.car && result.missing === 0 && !team.missing;
  const editable = team.editable && !d.stale;
  const possible = selected && editable ? assessPilot(m, d.teams, selected, team.id) : null;
  const hint = possible && !possible.error && possible.preferred ? impactText(possible) : '';
  const carList = [...new Set([team.car, ...(catalogForGame(game).cars[team.category] || [])].filter(Boolean))];
  return (
    '<article class="cw-team crews-crew ' +
    (possible ? (possible.error ? 'cw-blocked' : 'cw-target') : '') +
    '" data-cw-target="' +
    esc(team.id) +
    '"><div class="cw-team-head"><strong>' +
    esc(team.name) +
    '</strong><span class="' +
    (ready ? 'crews-chip is-ok cw-ok' : 'crews-chip is-warn cw-warn') +
    '">' +
    (ready ? 'Prêt' : 'À compléter') +
    '</span></div><div class="cw-team-meta">' +
    (team.category ? logo(team.category, game) + ' ' + esc(team.category) : 'Catégorie à définir') +
    (team.gameEntered ? ' · ✓ ' + gameEnteredLabel(game) : '') +
    '</div><label>Départ / catégorie<select data-cw-pair="' +
    esc(team.id) +
    '" ' +
    (!editable ? 'disabled' : '') +
    '><option value="">Choisir…</option>' +
    available
      .map(
        p =>
          '<option value="' +
          esc(pairKey(p.departureId, p.category)) +
          '" ' +
          (p.departureId === team.departureId && p.category === team.category ? 'selected' : '') +
          '>' +
          esc(depLabel(m.departures.get(p.departureId)) + ' · ' + p.category) +
          '</option>'
      )
      .join('') +
    '</select></label><label>Voiture<select data-cw-car="' +
    esc(team.id) +
    '" ' +
    (!editable ? 'disabled' : '') +
    '><option value="">À définir</option>' +
    carList.map(c => '<option ' + (c === team.car ? 'selected' : '') + '>' + esc(c) + '</option>').join('') +
    '</select></label><div class="cw-members">' +
    team.members
      .map(
        (k: string) =>
          '<div class="cw-member">' +
          pilotCard(m.people.get(k), m, game, true, editable && !m.blocked.has(k)) +
          (editable
            ? '<button type="button" data-cw-remove="' + esc(k) + '" aria-label="Retirer ' + esc(m.people.get(k)?.name) + '">×</button>'
            : '') +
          '</div>'
      )
      .join('') +
    (team.missing ? '<small>' + team.missing + ' inscription(s) non modifiable(s)</small>' : '') +
    '</div>' +
    (editable
      ? '<button type="button" class="secondary-button cw-drop" data-cw-add="' +
        esc(team.id) +
        '" ' +
        (!selected || possible?.error ? 'disabled' : '') +
        '>' +
        (possible?.error ? 'Incompatible' : '＋ Déposer / affecter le pilote') +
        '</button>'
      : '<small>Équipage en lecture seule</small>') +
    '<div class="cw-coverage"><span>Couverture</span><b class="' +
    (valid && result.missing === 0 ? 'cw-ok' : 'cw-warn') +
    '">' +
    (valid ? fmt(result.covered) + ' / ' + fmt(result.total) : 'Départ à choisir') +
    '</b></div>' +
    (hint ? '<p class="cw-impact">' + esc(hint) + '</p>' : '') +
    (valid
      ? bar(
          result.slots.map(s => s.count),
          true
        ) +
        '<small>' +
        fmt(result.missing) +
        ' non couvertes · ' +
        fmt(result.fragile) +
        ' avec un seul pilote</small>'
      : '') +
    (valid && result.hasCarPreferences
      ? '<small>' +
        esc(result.commonCars.length ? 'Voitures communes : ' + result.commonCars.join(', ') : 'Préférences voiture différentes') +
        '</small>'
      : '') +
    (editable
      ? '<details data-cw-details="team-' +
        esc(team.id) +
        '" ' +
        (expanded.has('team-' + team.id) ? 'open' : '') +
        '><summary>Réglages</summary><label>Nom<input data-cw-name="' +
        esc(team.id) +
        '" maxlength="60" value="' +
        esc(team.name) +
        '"></label><button type="button" data-cw-entered="' +
        esc(team.id) +
        '">' +
        (team.gameEntered ? 'Retirer' : 'Marquer') +
        ' « ' +
        gameEnteredLabel(game) +
        ' »</button>' +
        (!team.existing && !team.members.length
          ? '<button type="button" data-cw-delete="' + esc(team.id) + '">Supprimer le brouillon</button>'
          : '') +
        '</details>'
      : '') +
    '</article>'
  );
}
function edit(id: string, patch: Row) {
  const d = current();
  if (!d || d.stale || !d.teams.find((t: Team) => t.id === id)?.editable) return;
  save(d.teams.map((t: Team) => (t.id === id ? {...t, ...patch} : t)));
}
function summary(g: CrewGroup) {
  const d = load(g);
  return {...workshopProgress(d.model, d.teams), requests: g.stats.requests};
}
function impactText(a: Row) {
  const p = a.preferred;
  if (!p) return '';
  return (
    (a.changesDeparture ? 'Autre départ · ' : '') +
    (a.requiresChoice ? 'Départ à choisir · ' : '') +
    (p.gain ? '+' + fmt(p.gain) + ' couvertes · ' : '') +
    fmt(p.covered) +
    '/' +
    fmt(p.total) +
    ' couvertes' +
    (p.relief > 0 ? ' · ' + fmt(p.relief) + ' moins fragiles' : '')
  );
}
function progress(s: Row) {
  return (
    '<div class="cw-progress"><div><span>Pilotes affectés</span><strong>' +
    s.placed +
    '/' +
    s.total +
    '</strong></div><div class="cw-progress-track"><i style="width:' +
    (s.total ? (100 * s.placed) / s.total : 0) +
    '%"></i></div><div><span class="' +
    (s.free ? 'cw-warn' : 'cw-ok') +
    '">' +
    s.free +
    ' libres</span><span class="' +
    (s.incomplete ? 'cw-warn' : 'cw-ok') +
    '">' +
    s.incomplete +
    ' équipage(s) à compléter</span></div>' +
    (s.protected ? '<small>' + s.protected + ' pilote(s) protégé(s)</small>' : '') +
    '</div>'
  );
}
function quickTargets(d: Row) {
  if (!selected) return '';
  const candidates = d.teams
    .map((t: Team) => ({t, a: assessPilot(d.model, d.teams, selected, t.id)}))
    .filter(({a}: Row) => !a.error && a.preferred)
    .sort(
      (x: Row, y: Row) =>
        x.a.preferred.missing - y.a.preferred.missing ||
        x.a.preferred.fragile - y.a.preferred.fragile ||
        y.a.preferred.gain - x.a.preferred.gain
    );
  return (
    '<div class="cw-quick"><div class="cw-quick-head"><strong>' +
    esc(d.model.people.get(selected)?.name) +
    ' · Affecter à</strong><button type="button" class="link-button" data-cw-clear>Annuler</button></div><div class="cw-quick-list">' +
    candidates
      .map(
        ({t, a}: Row) =>
          '<button type="button" class="secondary-button cw-quick-target" data-cw-add="' +
          esc(t.id) +
          '"><strong>' +
          esc(t.name) +
          '</strong><small>' +
          esc(impactText(a)) +
          '</small></button>'
      )
      .join('') +
    '<button type="button" class="secondary-button" data-cw-new>＋ Nouvel équipage</button></div>' +
    (candidates.length ? '' : '<small>Aucun équipage existant compatible.</small>') +
    '</div>'
  );
}

function paint() {
  const root = app.querySelector('[data-cw-root]');
  if (!root) return;
  const g = groups.find(g => key(g) === active),
    d = g && load(g);
  let html =
    '<div class="cw-title"><div><h1 class="page-title">ÉQUIPAGES</h1><p>Atelier de composition</p></div><button type="button" class="secondary-button" data-cw-classic>Ancienne vue</button></div><p class="cw-banner">Aperçu DEV · modifications en brouillon uniquement.</p>';
  if (!g || !d) {
    const rows = groups.map(g => ({g, s: summary(g)}));
    const real = rows.filter(({g, s}) => !g.event.demo && (filter === 'all' || s.free || s.requests || s.ready < s.teams));
    const demo = rows.filter(({g}) => g.event.demo);
    const card = ({g, s}: Row) =>
      '<button type="button" class="cw-race ' +
      (g.game === 'lmu' ? 'is-lmu' : 'is-iracing') +
      '" data-cw-open="' +
      esc(key(g)) +
      '"><small>' +
      esc(depLabel(g.starts[0]?.departure)) +
      ' · ' +
      esc(g.game === 'lmu' ? 'LMU' : 'iRacing') +
      (g.event.demo ? ' · Données fictives' : '') +
      '</small><strong>' +
      esc(g.event.name) +
      '</strong>' +
      progress(s) +
      '<span>' +
      s.ready +
      '/' +
      s.teams +
      ' équipages prêts' +
      (s.requests ? ' · ' + s.requests + ' demande(s)' : '') +
      '</span><span class="cw-race-action">Ouvrir l’atelier →</span></button>';
    html +=
      '<div class="cw-tabs event-filter"><button type="button" class="event-filter-button" data-cw-filter="all" aria-pressed="' +
      (filter === 'all') +
      '">Toutes les courses</button><button type="button" class="event-filter-button" data-cw-filter="todo" aria-pressed="' +
      (filter === 'todo') +
      '">À préparer</button></div><h2 class="cw-section-title">Courses de la communauté</h2><div class="cw-races">' +
      real.map(card).join('') +
      '</div>' +
      (real.length
        ? ''
        : '<p class="cw-muted">Aucune course réelle dans cette vue. Les exemples ci-dessous sont disponibles pour tester.</p>') +
      '<h2 class="cw-section-title">Courses de test</h2><p class="cw-muted">Pilotes et équipages fictifs préremplis, uniquement dans cet atelier.</p><div class="cw-races">' +
      demo.map(card).join('') +
      '</div>';
  } else {
    const allFree = freePilots(d.model, d.teams),
      s = summary(g),
      categories = [...new Set(allFree.flatMap(p => p.options.map(o => o.category)))];
    const free = allFree.filter(p => !categoryFilter || p.options.some(o => o.category === categoryFilter));
    const teams = d.teams.filter(
      (t: Team) =>
        teamFilter === 'all' ||
        !t.car ||
        !t.members.length ||
        !compatiblePairs(d.model, t.members).some(p => p.departureId === t.departureId && p.category === t.category) ||
        teamPreview(d.model, t).missing ||
        t.missing
    );
    html +=
      '<button type="button" class="link-button" data-cw-back>← Toutes les courses</button><div class="cw-race-head"><h2>' +
      esc(g.event.name) +
      (g.event.demo ? ' · Test' : '') +
      '</h2><small>' +
      s.total +
      ' pilotes · ' +
      s.free +
      ' pilotes libres · ' +
      s.ready +
      '/' +
      s.teams +
      ' équipages prêts · ' +
      s.requests +
      ' demande(s)</small>' +
      progress(s) +
      '</div><div class="cw-tools"><button type="button" class="secondary-button" data-cw-undo ' +
      (!d.history.length || d.stale ? 'disabled' : '') +
      '>↶ Annuler</button><button type="button" class="secondary-button" data-cw-reset>Réinitialiser</button><span>' +
      d.history.length +
      ' modification(s) en brouillon</span></div>' +
      (d.stale ? '<p class="cw-error">Les données du site ont changé. Recharge les données avant de poursuivre.</p>' : '') +
      (notice ? '<p class="cw-error" role="status">' + esc(notice) + '</p>' : '') +
      (selected ? quickTargets(d) : '') +
      '<div class="cw-board"><section class="cw-pool" data-cw-free><div class="cw-column-head"><h3>Pilotes libres · ' +
      allFree.length +
      '</h3><select aria-label="Filtrer les pilotes" data-cw-category><option value="">Toutes catégories</option>' +
      categories.map(c => '<option ' + (c === categoryFilter ? 'selected' : '') + '>' + esc(c) + '</option>').join('') +
      '</select></div><div class="cw-pool-list">' +
      free.map(p => pilotCard(p, d.model, g.game, false, !d.stale && !d.model.event.officialScheduleStatus)).join('') +
      (free.length ? '' : '<p>Aucun pilote libre.</p>') +
      '</div>' +
      (selected ? '<button data-cw-release>Remettre le pilote en liste libre</button>' : '') +
      '</section><section class="cw-teams"><div class="cw-column-head"><h3>Équipages · ' +
      d.teams.length +
      '</h3><select aria-label="Filtrer les équipages" data-cw-team-filter><option value="all" ' +
      (teamFilter === 'all' ? 'selected' : '') +
      '>Tous</option><option value="incomplete" ' +
      (teamFilter === 'incomplete' ? 'selected' : '') +
      '>À compléter</option></select></div><div class="cw-team-list">' +
      teams.map((t: Team) => crewCard(t, d, g.game)).join('') +
      '<button type="button" class="primary-button cw-new" data-cw-new ' +
      (d.stale || d.model.event.officialScheduleStatus ? 'disabled' : '') +
      '>＋ Nouvel équipage</button></div></section></div>' +
      (d.model.blocked.size
        ? '<p class="cw-muted">Certaines inscriptions multiples ou hors communauté sont protégées et non modifiables dans cet aperçu.</p>'
        : '') +
      (s.requests ? '<p class="cw-muted">Les demandes réelles restent accessibles dans l’ancienne vue.</p>' : '');
  }
  const pos = root.querySelector('.cw-pool-list')?.scrollLeft || 0;
  if (root.innerHTML !== html) {
    root.innerHTML = html;
    const list = root.querySelector('.cw-pool-list');
    if (list) list.scrollLeft = pos;
  }
}
export function renderCrewWorkshop(input: CrewGroup[], {focus = '', onClassic}: {focus?: string; onClassic?: () => void} = {}) {
  const nextScope = JSON.stringify([state.user?.id, state.community?.id, state.access, state.permissions]);
  if (scope !== nextScope) {
    scope = nextScope;
    drafts.clear();
    active = '';
    selected = '';
    notice = '';
    filter = 'all';
    categoryFilter = '';
    teamFilter = 'all';
    expanded.clear();
  }
  groups = [...input, ...workshopExamples(Date.now(), state.community?.id)];
  classic = onClassic;
  if (focus) {
    const g = groups.find(g => g.starts.some((s: Row) => s.departure.id === focus));
    if (g) active = key(g);
  }
  if (!groups.some(g => key(g) === active)) {
    active = '';
    selected = '';
  }
  const signature = JSON.stringify(groups.map(g => [key(g), g.event.version, g.stats, snapshot(buildWorkshop(g, state.community?.id))]));
  if (!app.querySelector('[data-cw-root]')) {
    app.innerHTML = '<div class="crews-page cw" data-cw-root></div>';
    lastSignature = '';
  }
  if (signature !== lastSignature) {
    lastSignature = signature;
    paint();
    notifyRender();
  } else if (!app.querySelector('[data-cw-root]')?.children.length) paint();
  return true;
}
if (typeof document !== 'undefined') {
  document.addEventListener('click', e => {
    const el = e.target!.closest?.('[data-cw-root] button');
    if (!el || el.disabled) return;
    const a = el.dataset,
      d = current();
    if ('cwClassic' in a) {
      classic?.();
      return;
    }
    if ('cwOpen' in a) {
      state.crewsFocus = '';
      active = a.cwOpen;
      selected = '';
      notice = '';
      categoryFilter = '';
      teamFilter = 'all';
      expanded.clear();
      paint();
      window.scrollTo(0, 0);
      return;
    }
    if ('cwBack' in a) {
      state.crewsFocus = '';
      active = '';
      selected = '';
      notice = '';
      paint();
      window.scrollTo(0, 0);
      return;
    }
    if ('cwFilter' in a) {
      filter = a.cwFilter;
      paint();
      return;
    }
    if (!d) return;
    if ('cwSelect' in a) {
      selected = selected === a.cwSelect ? '' : a.cwSelect;
      notice = '';
      paint();
      return;
    }
    if ('cwClear' in a) {
      selected = '';
      notice = '';
      paint();
      return;
    }
    if ('cwReset' in a) {
      if (d.history.length && !confirm('Abandonner les modifications du brouillon ?')) return;
      drafts.delete(active);
      selected = '';
      notice = '';
      paint();
      return;
    }
    if ('cwUndo' in a) {
      if (d.history.length && !d.stale) {
        d.teams = d.history.pop();
        selected = '';
        notice = '';
        paint();
      }
      return;
    }
    if ('cwNew' in a) {
      add(selected);
      return;
    }
    if ('cwAdd' in a && selected) {
      drop(selected, a.cwAdd);
      return;
    }
    if ('cwRelease' in a && selected) {
      drop(selected, '');
      return;
    }
    if ('cwRemove' in a) {
      drop(a.cwRemove, '');
      return;
    }
    if ('cwEntered' in a) {
      edit(a.cwEntered, {gameEntered: !d.teams.find((t: Team) => t.id === a.cwEntered)?.gameEntered});
      return;
    }
    if ('cwDelete' in a) {
      save(d.teams.filter((t: Team) => t.id !== a.cwDelete));
    }
  });
  document.addEventListener('change', e => {
    const el = e.target!;
    if (!el.closest?.('[data-cw-root]')) return;
    const a = el.dataset,
      d = current();
    if (!d) return;
    if ('cwCategory' in a) {
      categoryFilter = el.value;
      paint();
      return;
    }
    if ('cwTeamFilter' in a) {
      teamFilter = el.value;
      paint();
      return;
    }
    if ('cwPair' in a && el.value) {
      const [departureId, category] = JSON.parse(el.value),
        t = d.teams.find((t: Team) => t.id === a.cwPair);
      if (t) edit(t.id, {departureId, category, car: category === t.category ? t.car : ''});
    }
    if ('cwCar' in a) edit(a.cwCar, {car: el.value});
    if ('cwName' in a) edit(a.cwName, {name: el.value.trim() || 'Équipage'});
  });
  document.addEventListener(
    'toggle',
    e => {
      const el = e.target!;
      if (!el.matches?.('[data-cw-details]') || !el.isConnected) return;
      if (el.open) expanded.add(el.dataset.cwDetails);
      else expanded.delete(el.dataset.cwDetails);
    },
    true
  );
  let dragging = '',
    touch: {pointer: number; x: number; y: number; moved: boolean; p: string} | null = null,
    suppressClick = false;
  const targetAt = (x: number, y: number) => document.elementFromPoint(x, y)?.closest('[data-cw-target],[data-cw-free],[data-cw-new]');
  function clearTargets() {
    document.querySelectorAll('.cw-hover,.cw-hover-bad').forEach(el => {
      el.classList.remove('cw-hover', 'cw-hover-bad');
      delete el.dataset.cwHoverHint;
    });
  }
  function highlight(t: Row, p: string) {
    clearTargets();
    if (!t || !current()) return;
    const a = t.hasAttribute('data-cw-target') ? assessPilot(current().model, current().teams, p, t.dataset.cwTarget) : null;
    t.classList.add(a?.error ? 'cw-hover-bad' : 'cw-hover');
    if (a && !a.error) t.dataset.cwHoverHint = impactText(a);
  }
  function applyDrop(t: Row, p: string) {
    clearTargets();
    if (!t) return;
    if (t.hasAttribute('data-cw-new')) add(p);
    else drop(p, t.dataset.cwTarget || '');
  }
  document.addEventListener('pointerdown', e => {
    const h = e.target!.closest?.('[data-cw-handle]'),
      p = h?.closest('[data-cw-pilot]');
    if (!p || e.pointerType === 'mouse') return;
    touch = {pointer: e.pointerId, p: p.dataset.cwPilot, x: e.clientX, y: e.clientY, moved: false};
    h.setPointerCapture?.(e.pointerId);
  });
  document.addEventListener('pointermove', e => {
    if (!touch || touch.pointer !== e.pointerId) return;
    if (Math.hypot(e.clientX - touch.x, e.clientY - touch.y) > 12) touch.moved = true;
    if (touch.moved) {
      highlight(targetAt(e.clientX, e.clientY), touch.p);
      if (e.clientY > innerHeight - 65) window.scrollBy(0, 12);
      else if (e.clientY < 65) window.scrollBy(0, -12);
    }
  });
  document.addEventListener('pointerup', e => {
    if (!touch || touch.pointer !== e.pointerId) return;
    const t = touch;
    touch = null;
    if (t.moved) {
      suppressClick = true;
      setTimeout(() => {
        suppressClick = false;
      }, 400);
      applyDrop(targetAt(e.clientX, e.clientY), t.p);
    }
  });
  document.addEventListener('pointercancel', () => {
    touch = null;
    clearTargets();
  });
  document.addEventListener(
    'click',
    e => {
      if (suppressClick && e.target!.closest?.('[data-cw-root]')) {
        e.preventDefault();
        e.stopImmediatePropagation();
        suppressClick = false;
      }
    },
    true
  );
  document.addEventListener('dragstart', e => {
    const p = e.target!.closest?.('[data-cw-pilot]');
    if (!p || !e.dataTransfer) return;
    dragging = p.dataset.cwPilot;
    e.dataTransfer.setData('text/plain', dragging);
    e.dataTransfer.effectAllowed = 'move';
  });
  document.addEventListener('dragover', e => {
    const t = e.target!.closest?.('[data-cw-target],[data-cw-free],[data-cw-new]');
    if (dragging && t) {
      e.preventDefault();
      highlight(t, dragging);
    }
  });
  document.addEventListener('drop', e => {
    if (!dragging) return;
    const t = e.target!.closest?.('[data-cw-target],[data-cw-free],[data-cw-new]');
    if (!t) return;
    e.preventDefault();
    const p = dragging;
    dragging = '';
    applyDrop(t, p);
  });
  document.addEventListener('dragend', () => {
    dragging = '';
    clearTargets();
  });
}
