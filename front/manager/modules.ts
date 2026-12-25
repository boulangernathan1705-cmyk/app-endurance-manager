// « Modules »: every community at once, one row per module. A box is saved at once in the community it names, like the
// switch of its administrators (front/admin/modules.ts); nothing of Discord is here.
import type {Row} from '../types.ts';
import {api, esc, say} from '../space-ui.ts';
import {ordered} from './tabs.ts';
import {state} from './state.ts';

const MODULES: [string, string][] = [
  ['iracingImport', 'Courses iRacing'],
  ['lmuWeeklySolo', 'Courses solo LMU'],
  ['soloRaces', 'Events'],
  ['grindfest', 'Gridfest'],
  ['categoryEntry', 'Par catégorie'],
  ['eventReviews', 'Avis des pilotes'],
  ['combos', 'Plugin SimHub']
];
const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const colour = (item: Row) => (item.accent ? ` style="--sp-color:${esc(item.accent)}"` : '');

export function modulesMarkup() {
  const list = ordered(state.platform.communities),
    box = (key: string, name: string, item: Row) =>
      key === 'grindfest' && !item.gridfest
        ? '<td></td>'
        : `<td><button type="button" role="switch" class="sp-box" aria-checked="${item.modules.includes(key)}" aria-label="${name}, ${esc(item.name)}" data-box="${key}" data-slug="${esc(item.slug)}"${colour(item)}>${CHECK}</button></td>`;
  return `<div class="sp-card sp-matrix"><table><thead><tr><td></td>${list
    .map(
      item =>
        `<th scope="col"${colour(item)}><a href="?commu=${esc(item.slug)}#modules" translate="no" aria-label="${esc(item.name)}">${esc(item.shortName)}</a></th>`
    )
    .join('')}</tr></thead><tbody>${MODULES.map(
    ([key, name]) => `<tr><th scope="row">${name}</th>${list.map(item => box(key, name, item)).join('')}</tr>`
  ).join('')}</tbody></table></div>`;
}

// One at a time: the server writes the modules of a community together, two answers at once would lose one.
let saving: Promise<unknown> = Promise.resolve();
export function saveBox(button: HTMLButtonElement) {
  const {box: key, slug} = button.dataset as {box: string; slug: string},
    item = (): Row => state.platform.communities.find((row: Row) => row.slug === slug),
    name = MODULES.find(([module]) => module === key)![1],
    on = button.getAttribute('aria-checked') !== 'true';
  const save = (value: boolean) => {
    saving = saving.then(async () => {
      const {modules} = await api('/api/community/modules', 'PATCH', {[key]: value}, slug);
      item().modules = Object.keys(modules).filter(module => modules[module] === true);
    });
    const done = saving;
    saving = done.catch(() => {});
    // Gridfest also turns the events on: the column says what the server kept.
    return done.finally(() => {
      for (const box of document.querySelectorAll(`[data-box][data-slug="${slug}"]`) as Iterable<HTMLElement>)
        box.setAttribute('aria-checked', String(item().modules.includes(box.dataset.box)));
    });
  };
  const failed = (error: Error) => say(error.message);
  button.setAttribute('aria-checked', String(on));
  save(on).then(() => say(`${name} : ${on ? 'allumé' : 'éteint'} chez ${item().shortName}`, () => void save(!on).catch(failed)), failed);
}
