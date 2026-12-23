// Help page content. Written directly in French and English (L(fr, en)) instead of going through the
// text dictionary, so it stays readable and complete in both languages.
// Screenshots come from scripts/help-screenshots.ts (images/help/*.jpg) and must be regenerated
// whenever the screens they show change.
import type {Session} from './front/types.ts';
import {getLocale} from './front/i18n.ts';

const HELP_PAGE_CLASS = 'help-page';
const app = document.getElementById('app');
// Session given by the page (/api/session: user, permissions, modules) or null: the help follows the pilot's
// rights and the community's modules.
let session: Session | null = null;

const L = (fr: string, en: string) => (getLocale() === 'en' ? en : fr);
const can = (permission: string) => (session?.permissions || []).includes(permission);
const events = () => session?.soloRaces === true;
const eventsLabel = () => session?.soloLabel || 'EVENT TDZ';
// EVENT TDZ has types and OPEN / SAFE access; EVENT SOLO (other communities) is open to the « Endurances » permission.
const tdz = () => session?.eventTdz === true;

function accountLabel() {
  const user = session?.user;
  if (!user) return L('Utilisation sans connexion', 'Using the site without signing in');
  return `${user.name} · ${user.role === 'admin' ? L('Administrateur', 'Administrator') : L('Pilote', 'Driver')}`;
}

function helpScreenshot(name: string, alt: string, caption = '') {
  return `<figure class="help-screenshot">
    <img src="/images/help/${name}.jpg?v=4" alt="${alt}" loading="lazy" decoding="async">
    ${caption ? `<figcaption>${caption}</figcaption>` : ''}
  </figure>`;
}

function helpItem(index: number, title: string, body: string, open = false) {
  return `<details class="help-item"${open ? ' open' : ''}>
    <summary><span class="help-index">${String(index).padStart(2, '0')}</span><span>${title}</span><span class="help-chevron" aria-hidden="true">⌄</span></summary>
    <div class="help-item-body">${body}</div>
  </details>`;
}

// The five permissions a Discord role can give (server/access.ts), as set in Administration.
const PERMISSIONS = () => [
  [
    'access',
    L('Accès Endurance Manager', 'Endurance Manager access'),
    L(
      'entrer sur le site de la communauté. Sans elle, tu vois « Accès réservé ».',
      'enter the community’s site. Without it, you see “Restricted access”.'
    )
  ],
  [
    'endurance',
    L('Endurances', 'Endurance races'),
    L('s’inscrire aux endurances et rejoindre un équipage existant.', 'enter endurance races and join an existing crew.')
  ],
  ['solo_open', L('Événements OPEN', 'OPEN events'), L('s’inscrire aux événements OPEN.', 'enter OPEN events.')],
  ['solo_safe', L('Événements SAFE', 'SAFE events'), L('s’inscrire aux événements SAFE (et OPEN).', 'enter SAFE (and OPEN) events.')],
  ['crews', L('Équipages', 'Crews'), L('créer et gérer les équipages.', 'create and manage crews.')],
  [
    'admin',
    L('Administrer', 'Administer'),
    L(
      'le site de la communauté, créer et gérer les courses et les événements, inscrire n’importe quel pilote.',
      'the community site, create and manage races and events, enter any driver.'
    )
  ]
];

// ---------- Every pilot ----------

const navigationSection = () => [
  L('Se repérer', 'Finding your way around'),
  `
  <ul>
    ${events() ? `<li>${L(`<strong>${eventsLabel()}</strong> : le calendrier des événements, toutes simus ;`, `<strong>${eventsLabel()}</strong>: the events calendar, every sim;`)}</li>` : ''}
    <li>${L('<strong>ENDURANCE</strong> : les endurances, avec le choix <strong>LMU</strong> / <strong>iRacing</strong> ;', '<strong>ENDURANCE</strong>: endurance races, with the <strong>LMU</strong> / <strong>iRacing</strong> switch;')}</li>
    <li>${L('<strong>Mes inscriptions</strong> : tout ce où tu es inscrit ;', '<strong>My entries</strong>: everything you entered;')}</li>
    <li>${L('la <strong>cloche</strong> : ce qui te concerne (inscriptions, équipage, rappels) ;', 'the <strong>bell</strong>: what concerns you (entries, crew, reminders);')}</li>
    <li>${L('ton <strong>compte</strong> : Aide, tes communautés et, pour les admins, Administration. Le drapeau change la langue.', 'your <strong>account</strong>: Help, your communities and, for admins, Administration. The flag switches the language.')}</li>
  </ul>
  ${helpScreenshot('nav', L('Barre de navigation', 'Navigation bar'))}`
];

const enduranceListSection = () => [
  L('Les endurances', 'Endurance races'),
  `
  <p>${L('Une carte par course, semaine par semaine : la date, les heures de départ, les catégories et leurs inscrits. Un badge montre ta situation. « Horaires à confirmer » : tu t’inscris sur un départ « à définir ».', 'One card per race, week by week: the date, start times, categories and how many entered. A badge shows where you stand. “Schedule to be confirmed”: you enter a start “to be set”.')}</p>
  <p>${L('Au-dessus : <strong>À venir</strong>, <strong>Mes courses</strong> (dès que tu es inscrit), <strong>Archivés</strong> et <strong>Filtres</strong>.', 'Above: <strong>Upcoming</strong>, <strong>My races</strong> (once you have entered), <strong>Archived</strong> and <strong>Filters</strong>.')}</p>
  ${helpScreenshot('endurance-list', L('Liste des endurances', 'Endurance list'))}`
];

const enduranceEntrySection = () => [
  L('S’inscrire à une endurance', 'Entering an endurance race'),
  `
  <p>${L('Sur la page de la course, chaque départ a ses boutons :', 'On the race page, each start has its buttons:')}</p>
  <ul>
    <li>${L('<strong>M’inscrire</strong> : une fenêtre en 3 étapes : tes catégories (une, plusieurs ou toutes) et tes voitures, tes heures d’absence ou <strong>Je la fais tout seul</strong>, le récapitulatif. Au récapitulatif, tes coéquipiers souhaités et un commentaire, si tu veux ;', '<strong>Enter</strong>: a 3-step window: your categories (one, several or all) and cars, the hours you are away or <strong>I’ll do it alone</strong>, the summary. In the summary, the teammates you wish for and a comment, if you like;')}</li>
    <li>${L('<strong>Absent</strong> : tu préviens que tu ne seras pas là. Ton nom va dans la liste <strong>Absents</strong>, en bas de la page ; un clic de plus l’enlève ;', '<strong>Absent</strong>: you say you won’t be there. Your name goes in the <strong>Absent</strong> list at the bottom of the page; one more click removes it;')}</li>
    <li>${L('une fois inscrit, <strong>Me désinscrire</strong> (en rouge) retire toutes tes catégories ; <strong>…</strong> pour modifier ton inscription.', 'once entered, <strong>Withdraw</strong> (in red) removes all your categories; <strong>…</strong> to edit your entry.')}</li>
  </ul>
  <div class="help-tip">${L('<strong>Conseil :</strong> ne coche que les heures où tu es vraiment là, c’est ce qui sert à organiser les relais.', '<strong>Tip:</strong> only tick the hours you are really there; that is what relay planning relies on.')}</div>
  ${helpScreenshot('endurance-starts', L('Les départs d’une endurance', 'Starts of an endurance race'))}
  ${helpScreenshot('register-hours', L('Tes heures d’absence', 'The hours you are away'))}`
];

const crewsSection = () => [
  L('Les équipages', 'Crews'),
  `
  <p>${L('Dans un départ, chaque équipage a sa carte : sa couleur, sa catégorie, ses pilotes et sa voiture. Les heures d’absence sont à côté des noms ; une ligne rouge « Personne 18h–19h » signale une période sans pilote.', 'In a start, each crew has its card: colour, category, drivers and car. Hours away are beside the names; a red “Nobody 18h–19h” line flags a period with no driver.')}</p>
  <ul>
    <li>${L('<strong>Rejoindre</strong> : un équipage de ta catégorie pas encore <strong>inscrit dans le jeu</strong> ;', '<strong>Join</strong>: a crew of your category not yet <strong>entered in the game</strong>;')}</li>
    <li>${L('<strong>Quitter</strong> : tu restes inscrit, sans équipage ;', '<strong>Leave</strong>: you stay entered, without a crew;')}</li>
    <li>${L('le carré <strong>Créer un équipage</strong> et <strong>Gérer</strong> : avec l’autorisation Équipages.', 'the <strong>Create a crew</strong> square and <strong>Manage</strong>: with the Crews permission.')}</li>
  </ul>
  <p>${L('Les inscrits encore libres sont dans <strong>Pilotes sans équipage</strong>, pratique pour trouver un coéquipier.', 'Drivers still free are under <strong>Drivers without a crew</strong>, handy to find a teammate.')}</p>
  ${helpScreenshot('crews', L('Les équipages d’un départ', 'Crews of a start'))}`
];

const eventsSection = () => [
  eventsLabel(),
  `
  <p>${
    tdz()
      ? L(
          'Le calendrier des événements, toutes simus (LMU, iRacing, AMS2, ACE). Chaque carte montre la simu, le type et l’accès : <strong>OPEN</strong> (tous) ou <strong>SAFE</strong> (pilotes SAFE). Les <strong>Filtres</strong> trient par simu, type, dates et ta situation.',
          'The events calendar, every sim (LMU, iRacing, AMS2, ACE). Each card shows the sim, the type and the access: <strong>OPEN</strong> (everyone) or <strong>SAFE</strong> (SAFE drivers). <strong>Filters</strong> sort by sim, type, dates and where you stand.'
        )
      : L(
          'Le calendrier des événements, toutes simus (LMU, iRacing, AMS2, ACE). Les <strong>Filtres</strong> trient par simu, dates et ta situation.',
          'The events calendar, every sim (LMU, iRacing, AMS2, ACE). <strong>Filters</strong> sort by sim, dates and where you stand.'
        )
  }</p>
  <ul>
    <li>${L('chaque manche a son <strong>M’inscrire</strong> et son <strong>Absent</strong> ; sans catégorie à choisir, un clic suffit ;', 'each round has its own <strong>Enter</strong> and <strong>Absent</strong>; with no category to pick, one click is enough;')}</li>
    <li>${L('places limitées : une fois complet, tu passes en <strong>liste d’attente</strong> et tu montes dès qu’une place se libère ;', 'limited places: once full, you go on the <strong>waiting list</strong> and move up as soon as a place frees up;')}</li>
    <li>${L('le mot de passe du serveur n’est visible que des inscrits ;', 'the server password is shown to entered drivers only;')}</li>
    ${!tdz() ? '' : `<li>${L('un événement SAFE sans l’accès SAFE : le bouton <strong>Comment devenir SAFE</strong> mène au salon Discord qui l’explique.', 'a SAFE event without SAFE access: the <strong>How to become SAFE</strong> button leads to the Discord channel that explains it.')}</li>`}
  </ul>
  ${helpScreenshot('event-page', L('Un événement en deux manches', 'An event in two rounds'))}`
];

const myEntriesSection = () => [
  L('Mes inscriptions', 'My entries'),
  `
  <p>${L('Une carte par course à venir, avec ta catégorie, ton départ et ton équipage. <strong>Voir la course</strong> ouvre sa page ; le <strong>+</strong> déplie ton équipage et les autres inscrits.', 'One card per upcoming race, with your category, start and crew. <strong>View race</strong> opens its page; the <strong>+</strong> unfolds your crew and the other drivers.')}</p>
  ${helpScreenshot('my-entries', L('Mes inscriptions', 'My entries'))}`
];

const bellSection = () => [
  L('La cloche', 'The bell'),
  `
  <p>${L('Elle prévient quand quelqu’un s’inscrit sur ton départ, rejoint ou quitte ton équipage, change sa voiture, ou quand la course change. Si ta communauté a activé les rappels, elle te rappelle ta course 24 h avant.', 'It tells you when someone enters your start, joins or leaves your crew, changes its car, or when the race changes. If your community turned reminders on, it reminds you of your race 24 h before.')}</p>`
];

function rightsSection() {
  const mine = PERMISSIONS().filter(([key]) => key !== 'access' && can(key) && ((events() && tdz()) || !key.startsWith('solo_')));
  const list = PERMISSIONS().filter(([key]) => (events() && tdz()) || !key.startsWith('solo_'));
  const yours = !session?.user
    ? ''
    : `<p>${mine.length ? `${L('Tes autorisations ici :', 'Your permissions here:')} ${mine.map(([, name]) => `<strong>${name}</strong>`).join(', ')}.` : L('Tu n’as aucune autorisation ici.', 'You have no permission here.')}</p>`;
  return [
    L('Ce que tu peux faire', 'What you can do'),
    `
    <p>${L('Tes droits viennent de tes <strong>rôles sur le Discord</strong> de la communauté. Ses admins choisissent ce que chaque rôle permet :', 'Your rights come from your <strong>roles on the community’s Discord</strong>. Its admins choose what each role allows:')}</p>
    <ul>${list.map(([, name, text]) => `<li><strong>${name}</strong> : ${text}</li>`).join('')}</ul>
    <p>${L('Avec l’accès seul, tu vois les courses sans pouvoir t’inscrire. Un rôle donné sur Discord compte ici en quelques minutes.', 'With access only, you see the races but cannot enter them. A role given on Discord counts here within minutes.')}</p>
    ${yours}`
  ];
}

// ---------- Admins ----------

const createEnduranceSection = () => [
  L('Créer une endurance', 'Creating an endurance race'),
  `
  <p>${L('Dans <strong>Planning</strong>, <strong>＋</strong> puis <strong>Endurance</strong> ouvre une fenêtre en 4 étapes : informations (nom, durée, type, circuit), catégories, départs, récapitulatif. Les heures sont celles de Paris. Coche <strong>Horaires à confirmer</strong> si tu ne connais que le jour. Facultatif : limites de piste, pneus, grille et partage du volant, affichés en icônes sur la page de la course.', 'In <strong>Planning</strong>, <strong>＋</strong> then <strong>Endurance</strong> opens a 4-step window: information (name, length, type, circuit), categories, starts, summary. Times are Paris time. Tick <strong>Schedule to be confirmed</strong> if you only know the day. Optional: track limits, tyres, grid and fair share, shown as icons on the race page.')}</p>
  <p>${L('Sur la page de la course : <strong>Copier le lien</strong>, <strong>Modifier l’événement</strong> et <strong>Supprimer l’événement</strong>. Si tu changes un horaire, préviens les pilotes.', 'On the race page: <strong>Copy link</strong>, <strong>Edit event</strong> and <strong>Delete event</strong>. If you change a start time, tell the drivers.')}</p>
  ${helpScreenshot('admin-create-endurance', L('Créer une endurance', 'Creating an endurance race'))}`
];

const createEventSection = () => [
  L('Préparer ton planning', 'Preparing your schedule'),
  `
  <p>${L(`L’onglet <strong>Planning</strong> montre le mois. Les courses officielles y sont déjà. Appuie sur <strong>＋</strong> le jour voulu et choisis : un événement, une endurance${tdz() ? ', une course LMU Solo ensemble' : ''} ou un stream sans course. Le formulaire reprend les réglages de ton dernier événement du même genre : il reste le circuit et les catégories.`, `The <strong>Planning</strong> tab shows the month. Official races are already there. Tap <strong>＋</strong> on the day you want and choose: an event, an endurance race${tdz() ? ', an LMU Solo race together' : ''} or a stream without a race. The form takes over the settings of your last event of the same kind: only the circuit and categories are left.`)}</p>
  <p>${L('Tout ce que tu ajoutes est <strong>Pas publié</strong> : seuls les admins le voient. <strong>Publier</strong> met en ligne les semaines cochées, maintenant ou au jour et à l’heure de ton choix.', 'Everything you add is <strong>Pas publié</strong> (not published): only admins see it. <strong>Publier</strong> puts the ticked weeks online, now or at the day and time you choose.')}</p>
  <p>${tdz() ? L('Le type SAFE ou OPEN décide qui peut s’inscrire : c’est vérifié par le site.', 'The SAFE or OPEN type decides who can enter: the site checks it.') : L('Tous les pilotes avec l’autorisation Endurances peuvent s’inscrire.', 'Every driver with the Endurance races permission can enter.')}</p>
  ${helpScreenshot('admin-create-event', L('Préparer un événement', 'Preparing an event'))}`
];

const otherPilotsSection = () => [
  L('Inscrire un pilote, gérer les équipages', 'Entering a driver, managing crews'),
  `
  <p>${L('Dans un départ, le menu <strong>…</strong> → <strong>Inscrire un autre pilote</strong> : choisis son compte Discord parmi les membres. Tu peux aussi modifier son inscription tant que le départ n’a pas commencé.', 'In a start, the <strong>…</strong> menu → <strong>Enter another driver</strong>: pick their Discord account among the members. You can also edit their entry until the start begins.')}</p>
  <p>${L('Sur chaque équipage, <strong>Gérer</strong> change le nom, la voiture et les pilotes ; <strong>Marquer « Inscrit dans LMU »</strong> dit aux pilotes que l’équipage est bien inscrit dans le jeu, et plus personne ne le rejoint tout seul ; <strong>Supprimer</strong> garde les inscriptions de ses pilotes. Une fois le départ commencé, tout est figé.', 'On each crew, <strong>Manage</strong> changes the name, car and drivers; <strong>Mark “Entered in LMU”</strong> tells drivers the crew is really entered in the game, and nobody joins it on their own any more; <strong>Delete</strong> keeps its drivers’ entries. Once the start has begun, everything is frozen.')}</p>`
];

const administrationSection = () => [
  L('Administration', 'Administration'),
  `
  <p>${L('Menu du compte → <strong>Administration</strong>, en 4 parties :', 'Account menu → <strong>Administration</strong>, in 4 parts:')}</p>
  <ul>
    <li>${L('<strong>Vue d’ensemble</strong> : l’état du serveur Discord, les étapes de démarrage et ce qui demande ton attention ;', '<strong>Overview</strong>: the Discord server’s state, the getting-started steps and what needs your attention;')}</li>
    <li>${L('<strong>Membres et rôles</strong> : les membres venus sur le site et, dans <strong>Rôles</strong>, ce que chaque rôle Discord permet. Coche <strong>Accès Endurance Manager</strong> sur les rôles qui peuvent entrer ;', '<strong>Members and roles</strong>: the members who came to the site and, under <strong>Roles</strong>, what each Discord role allows. Tick <strong>Endurance Manager access</strong> on the roles that may enter;')}</li>
    <li>${L('<strong>Modules</strong> : ce qui s’allume ou s’éteint (voir ci-dessous) ;', '<strong>Modules</strong>: what can be switched on or off (see below);')}</li>
    <li>${L('<strong>Apparence</strong> : nom, couleur et bannière, avec un aperçu.', '<strong>Appearance</strong>: name, colour and banner, with a preview.')}</li>
  </ul>
  <p>${L('Les rôles se donnent sur Discord, jamais ici.', 'Roles are given on Discord, never here.')}</p>
  ${helpScreenshot('admin-modules', L('Les modules', 'Modules'))}`
];

const modulesSection = () => [
  L('Les modules en bref', 'Modules in short'),
  `
  <ul>
    <li>${L('<strong>Récap de la semaine sur Discord</strong> : le bot publie un récap général, ou <strong>une catégorie par course</strong> dès sa publication (salon « infos-de-la-course » et vocaux des équipages), supprimée 24 h après le dernier départ ;', '<strong>Weekly recap on Discord</strong>: the bot posts a general recap, or <strong>one category per race</strong> as soon as it is published (“infos-de-la-course” channel and crew voice channels), deleted 24 h after the last start;')}</li>
    <li>${L('<strong>Salons d’équipage</strong> : un salon vocal par équipage, à son nom, ouvert le lundi de la semaine de la course (tout de suite s’il est créé cette semaine-là) et supprimé 2 h après la course ;', '<strong>Crew channels</strong>: a voice channel per crew, named after it, opened on the Monday of the race week (at once if created that week) and deleted 2 h after the race;')}</li>
    <li>${L('<strong>Rappels de course</strong> : 24 h avant dans la cloche, 24 h et 1 h avant dans le salon de l’équipage ;', '<strong>Race reminders</strong>: 24 h before in the bell, 24 h and 1 h before in the crew channel;')}</li>
    <li>${L('<strong>Endurances iRacing officielles</strong> : les séries en équipe et les événements spéciaux ajoutés tout seuls, horaires compris ;', '<strong>Official iRacing endurance races</strong>: team series and special events added by themselves, times included;')}</li>
    <li>${L(`<strong>${eventsLabel()}</strong> : le calendrier des événements, toutes simus ;`, `<strong>${eventsLabel()}</strong>: the events calendar, every sim;`)}</li>
  </ul>`
];

const diagnosticsSection = () => [
  L('Diagnostics', 'Diagnostics'),
  `
  <p>${L('L’onglet <strong>Diagnostics</strong> liste les erreurs remontées par les navigateurs pendant 14 jours : de quoi repérer un problème avant qu’on te le signale.', 'The <strong>Diagnostics</strong> tab lists errors reported by browsers over 14 days: enough to spot a problem before anyone reports it.')}</p>`
];

export function renderHelp(current: Session | null = null) {
  if (!app) return;
  session = current;
  const admin = session?.user?.role === 'admin';
  const sections = [
    navigationSection(),
    ...(events() ? [eventsSection()] : []),
    enduranceListSection(),
    enduranceEntrySection(),
    crewsSection(),
    myEntriesSection(),
    bellSection(),
    rightsSection(),
    ...(admin
      ? [
          createEnduranceSection(),
          ...(events() ? [createEventSection()] : []),
          otherPilotsSection(),
          administrationSection(),
          modulesSection(),
          diagnosticsSection()
        ]
      : [])
  ];
  app.innerHTML = `<section class="${HELP_PAGE_CLASS}">
    <header class="help-hero">
      <span class="help-kicker">ENDURANCE MANAGER</span>
      <h1>${admin ? L('AIDE PILOTE & ADMIN', 'DRIVER & ADMIN HELP') : L('AIDE', 'HELP')}</h1>
      <p>${L('S’inscrire, s’organiser en équipage', 'Enter, organize your crew')}${admin ? L(' et gérer ta communauté.', ' and run your community.') : '.'}</p>
      <span class="help-account-badge">${accountLabel()}</span>
    </header>
    <div class="help-list">${sections.map((item, index) => helpItem(index + 1, item[0], item[1], index === 0)).join('')}</div>
  </section>`;
  window.scrollTo({top: 0, behavior: 'smooth'});
}
