// The « ? » of each screen: a title and three lines at most (Nathan 2026-12-23). A screen names its topic with
// helpContext() (context-help.ts). Longer questions live in the Aide page (help.ts).
export type HelpTopic = [string, string[]];

const TOPICS: Record<string, HelpTopic> = {
  general: [
    'Besoin d’aide ?',
    [
      'Ouvre une course, une page ou un formulaire.',
      'Touche « ? » : il explique l’écran où tu es.',
      'Les autres questions sont dans « Toute l’aide ».'
    ]
  ],

  // Pilots
  calendar: [
    'Trouver une course',
    [
      'Touche une course pour voir ses horaires et ses inscrits.',
      'Les filtres trient par simulateur, par type, ou gardent seulement tes courses.',
      'Il réunit les courses de toutes tes communautés.'
    ]
  ],
  race: [
    'Participer à cette course',
    [
      'Touche « M’inscrire » sur l’horaire qui te va.',
      'Touche un équipage pour voir ses pilotes et le rejoindre.',
      'Tu ne viens pas ? « Absent » le dit pour toute la course.'
    ]
  ],
  entry: [
    'T’inscrire',
    [
      'Choisis une ou plusieurs catégories, et tes voitures préférées si tu en as.',
      'Touche seulement les heures où tu seras absent.',
      'Vérifie, puis valide. Fermer la fenêtre n’enregistre rien.'
    ]
  ],
  solo: [
    'T’inscrire',
    [
      'Décoche les manches que tu ne fais pas.',
      'Choisis ta catégorie, si on te la demande.',
      'C’est complet ? Tu passes en liste d’attente.'
    ]
  ],
  rally: [
    'Participer à la soirée rallye',
    [
      'Une seule inscription couvre toute la soirée.',
      'Les spéciales peuvent être choisies pendant la soirée.',
      'C’est complet ? Tu passes en liste d’attente.'
    ]
  ],
  gridfest: [
    'Participer au Gridfest',
    [
      'Écris ton nom exactement comme dans le jeu.',
      'Choisis le streamer que tu représentes.',
      'Une seule inscription couvre toutes les manches. C’est complet ? Tu passes en liste d’attente.'
    ]
  ],
  'lmu-solo': [
    'Les courses solo de LMU',
    [
      'Change de semaine avec les flèches.',
      'Filtre par niveau, puis touche une course pour ses règles et ses départs.',
      'L’inscription se fait dans le jeu, pas ici.'
    ]
  ],
  'time-attack': [
    'Le défi du mois',
    ['Choisis ton simulateur.', 'Roule avec la voiture et le circuit affichés.', 'Touche « Ajouter mon chrono » pour entrer au classement.']
  ],
  plugin: ['Relier ton plugin', ['Télécharge l’installeur et lance-le.', 'Crée ton code ici.', 'Colle-le dans le plugin, dans SimHub.']],

  // Organisers and admins
  crews: [
    'Placer et valider les équipages',
    [
      'Glisse un pilote dans un équipage, ou touche-le pour choisir sa place.',
      'Après l’inscription dans le jeu, coche la case sous le nom de l’équipage. À un seul pilote, confirme une seconde fois.',
      'Tout s’enregistre seul. « Annuler » reprend le dernier geste.'
    ]
  ],
  crew: [
    'Composer un équipage',
    ['Donne-lui un nom, une catégorie et une voiture.', 'Coche ses pilotes.', 'Les heures en rouge n’ont personne.']
  ],
  planning: [
    'Préparer le mois',
    [
      'Touche ＋ sur un jour pour ajouter une course ou un stream.',
      '« Pas publié » : seuls les admins le voient.',
      '« Publier » met en ligne les semaines cochées.'
    ]
  ],
  'create-event': [
    'Créer un event',
    [
      'Tes derniers réglages sont repris : change ce qu’il faut.',
      'La carte du haut est celle que verront les pilotes.',
      'L’event reste « Pas publié » jusqu’à ce que tu le publies.'
    ]
  ],
  'create-endurance': [
    'Créer une endurance',
    [
      'Renseigne le circuit, la durée et les catégories.',
      'Ajoute chaque départ, à l’heure de Paris.',
      'Heure inconnue ? Coche « Horaires à confirmer ».'
    ]
  ],
  admin: [
    'Gérer ta communauté',
    [
      '« Rôles et membres » : range chaque rôle Discord dans un accès.',
      '« Modules » : ce que ta communauté utilise.',
      '« Apparence » : le nom, la couleur et la bannière.'
    ]
  ]
};

export const contextHelp = (topic = ''): HelpTopic => (Object.hasOwn(TOPICS, topic) ? TOPICS[topic] : TOPICS.general);
