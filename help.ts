// The Aide page: the questions no single screen answers (Nathan 2026-12-23). What a screen does is in its « ? »
// (front/context-help-content.ts), so nothing here repeats one, and no screenshots: they went stale at each version.
import type {Session} from './front/types.ts';

type Question = [string, string];

const PILOT: Question[] = [
  [
    'Comment m’inscrire à une course ?',
    'Ouvre la course dans le calendrier et touche « M’inscrire ». Pour changer d’avis, reviens sur la course : tu peux modifier ton inscription ou te désinscrire.'
  ],
  [
    'Comment trouver un équipage ?',
    'Inscris-toi d’abord. Ensuite, rejoins un équipage de ta catégorie, demande-en un, ou attends qu’un responsable te place.'
  ],
  [
    'Je ne peux pas venir, que faire ?',
    'Touche « Absent » sur la course. Si tu es déjà inscrit, touche « Me désinscrire » : ton équipage est prévenu.'
  ],
  [
    'Pourquoi je ne peux pas m’inscrire ?',
    'Tes droits viennent de tes rôles sur le Discord de ta communauté. Demande le bon rôle à un admin : il compte ici en quelques minutes.'
  ],
  [
    'Quel nom utiliser pour une endurance LMU ?',
    'Dans « Mon compte », ouvre « Nom dans LMU ». Indique le nom affiché en jeu, même s’il est identique à ton pseudo Discord. Tu peux aussi le renseigner plus tard ou l’effacer. Seuls les responsables d’équipages y ont accès pour les inscriptions.'
  ],
  [
    'Comment suis-je prévenu ?',
    'La cloche te dit ce qui change dans tes courses et ton équipage, y compris quand il est inscrit dans le jeu. Ouvre la cloche pour allumer les alertes en message privé Discord ou en notification sur ce téléphone ou cet ordinateur.'
  ],
  [
    'J’ai plusieurs communautés, comment ça marche ?',
    'Le calendrier les réunit. Choisis ta communauté principale avec l’étoile, dans le menu du compte : le site prend sa bannière.'
  ]
];

const CREWS: Question[] = [
  ['Comment placer les pilotes ?', 'Dans « Équipages », glisse chaque pilote dans un équipage.'],
  [
    'Comment prévenir un équipage qu’il est inscrit dans le jeu ?',
    'Avec le droit « Équipages », inscris d’abord l’équipage dans le jeu, puis coche « Inscrit dans LMU » ou « Inscrit dans iRacing » sous son nom. La case se trouve au même endroit sur la carte, dans la fiche et dans l’aide à l’inscription. À un seul pilote, confirme une seconde fois. Si la composition ou la voiture change, vérifie dans le jeu puis coche à nouveau.'
  ]
];

const ADMIN: Question[] = [
  ['Comment ajouter une course ?', 'Dans « Planning », touche ＋ sur le jour voulu. Quand la semaine est prête, touche « Publier ».'],
  [
    'Comment donner des droits à un pilote ?',
    'Dans « Administration », choisis ce que chaque rôle permet. Donne ensuite le rôle au pilote, sur Discord.'
  ],
  ['Comment régler le bot Discord ?', 'Dans « Administration », ouvre l’onglet « Discord » et réponds aux questions. Le bot fait le reste.']
];

const list = (questions: Question[], open = false) =>
  `<div class="help-list">${questions
    .map(
      ([title, answer], index) =>
        `<details class="help-item"${open && !index ? ' open' : ''}><summary>${title}</summary><p>${answer}</p></details>`
    )
    .join('')}</div>`;

export function renderHelp(session: Session | null = null) {
  const managesCrews = session?.user?.role === 'admin' || (Array.isArray(session?.permissions) && session.permissions.includes('crews'));
  document.getElementById('app').innerHTML = `<section class="help-page">
    <h1>Aide</h1>
    ${list(PILOT, true)}
    ${managesCrews ? `<h2>Pour les responsables d’équipages</h2>${list(CREWS)}` : ''}
    ${session?.user?.role === 'admin' ? `<h2>Pour les admins</h2>${list(ADMIN)}` : ''}
    <p class="help-end">Pas trouvé ? <a href="/api/contact">Pose ta question sur le Discord officiel</a>.</p>
  </section>`;
}
