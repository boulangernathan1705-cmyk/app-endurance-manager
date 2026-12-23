import {guidedHelp} from './context-help-steps.ts';
// One small answer per screen. Text stays here, outside the race and administration logic.
// Un titre, puis des paragraphes [titre, texte ou étapes numérotées].
export type HelpTopic = [string, [string, string | string[]][]];

export function contextHelp(topic: string, permissions: string[] = []): HelpTopic | null {
  const guided = guidedHelp(topic);
  if (guided) return guided;
  const can = (key: string) => permissions.includes(key) || permissions.includes('admin');
  const cars: [string, string] = [
    'Tes préférences',
    '« Peu importe la voiture » signifie que tu acceptes le choix de ton équipage. Si tu en préfères certaines, touche-les. Ce choix ne fixe pas encore sa voiture. En LMP2, rien à choisir : il n’y a qu’une voiture.'
  ];
  const hours: [string, string] = [
    'Quand peux-tu rouler ?',
    'Tu es noté présent toute la course : disponible du début à la fin, sans forcément conduire tout le temps. Appuie sur les heures où tu seras absent.'
  ];
  const confirm: [string, string] = [
    'Vérifier puis confirmer',
    'Vérifie tes choix. Appuie sur « Modifier » pour corriger une ligne, puis sur le bouton de confirmation en bas pour enregistrer ton inscription. Fermer la fenêtre ne la valide pas.'
  ];
  const topics: Record<string, HelpTopic> = {
    'events-calendar': [
      'Trouver un événement',
      [
        [
          'Ouvrir un événement',
          'Appuie sur un événement pour voir ses manches et ses inscrits. Utilise « Filtres » pour choisir un simulateur ou une période.'
        ],
        [
          'Retrouver ta participation',
          '« Mes inscriptions » rassemble les événements auxquels tu participes. « Archivés » permet de consulter les événements passés.'
        ]
      ]
    ],
    calendar: [
      'Trouver une course',
      [
        [
          'Ouvrir une course',
          'Appuie sur la course qui t’intéresse pour voir ses départs et ses pilotes. Dans Endurance, vérifie que tu as choisi ton simulateur : LMU ou iRacing.'
        ],
        [
          'Retrouver tes courses',
          '« Mes courses » affiche celles où tu es inscrit. Si une course manque, vérifie les filtres ou regarde dans « Archivés ».'
        ]
      ]
    ],
    race: [
      'Participer à cette endurance',
      [
        [
          'Choisir ton inscription',
          'Appuie sur « M’inscrire », puis choisis tes catégories, tes voitures et tes heures d’absence. Vérifie tes choix et confirme à la dernière étape.'
        ],
        [
          'Trouver un équipage',
          'Être inscrit ne signifie pas encore avoir un équipage. Utilise « Rejoindre » sur un équipage avec des places libres, ou attends qu’un organisateur te place.'
        ],
        ...(can('crews')
          ? [
              [
                'Créer ou gérer un équipage',
                '« Créer un équipage » permet de choisir sa voiture et ses pilotes. « Gérer » permet de modifier un équipage existant.'
              ] as [string, string]
            ]
          : []),
        [
          'Tu ne participes pas ?',
          '« Absent » prévient les organisateurs que tu ne participeras pas à cet événement. Ce bouton ne sert pas à indiquer une présence partielle.'
        ]
      ]
    ],
    'entry-category': [
      'Choisir tes catégories et tes voitures',
      [
        [
          'Une ou plusieurs catégories',
          'Appuie sur chaque catégorie qui te convient, ou sur « Toutes ». La catégorie de ton équipage sera retenue. Une fois dans un équipage, elle ne change plus.'
        ],
        cars
      ]
    ],
    'entry-hours': [
      'Indiquer ta présence',
      [
        hours,
        [
          'Rouler seul',
          '« Je la fais tout seul » signifie que tu comptes conduire toute la course sans coéquipier. Ce choix est différent d’être simplement disponible toute la course.'
        ]
      ]
    ],
    'entry-other-starts': [
      'Autres départs possibles',
      [
        [
          'Proposer plusieurs horaires',
          'Sélectionne les autres départs auxquels tu pourrais participer. Cela aide à trouver un équipage : tu indiques des possibilités, pas l’obligation de courir à tous ces horaires.'
        ]
      ]
    ],
    'entry-summary': ['Confirmer ton inscription', [confirm]],
    'category-cars': [
      'Catégories et voitures',
      [
        [
          'Une ou plusieurs catégories',
          'Sélectionne les catégories qui te conviennent. Ce choix s’applique à tous les départs que tu proposeras ensuite ; la catégorie de ton équipage sera retenue.'
        ],
        cars
      ]
    ],
    'category-starts': [
      'Proposer tes disponibilités',
      [
        [
          'Choisir tes départs',
          'Appuie sur « M’inscrire » pour chaque départ possible, puis ajuste tes heures de présence. Un départ sans inscription ne compte pas comme une disponibilité.'
        ],
        hours,
        [
          'Après la formation de ton équipage',
          'Quand tu es placé dans un équipage, ton inscription est conservée sur son départ et ses catégories ; tes autres possibilités sont retirées.'
        ]
      ]
    ],
    entries: [
      'Retrouver tes inscriptions',
      [
        [
          'Ouvrir ta participation',
          'Appuie sur « Voir la course » pour retrouver ton départ, ton équipage et les boutons de modification.'
        ],
        [
          'Changer tes disponibilités',
          'Sur la page de la course, utilise le menu « … » pour modifier ton inscription. « Quitter » un équipage te laisse inscrit ; « Me désinscrire » retire ta participation.'
        ]
      ]
    ],
    crew: [
      'Composer un équipage',
      [
        [
          'Voiture et pilotes',
          'Choisis la voiture et les pilotes proposés pour ce départ. Leurs disponibilités permettent de repérer les heures où il manque quelqu’un.'
        ],
        [
          'Inscrit dans le jeu',
          'Quand tu as inscrit l’équipage dans le jeu, touche « Marquer « Inscrit dans LMU » » sur sa carte : ses pilotes le voient, et plus personne ne le rejoint tout seul.'
        ],
        [
          'Supprimer un équipage',
          'Les pilotes restent inscrits à la course, sans cet équipage. Les modifications sont possibles avant le départ.'
        ]
      ]
    ],
    solo: [
      'Participer à cet événement',
      [
        ['Une seule inscription', 'Utilise « M’inscrire ». Toutes les manches sont cochées : décoche celle que tu ne fais pas.'],
        [
          'Liste d’attente',
          'Si les places sont prises, tu rejoins la liste d’attente. Tu obtiens une place lorsqu’elle se libère, dans l’ordre de la liste.'
        ]
      ]
    ],
    rally: [
      'Participer à cette soirée rallye',
      [
        [
          'Une inscription pour la soirée',
          'Utilise « M’inscrire » pour participer à la soirée. Cette inscription couvre tout le programme des spéciales.'
        ],
        [
          'Rejoindre le lobby',
          'Consulte les informations de la soirée pour retrouver l’hôte, les voitures et les consignes. Le mot de passe d’un lobby privé est réservé aux inscrits.'
        ]
      ]
    ],
    grindfest: [
      'Participer au Gridfest',
      [
        [
          'Représenter un streamer',
          'Choisis le streamer que tu veux représenter et renseigne ton nom en jeu. Ton inscription vaut pour toutes les manches de cet événement.'
        ],
        [
          'Places et liste d’attente',
          'Chaque streamer a son nombre de places. S’il est complet, regarde ta position dans sa liste d’attente.'
        ]
      ]
    ],
    planning: [
      'Préparer ton planning',
      [
        ['Ajouter un event', 'Appuie sur « ＋ » le jour voulu, puis choisis ce que tu fais avec ta communauté.'],
        [
          'Partir d’un mois vierge',
          'Éteins tous les filtres : le mois est vide et ne montre que ce que tu prépares. Les filtres ne changent rien pour les pilotes.'
        ],
        [
          'Publier quand tu es prêt',
          'Un event pas publié n’est vu que des admins. « Publier » met en ligne ceux que tu coches, tout de suite ou au moment choisi. Les autres ne bougent pas.'
        ],
        [
          'Ma chaîne',
          'Ton nom, tes liens, ton logo et tes heures habituelles, repris à chaque stream. Un autre admin peut préparer un event pour toi avec ta chaîne.'
        ]
      ]
    ],
    'create-race': [
      'Préparer une endurance',
      [
        [
          'Les informations essentielles',
          'Renseigne le nom, le circuit et la durée, puis les catégories et les départs. Les horaires sont ceux de Paris. « Horaires à confirmer » permet de renseigner le jour et d’ajouter l’heure plus tard.'
        ],
        [
          'Enregistrer',
          'Vérifie le récapitulatif, puis utilise le bouton final pour créer la course ou enregistrer tes modifications. Fermer la fenêtre ne les enregistre pas.'
        ]
      ]
    ],
    'create-event': [
      'Préparer un événement',
      [
        [
          'Événement et manches',
          'Renseigne le simulateur et la date, puis les informations de chaque manche. Une manche correspond à une course de cet événement.'
        ],
        [
          'Avant de publier',
          'Vérifie les places disponibles et le récapitulatif, puis valide avec le bouton final. Fermer la fenêtre ne publie pas l’événement.'
        ]
      ]
    ],
    'admin-overview': [
      'Démarrer ta communauté',
      [
        [
          'Par où commencer ?',
          'Suis les actions proposées dans « Démarrage de la communauté ». « À surveiller » indique ce qui nécessite une intervention, avec le bouton pour y accéder.'
        ]
      ]
    ],
    'admin-people': [
      'Membres et autorisations',
      [
        [
          'Donner accès au site',
          'Ouvre « Rôles ». Sur le rôle Discord concerné, coche « Accès Endurance Manager », puis les actions autorisées. Chaque case est enregistrée immédiatement.'
        ],
        [
          'À qui donner le rôle ?',
          'Attribue le rôle aux personnes depuis Discord. « @everyone » concerne tout le serveur. Les autorisations de plusieurs rôles se cumulent.'
        ],
        [
          'Un membre manque ou ses droits ont changé ?',
          'La liste montre les membres déjà venus sur le site. « Actualiser depuis Discord » relit les rôles des membres affichés.'
        ]
      ]
    ],
    'admin-roles': [
      'Membres et autorisations',
      [
        [
          'Donner accès au site',
          'Ouvre « Rôles ». Sur le rôle Discord concerné, coche « Accès Endurance Manager », puis les actions autorisées. Chaque case est enregistrée immédiatement.'
        ],
        [
          'À qui donner le rôle ?',
          'Attribue le rôle aux personnes depuis Discord. « @everyone » concerne tout le serveur. Les autorisations de plusieurs rôles se cumulent.'
        ],
        [
          'Un membre manque ou ses droits ont changé ?',
          'La liste montre les membres déjà venus sur le site. « Actualiser depuis Discord » relit les rôles des membres affichés.'
        ]
      ]
    ],
    'admin-members': [
      'Les membres',
      [
        [
          'Qui apparaît ici ?',
          'Les membres de ton serveur Discord déjà venus sur le site. « Sans accès » montre ceux qu’aucun de leurs rôles ne laisse entrer.'
        ],
        ['Un rôle a changé ?', '« Relire sur Discord » relit tout de suite les rôles des membres. Sinon, c’est fait chaque jour.']
      ]
    ],
    'admin-discord': [
      'Le bot sur ton serveur',
      [
        [
          'Régler',
          '« Régler Discord » pose les questions une par une : comment ranger les courses, les vocaux d’équipage, l’annonce du jour. Rien n’est publié avant « Activer » à la dernière étape.'
        ],
        [
          'Si quelque chose manque',
          'Le diagnostic montre ce que le bot a fait cette semaine. « Réparer » refait tout de suite ce qui doit être sur ton serveur.'
        ]
      ]
    ],
    'admin-modules': [
      'Choisir tes fonctions',
      [
        [
          'Activer un module',
          'Utilise son interrupteur : le changement est enregistré immédiatement. Active seulement les fonctions utiles à ta communauté.'
        ],
        ['Configurer', 'Quand un bouton « Régler » est proposé, ouvre-le pour choisir les paramètres du module.']
      ]
    ],
    'admin-look': [
      'Personnaliser ta communauté',
      [
        [
          'Voir puis enregistrer',
          'Modifie les champs et regarde l’aperçu. Utilise le bouton « Enregistrer » du formulaire pour conserver tes changements.'
        ]
      ]
    ],
    'admin-platform': [
      'Gérer les communautés',
      [
        [
          'Vérifier la communauté concernée',
          'Cet onglet concerne la plateforme entière. Vérifie le nom et l’adresse de la communauté avant de modifier ses réglages.'
        ]
      ]
    ],
    recap: [
      'Régler Discord',
      [
        [
          'Ranger les courses',
          'Dans les deux cas, chaque course a son fil. « Catégorie du bot » : le bot crée sa catégorie et y range tout, les courses de la semaine puis les vocaux d’équipage. « Dans tes salons » : tu choisis le salon des courses et la catégorie des vocaux.'
        ],
        [
          'Choisir où publier',
          'Pour chaque récap, choisis un salon ou « Ne pas publier ». « Voir les messages » montre ce que le bot écrira, sans rien envoyer. Le bot doit avoir accès aux salons choisis.'
        ],
        [
          'Annonce du jour',
          'Chaque matin à 7h30, le bot annonce dans le salon choisi l’affiche des events et endurances du jour, avec le bouton S’inscrire. @everyone seulement les jours de stream : il lui faut « Mentionner @everyone » dans ce salon. Avec un lien du stream, l’annonce dit quand il commence (l’heure se règle sur l’event).'
        ]
      ]
    ]
  };
  return topics[topic] || null;
}
