// Help page content.
// Screenshots come from scripts/help-screenshots.ts (images/help/*.jpg) and must be regenerated
// whenever the screens they show change.
import type {Session} from './front/types.ts';

const HELP_PAGE_CLASS = 'help-page';
const app = document.getElementById('app');
// Session given by the page (/api/session: user, permissions, modules) or null: the help follows the pilot's
// rights and the community's modules.
let session: Session | null = null;

const can = (permission: string) => (session?.permissions || []).includes(permission);
const events = () => session?.soloRaces === true;
const eventsLabel = () => session?.soloLabel || 'EVENT TDZ';
// EVENT TDZ has types and OPEN / SAFE access; EVENT SOLO (other communities) is open to the « Endurances » permission.
const tdz = () => session?.eventTdz === true;

function accountLabel() {
  const user = session?.user;
  if (!user) return 'Utilisation sans connexion';
  return `${user.name} · ${user.role === 'admin' ? 'Administrateur' : 'Pilote'}`;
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
  ['access', 'Accès Endurance Manager', 'entrer sur le site de la communauté. Sans elle, tu vois « Accès réservé ».'],
  ['endurance', 'Endurances', 's’inscrire aux endurances et rejoindre un équipage existant.'],
  ['solo_open', 'Événements OPEN', 's’inscrire aux événements OPEN.'],
  ['solo_safe', 'Événements SAFE', 's’inscrire aux événements SAFE (et OPEN).'],
  ['crews', 'Équipages', 'créer et gérer les équipages.'],
  ['admin', 'Administrer', 'le site de la communauté, créer et gérer les courses et les événements, inscrire n’importe quel pilote.']
];

// ---------- Every pilot ----------

const navigationSection = () => [
  'Se repérer',
  `
  <ul>
    ${events() ? `<li><strong>${eventsLabel()}</strong> : le calendrier des événements, toutes simus ;</li>` : ''}
    <li><strong>ENDURANCE</strong> : les endurances, avec le choix <strong>LMU</strong> / <strong>iRacing</strong> ;</li>
    <li><strong>Mes inscriptions</strong> : tout ce où tu es inscrit ;</li>
    <li>la <strong>cloche</strong> : ce qui te concerne (inscriptions, équipage, rappels) ;</li>
    <li>ton <strong>compte</strong> : Aide, tes communautés et, pour les admins, Administration.</li>
  </ul>
  ${helpScreenshot('nav', 'Barre de navigation')}`
];

const enduranceListSection = () => [
  'Les endurances',
  `
  <p>Une carte par course, semaine par semaine : la date, les heures de départ, les catégories et leurs inscrits. Un badge montre ta situation. « Horaires à confirmer » : tu t’inscris sur un départ « à définir ».</p>
  <p>Au-dessus : <strong>À venir</strong>, <strong>Mes courses</strong> (dès que tu es inscrit), <strong>Archivés</strong> et <strong>Filtres</strong>.</p>
  ${helpScreenshot('endurance-list', 'Liste des endurances')}`
];

const enduranceEntrySection = () => [
  'S’inscrire à une endurance',
  `
  <p>Sur la page de la course, chaque départ a ses boutons :</p>
  <ul>
    <li><strong>M’inscrire</strong> : une fenêtre en 3 étapes : tes catégories (une, plusieurs ou toutes) et tes voitures, tes heures d’absence ou <strong>Je la fais tout seul</strong>, le récapitulatif. Au récapitulatif, tes coéquipiers souhaités et un commentaire, si tu veux ;</li>
    <li><strong>Absent</strong> : tu préviens que tu ne seras pas là. Ton nom va dans la liste <strong>Absents</strong>, en bas de la page ; un clic de plus l’enlève ;</li>
    <li>une fois inscrit, <strong>Me désinscrire</strong> (en rouge) retire toutes tes catégories ; <strong>…</strong> pour modifier ton inscription.</li>
  </ul>
  <div class="help-tip"><strong>Conseil :</strong> ne coche que les heures où tu es vraiment là, c’est ce qui sert à organiser les relais.</div>
  ${helpScreenshot('endurance-starts', 'Les départs d’une endurance')}
  ${helpScreenshot('register-hours', 'Tes heures d’absence')}`
];

const crewsSection = () => [
  'Les équipages',
  `
  <p>Dans un départ, chaque équipage a sa carte : sa couleur, sa catégorie, ses pilotes et sa voiture. Les heures d’absence sont à côté des noms ; une ligne rouge « Personne 18h–19h » signale une période sans pilote.</p>
  <ul>
    <li><strong>Rejoindre</strong> : un équipage de ta catégorie pas encore <strong>inscrit dans le jeu</strong> ;</li>
    <li><strong>Quitter</strong> : tu restes inscrit, sans équipage ;</li>
    <li>le carré <strong>Créer un équipage</strong> et <strong>Gérer</strong> : avec l’autorisation Équipages.</li>
  </ul>
  <p>Les inscrits encore libres sont dans <strong>Pilotes sans équipage</strong>, pratique pour trouver un coéquipier.</p>
  ${helpScreenshot('crews', 'Les équipages d’un départ')}`
];

const eventsSection = () => [
  eventsLabel(),
  `
  <p>${
    tdz()
      ? 'Le calendrier des événements, toutes simus (LMU, iRacing, AMS2, ACE). Chaque carte montre la simu, le type et l’accès : <strong>OPEN</strong> (tous) ou <strong>SAFE</strong> (pilotes SAFE). Les <strong>Filtres</strong> trient par simu, type, dates et ta situation.'
      : 'Le calendrier des événements, toutes simus (LMU, iRacing, AMS2, ACE). Les <strong>Filtres</strong> trient par simu, dates et ta situation.'
  }</p>
  <ul>
    <li>chaque manche a son <strong>M’inscrire</strong> et son <strong>Absent</strong> ; sans catégorie à choisir, un clic suffit ;</li>
    <li>places limitées : une fois complet, tu passes en <strong>liste d’attente</strong> et tu montes dès qu’une place se libère ;</li>
    <li>le mot de passe du serveur n’est visible que des inscrits ;</li>
    ${!tdz() ? '' : `<li>un événement SAFE sans l’accès SAFE : le bouton <strong>Comment devenir SAFE</strong> mène au salon Discord qui l’explique.</li>`}
  </ul>
  ${helpScreenshot('event-page', 'Un événement en deux manches')}`
];

const myEntriesSection = () => [
  'Mes inscriptions',
  `
  <p>Une carte par course à venir, avec ta catégorie, ton départ et ton équipage. <strong>Voir la course</strong> ouvre sa page ; le <strong>+</strong> déplie ton équipage et les autres inscrits.</p>
  ${helpScreenshot('my-entries', 'Mes inscriptions')}`
];

const bellSection = () => [
  'La cloche',
  `
  <p>Elle prévient quand quelqu’un s’inscrit sur ton départ, rejoint ou quitte ton équipage, change sa voiture, ou quand la course change. Si ta communauté a activé les rappels, elle te rappelle ta course 24 h avant.</p>`
];

function rightsSection() {
  const mine = PERMISSIONS().filter(([key]) => key !== 'access' && can(key) && ((events() && tdz()) || !key.startsWith('solo_')));
  const list = PERMISSIONS().filter(([key]) => (events() && tdz()) || !key.startsWith('solo_'));
  const yours = !session?.user
    ? ''
    : `<p>${mine.length ? `Tes autorisations ici : ${mine.map(([, name]) => `<strong>${name}</strong>`).join(', ')}.` : 'Tu n’as aucune autorisation ici.'}</p>`;
  return [
    'Ce que tu peux faire',
    `
    <p>Tes droits viennent de tes <strong>rôles sur le Discord</strong> de la communauté. Ses admins choisissent ce que chaque rôle permet :</p>
    <ul>${list.map(([, name, text]) => `<li><strong>${name}</strong> : ${text}</li>`).join('')}</ul>
    <p>Avec l’accès seul, tu vois les courses sans pouvoir t’inscrire. Un rôle donné sur Discord compte ici en quelques minutes.</p>
    ${yours}`
  ];
}

// ---------- Admins ----------

const createEnduranceSection = () => [
  'Créer une endurance',
  `
  <p>Dans <strong>Planning</strong>, <strong>＋</strong> puis <strong>Endurance</strong> ouvre une fenêtre en 4 étapes : informations (nom, durée, type, circuit), catégories, départs, récapitulatif. Les heures sont celles de Paris. Coche <strong>Horaires à confirmer</strong> si tu ne connais que le jour. Facultatif : limites de piste, pneus, grille et partage du volant, affichés en icônes sur la page de la course.</p>
  <p>Sur la page de la course : <strong>Copier le lien</strong>, <strong>Modifier l’événement</strong> et <strong>Supprimer l’événement</strong>. Si tu changes un horaire, préviens les pilotes.</p>
  ${helpScreenshot('admin-create-endurance', 'Créer une endurance')}`
];

const createEventSection = () => [
  'Préparer ton planning',
  `
  <p>L’onglet <strong>Planning</strong> montre le mois. Les courses officielles y sont déjà. Appuie sur <strong>＋</strong> le jour voulu et choisis : un événement, une endurance${tdz() ? ', une course LMU Solo ensemble' : ''} ou un stream sans course. Le formulaire reprend les réglages de ton dernier événement du même genre : il reste le circuit et les catégories.</p>
  <p>Tout ce que tu ajoutes est <strong>Pas publié</strong> : seuls les admins le voient. <strong>Publier</strong> met en ligne les semaines cochées, maintenant ou au jour et à l’heure de ton choix.</p>
  <p>${tdz() ? 'Le type SAFE ou OPEN décide qui peut s’inscrire : c’est vérifié par le site.' : 'Tous les pilotes avec l’autorisation Endurances peuvent s’inscrire.'}</p>
  ${helpScreenshot('admin-create-event', 'Préparer un événement')}`
];

const otherPilotsSection = () => [
  'Inscrire un pilote, gérer les équipages',
  `
  <p>Dans un départ, le menu <strong>…</strong> → <strong>Inscrire un autre pilote</strong> : choisis son compte Discord parmi les membres. Tu peux aussi modifier son inscription tant que le départ n’a pas commencé.</p>
  <p>Sur chaque équipage, <strong>Gérer</strong> change le nom, la voiture et les pilotes ; <strong>Marquer « Inscrit dans LMU »</strong> dit aux pilotes que l’équipage est bien inscrit dans le jeu, et plus personne ne le rejoint tout seul ; <strong>Supprimer</strong> garde les inscriptions de ses pilotes. Une fois le départ commencé, tout est figé.</p>`
];

const administrationSection = () => [
  'Administration',
  `
  <p>Menu du compte → <strong>Administration</strong>, en 4 parties :</p>
  <ul>
    <li><strong>Vue d’ensemble</strong> : l’état du serveur Discord, les étapes de démarrage et ce qui demande ton attention ;</li>
    <li><strong>Membres et rôles</strong> : les membres venus sur le site et, dans <strong>Rôles</strong>, ce que chaque rôle Discord permet. Coche <strong>Accès Endurance Manager</strong> sur les rôles qui peuvent entrer ;</li>
    <li><strong>Modules</strong> : ce qui s’allume ou s’éteint (voir ci-dessous) ;</li>
    <li><strong>Apparence</strong> : nom, couleur et bannière, avec un aperçu.</li>
  </ul>
  <p>Les rôles se donnent sur Discord, jamais ici.</p>
  ${helpScreenshot('admin-modules', 'Les modules')}`
];

const modulesSection = () => [
  'Les modules en bref',
  `
  <ul>
    <li><strong>Récap de la semaine sur Discord</strong> : le bot publie un récap général, ou <strong>une catégorie par course</strong> dès sa publication (salon « infos-de-la-course » et vocaux des équipages), supprimée 24 h après le dernier départ ;</li>
    <li><strong>Salons d’équipage</strong> : un salon vocal par équipage, à son nom, ouvert le lundi de la semaine de la course (tout de suite s’il est créé cette semaine-là) et supprimé 2 h après la course ;</li>
    <li><strong>Rappels de course</strong> : 24 h avant dans la cloche, 24 h et 1 h avant dans le salon de l’équipage ;</li>
    <li><strong>Endurances iRacing officielles</strong> : les séries en équipe et les événements spéciaux ajoutés tout seuls, horaires compris ;</li>
    <li><strong>${eventsLabel()}</strong> : le calendrier des événements, toutes simus ;</li>
  </ul>`
];

const diagnosticsSection = () => [
  'Diagnostics',
  `
  <p>L’onglet <strong>Diagnostics</strong> liste les erreurs remontées par les navigateurs pendant 14 jours : de quoi repérer un problème avant qu’on te le signale.</p>`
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
      <h1>${admin ? 'AIDE PILOTE & ADMIN' : 'AIDE'}</h1>
      <p>S’inscrire, s’organiser en équipage${admin ? ' et gérer ta communauté.' : '.'}</p>
      <span class="help-account-badge">${accountLabel()}</span>
    </header>
    <div class="help-list">${sections.map((item, index) => helpItem(index + 1, item[0], item[1], index === 0)).join('')}</div>
  </section>`;
  window.scrollTo({top: 0, behavior: 'smooth'});
}
