// « Modules »: a card shows an excerpt of what the pilots see, one sentence, its switch. Saved at once.
import type {Row} from '../types.ts';
import {api, esc, say} from '../space-ui.ts';
import {state, type Refresh} from './state.ts';

interface Module {
  key: string;
  name: string;
  text: string;
  picture: string;
  settings?: string;
  always?: string;
}
const race = (kind: string, when: string, name: string, side: string) =>
  `<div class="sp-x-race" data-kind="${kind}"><span><b>${name}</b><small>${when}</small></span><em>${side}</em></div>`;
const PICTURES = {
  iracing:
    race('iracing', 'Sam. · 4 départs', 'PETIT LE MANS', 'M’inscrire') +
    race('iracing', 'Dim. · 2 départs', 'PCC · WATKINS GLEN', 'M’inscrire'),
  weekly: `<div class="sp-x-times"><b>LMGT3 · Monza</b><span>18h00</span><span>18h20</span><span>18h40</span><b>Hypercar · Fuji</b><span>18h10</span><span>18h40</span><span>19h10</span></div>`,
  events: race('events', 'Mer. · 20h30', 'EVENT GT3 · MONZA', '18 / 24') + race('events', 'Ven. · 21h', 'EVENT GT4 · IMOLA', 'Complet'),
  streamer: `<div class="sp-x-list"><span>Pour qui roules-tu ?</span><b class="is-on">Streamer 1</b><b>Streamer 2</b></div>`,
  category: `<div class="sp-x-list"><span>Tes catégories</span><b class="is-on"><img src="/images/HC.png" alt=""></b><b><img src="/images/LMP2.png" alt=""></b><b class="is-on"><img src="/images/category-small/GT3.webp" alt=""></b></div>`,
  reviews: `<div class="sp-x-review"><b aria-hidden="true">★★★★<i>★</i></b><p>« Belle course, départ un peu tard. »</p></div>`
};

function groups(): {title: string; modules: Module[]}[] {
  const {modules} = state.settings,
    tdz = modules.eventTdzAvailable === true;
  return [
    {
      title: 'Les courses du calendrier',
      modules: [
        {
          key: 'iracingImport',
          name: 'COURSES iRACING',
          text: 'Le calendrier officiel, à jour tout seul.',
          picture: PICTURES.iracing,
          settings:
            '<li><span>Le calendrier officiel</span><button type="button" class="sp-button" data-iracing-import>Relire</button></li>'
        },
        ...(modules.lmuSoloAvailable
          ? [{key: 'lmuWeeklySolo', name: 'COURSES SOLO LMU', text: 'Les courses de la semaine dans le jeu.', picture: PICTURES.weekly}]
          : []),
        {
          key: 'soloRaces',
          name: esc(modules.eventsLabel || 'EVENTS'),
          text: 'Tes propres courses, en un clic, avec liste d’attente.',
          picture: PICTURES.events,
          settings: tdz
            ? `<li><span>Lien « Comment devenir SAFE »</span><button type="button" class="sp-button" data-safe-guide>${modules.safeGuideUrl ? 'Modifier' : 'Ajouter'}</button></li>`
            : ''
        },
        ...(modules.grindfestAvailable
          ? [{key: 'grindfest', name: 'GRIDFEST', text: 'L’inscription chez un streamer.', picture: PICTURES.streamer}]
          : [])
      ]
    },
    {
      title: 'L’inscription et l’après-course',
      modules: [
        {
          key: 'categoryEntry',
          name: 'PAR CATÉGORIE',
          text: 'Le pilote choisit sa catégorie, les responsables forment les équipages.',
          picture: PICTURES.category
        },
        {
          key: 'eventReviews',
          name: 'AVIS DES PILOTES',
          text: 'Demander un avis après chaque course.',
          picture: PICTURES.reviews,
          always: '<li><span>Avis reçus</span><button type="button" class="sp-button" data-reviews>Lire</button></li>'
        }
      ]
    }
  ];
}
const card = (item: Module) => {
  const on = state.settings.modules[item.key] === true,
    rows = (on && item.settings ? item.settings : '') + (item.always || '');
  return `<li class="sp-card sp-module${on ? ' is-on' : ''}" data-module-tile="${item.key}"><div class="sp-module-picture" aria-hidden="true">${item.picture}</div>
    <label class="sp-switch-row"><span><strong>${item.name}</strong><small>${item.text}</small></span><span class="admin-switch"><input type="checkbox" role="switch" data-module="${item.key}" aria-label="${item.name}" ${on ? 'checked' : ''}><i aria-hidden="true"></i></span></label>${rows ? `<ul class="sp-rows">${rows}</ul>` : ''}</li>`;
};
export const modulesMarkup = () =>
  groups()
    .map(group => `<h2 class="sp-title">${group.title}</h2><ul class="sp-grid is-modules">${group.modules.map(card).join('')}</ul>`)
    .join('');
export const modulesOn = () =>
  groups()
    .flatMap(group => group.modules)
    .filter(item => state.settings.modules[item.key] === true).length;

export async function saveModule(box: HTMLInputElement, refresh: Refresh) {
  const key = box.dataset.module,
    on = box.checked,
    name = box.getAttribute('aria-label');
  box.disabled = true;
  const save = async (value: boolean) => {
    await api('/api/community/modules', 'PATCH', {[key]: value});
    await refresh();
  };
  try {
    await save(on);
    say(`${name} : ${on ? 'allumé' : 'éteint'}`, () => void save(!on).catch(error => say(error.message)));
  } catch (error: any) {
    box.checked = !on;
    box.disabled = false;
    say(error.message);
  }
}

// The official iRacing calendars at once (they also come by themselves).
export async function importIracing(button: HTMLButtonElement) {
  const several = (count: number) => (count > 1 ? 's' : '');
  button.disabled = true;
  button.textContent = 'Lecture…';
  try {
    const {created, completed, repaired, updated, disabled, partial}: Row = await api('/api/admin/iracing-import', 'POST', {});
    const parts = [
      created && `${created} course${several(created)} ajoutée${several(created)}`,
      updated && `${updated} mise${several(updated)} à jour`,
      completed && `${completed} horaire${several(completed)} complété${several(completed)}`,
      repaired && `${repaired} circuit${several(repaired)} complété${several(repaired)}`
    ].filter(Boolean);
    say(
      disabled
        ? 'La lecture du calendrier iRacing est coupée.'
        : `${partial ? 'Lu en partie' : parts.length ? '✓ À jour' : '✓ Déjà à jour'}${parts.length ? ` : ${parts.join(', ')}` : ''}.`
    );
  } catch (error: any) {
    say(error.message);
  }
  button.disabled = false;
  button.textContent = 'Relire';
}
