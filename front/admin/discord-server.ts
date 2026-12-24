// « Discord »: the server as its members see it, with what the bot puts there. Each thing the bot does is a button.
import type {Row} from '../types.ts';
import {esc, plural} from '../space-ui.ts';
import {
  BOT_NAMES,
  RACES_CHANNEL,
  SIM_NAMES,
  TASKS,
  apart,
  eventChannel,
  eventsPlace,
  hasEvents,
  isOn,
  isPrivate,
  showsEvents,
  simsOf,
  weekChannel,
  type Task
} from './discord-answers.ts';

interface Line {
  name: string;
  id?: string;
  kind: 'text' | 'thread' | 'voice' | 'message';
  bot?: boolean;
  task?: Task;
}
interface Group {
  id: string;
  name: string;
  bot?: boolean;
  lines: Line[];
}
const icon = (paths: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
const ICONS = {
  text: icon('<path d="M5 9h15M4 15h15M10 4L8 20M16 4l-2 16"/>'),
  thread: icon('<path d="M5 4v7a4 4 0 0 0 4 4h10M15 11l4 4-4 4"/>'),
  message: icon('<path d="M4 5h16v11H9l-5 4z"/>'),
  voice: icon('<path d="M4 9v6h4l5 4V5L8 9H4ZM17 9a4 4 0 0 1 0 6"/>')
};
const byPosition = (a: Row, b: Row) => (a.position || 0) - (b.position || 0);

// The races and crews of this week as the bot sees them, else an example.
function examples(found: Row | null) {
  const races = (sim: string): string[] => {
    const names = (found?.threads || []).filter((item: Row) => item.sim === sim).map((item: Row) => item.name);
    return names.length ? names.slice(0, 2) : [sim === 'lmu' ? '6h de Spa' : '8h de Watkins Glen'];
  };
  const crews = (sims: string[]): string[] => {
    const names = (found?.crews || []).filter((item: Row) => sims.includes(item.sim)).map((item: Row) => `${item.race} · ${item.name}`);
    return names.length ? names.slice(0, 3) : sims.map(sim => `${races(sim)[0]} · Équipage A`);
  };
  return {races, crews};
}

function serverGroups(answers: Row, places: Row[], found: Row | null): Group[] {
  const texts = places.filter(item => item.type !== 4).sort(byPosition),
    line = (item: Row): Line => ({name: item.name, id: item.id, kind: 'text'});
  const groups: Group[] = [
    {id: 'top', name: '', lines: texts.filter(item => !item.parentId).map(line)},
    ...places
      .filter(item => item.type === 4)
      .sort(byPosition)
      .map(item => ({id: item.id, name: item.name, lines: texts.filter(text => text.parentId === item.id).map(line)}))
  ];
  const {races, crews} = examples(found),
    sims = simsOf(answers);
  const after = (id: string | undefined, added: Group[]) => {
    const index = groups.findIndex(group => group.id === (id || 'top'));
    groups.splice(index < 0 ? groups.length : index + 1, 0, ...added);
  };
  // Lines put in a channel of the server (its messages, its threads), or just below it.
  const at = (id: string, lines: Line[]) => {
    for (const group of groups) {
      const index = group.lines.findIndex(item => item.id === id);
      if (index < 0) continue;
      const skip = group.lines.slice(index + 1).findIndex(item => item.kind !== 'thread' && item.kind !== 'message');
      group.lines.splice(skip < 0 ? group.lines.length : index + 1 + skip, 0, ...lines);
      return;
    }
  };
  const threads = (of: string[]): Line[] => of.flatMap(sim => races(sim).map(name => ({name, kind: 'thread' as const, bot: true})));
  const week = (name: string, of: string[]): Line[] => [{name, kind: 'text', bot: true, task: 'fils'}, ...threads(of)];
  const voices = (of: string[]): Line[] =>
    answers.voices ? crews(of).map((name, index) => ({name, kind: 'voice', bot: true, ...(index ? {} : {task: 'voc'})})) : [];
  const events: Line = {name: eventChannel(), kind: 'text', bot: true, task: 'cal'};
  const own = (key: string, copy: unknown, under: string, lines: Line[] = []): Group => ({
    id: key,
    name: `${BOT_NAMES[key]}${copy === true && isPrivate(places, under) ? ' 🔒' : ''}`,
    bot: true,
    lines
  });

  if (answers.mode === 'events') {
    const extra = showsEvents(answers) ? [events] : [];
    after(
      answers.under,
      apart(answers)
        ? sims.map(sim => own(sim, answers.copy, answers.under, [...week(RACES_CHANNEL, [sim]), ...extra, ...voices([sim])]))
        : [own('main', answers.copy, answers.under, [...week(RACES_CHANNEL, sims), ...extra, ...voices(sims)])]
    );
  } else {
    const cats: Record<string, Group> = Object.fromEntries(
      (apart(answers) ? sims : ['main']).map(key => [key, own(key, answers.copy, answers.under)])
    );
    const put = (value: string, sim: string | null, lines: Line[], inside: Line[]) => {
      if (!value) return;
      if (value.startsWith('in:')) at(value.slice(3), inside);
      else if (value === 'bot') cats[sim || 'main']?.lines.push(...lines);
      else if (value.startsWith('bot-')) cats[value.slice(4)]?.lines.push(...lines);
      else if (groups.some(group => group.id === value)) groups.find(group => group.id === value)!.lines.unshift(...lines);
      else at(value, lines);
    };
    const message = (name: string, task: Task): Line => ({name, kind: 'message', bot: true, task});
    for (const [key, of] of (apart(answers) ? sims.map(sim => [sim, [sim]]) : [['all', sims]]) as [string, string[]][])
      put(answers.week?.[key], apart(answers) ? key : null, week(weekChannel(answers, key), of), [
        message(`Endurances ${of.map(sim => SIM_NAMES[sim]).join(' et ')}`, 'fils'),
        ...threads(of)
      ]);
    const place = eventsPlace(answers);
    if (showsEvents(answers)) {
      const line = message('Events de la semaine', 'cal');
      if (place === 'same')
        for (const key of apart(answers) ? sims : ['all']) {
          const value = answers.week?.[key];
          if (value?.startsWith('in:')) at(value.slice(3), [line]);
          else
            for (const group of [...groups, ...Object.values(cats)]) {
              const index = group.lines.findIndex(item => item.task === 'fils' && item.kind === 'text');
              if (index >= 0 && !group.lines.some(item => item.task === 'cal')) group.lines.splice(index + 1, 0, line);
            }
        }
      else put(place, null, [events], [line]);
    }
    const made = Object.values(cats).filter(group => group.lines.length);
    if (made.length) after(answers.under, made);
    if (answers.voices)
      if (answers.pit === 'existing')
        (groups.find(group => group.id === (answers.pitAt || 'top')) || groups[0]).lines.push(...voices(sims));
      else after(answers.pitAt, [own('pit', answers.pitCopy, answers.pitAt, voices(sims))]);
  }
  if (answers.announce) at(answers.announce, [{name: 'Affiche du jour', kind: 'message', bot: true, task: 'aff'}]);
  if (isOn('cher', answers)) {
    const call: Line = {name: 'Recherche de pilotes', kind: 'message', bot: true, task: 'cher'};
    if (answers.calls !== 'thread') at(answers.calls, [call]);
    else {
      const lines = groups.find(group => group.lines.some(item => item.kind === 'thread'))?.lines;
      lines?.splice(lines.findIndex(item => item.kind === 'thread') + 1, 0, call);
    }
  }
  if (answers.requests) at(answers.requests, [{name: 'Demandes d’équipage', kind: 'message', bot: true, task: 'dem'}]);
  return groups;
}

// state: what each thing says on the right ([words, tone]); chosen: the one shown beside.
export function serverMarkup(answers: Row, places: Row[], found: Row | null, chosen: Task | '', state: (task: Task) => [string, string]) {
  // Its state is said once, on its first line.
  const said = new Set<Task>();
  const button = (task: Task, line: Line | null) => {
    const [text, tone] = state(task),
      name = line?.name || TASKS[task].name;
    const again = said.has(task);
    said.add(task);
    return `<button type="button" class="sp-task${line ? '' : ' is-off'}" data-task="${task}" aria-pressed="${task === chosen}">${ICONS[line?.kind || 'message']}<b translate="no">${esc(name)}</b>${name === TASKS[task].name ? '' : `<small>${TASKS[task].name}</small>`}${again ? '' : `<em class="sp-${tone}">${text}</em>`}</button>`;
  };
  const plain = (line: Line) =>
    `<span class="sp-channel${line.bot ? ' is-bot' : ''}" data-kind="${line.kind}">${ICONS[line.kind]}<span translate="no">${esc(line.name)}</span></span>`;
  const drawn = (group: Group) => {
    if (!group.lines.some(line => line.bot)) {
      if (!group.name && !group.lines.length) return '';
      return `<li><h3>${esc(group.name || 'Hors catégorie')}${group.lines.length ? ` <small>${plural(group.lines.length, 'salon')}</small>` : ''}</h3></li>`;
    }
    // The channels the bot does not touch are counted, except the ones right next to its own.
    const near = (index: number) => [index - 1, index, index + 1].some(at => group.lines[at]?.bot);
    let html = '',
      away: Line[] = [];
    const flush = () => {
      if (away.length)
        html += away.length > 1 ? `<span class="sp-channel is-more">+ ${plural(away.length, 'salon')}</span>` : plain(away[0]);
      away = [];
    };
    group.lines.forEach((line, index) => {
      if (!near(index)) return void away.push(line);
      flush();
      html += line.task ? button(line.task, line) : plain(line);
    });
    flush();
    return `<li class="${group.bot ? 'is-bot' : ''}">${group.name ? `<h3 translate="no">${esc(group.name)}</h3>` : ''}${html}</li>`;
  };
  const off = (Object.keys(TASKS) as Task[]).filter(task => (task !== 'cal' || hasEvents()) && !isOn(task, answers));
  // An answer that points to a channel no longer there stays in reach.
  const html = serverGroups(answers, places, found).map(drawn).join(''),
    lost = (Object.keys(TASKS) as Task[]).filter(task => isOn(task, answers) && !html.includes(`data-task="${task}"`));
  return `<ul>${html}</ul>${lost.length ? `<h3>${places.length ? 'Salon introuvable' : 'Allumé'}</h3>${lost.map(task => button(task, null)).join('')}` : ''}${off.length ? `<h3>Éteint</h3>${off.map(task => button(task, null)).join('')}` : ''}`;
}
