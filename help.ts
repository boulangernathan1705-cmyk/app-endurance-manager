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
    'Comment suis-je prévenu ?',
    'La cloche te dit ce qui change dans tes courses et ton équipage. Le bot peut aussi écrire sur le Discord de ta communauté.'
  ],
  [
    'J’ai plusieurs communautés, comment ça marche ?',
    'Le calendrier les réunit. Choisis ta communauté principale avec l’étoile, dans le menu du compte : le site prend sa bannière.'
  ]
];

const ADMIN: Question[] = [
  ['Comment ajouter une course ?', 'Dans « Planning », touche ＋ sur le jour voulu. Quand la semaine est prête, touche « Publier ».'],
  ['Comment placer les pilotes ?', 'Dans « Équipages », glisse chaque pilote dans un équipage.'],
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
  document.getElementById('app').innerHTML = `<section class="help-page">
    <h1>Aide</h1>
    ${list(PILOT, true)}
    ${session?.user?.role === 'admin' ? `<h2>Pour les admins</h2>${list(ADMIN)}` : ''}
    <p class="help-end">Pas trouvé ? <a href="/api/contact">Pose ta question sur le Discord officiel</a>.</p>
  </section>`;
}
