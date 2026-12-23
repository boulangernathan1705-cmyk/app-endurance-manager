import type {HelpTopic} from './context-help-content.ts';
// Numbered actions follow the actual controls of the current step.
export function guidedHelp(topic: string) {
  const guide = (title: string, steps: string[], note = ''): HelpTopic => [
    title,
    [['Étape par étape', steps], ...(note ? [['À savoir', note] as [string, string]] : [])]
  ];
  const guides: Record<string, HelpTopic> = {
    general: guide('Comment obtenir de l’aide', [
      'Ouvre la page ou le formulaire qui t’intéresse.',
      'Appuie sur le petit « ? » à côté de la cloche. Dans un formulaire, retrouve ce même bouton dans son en-tête.',
      'Pour consulter toutes les rubriques, utilise « Aide » en bas de la page.'
    ]),
    'entry-community': guide(
      'Avec quelle communauté rouler ?',
      [
        'Appuie sur la communauté avec laquelle tu souhaites participer.',
        'Vérifie la communauté sélectionnée, puis appuie sur « Continuer ».'
      ],
      'Ce choix détermine les équipages que tu pourras rejoindre pour cette inscription.'
    ),
    'entry-category': guide(
      'Inscription · Catégories et voitures',
      [
        'Appuie sur chaque catégorie dans laquelle tu veux rouler, ou sur « Toutes ».',
        'Toutes les voitures te vont ? Rien à faire. Sinon, touche celles que tu préfères sous la catégorie.',
        'Appuie sur « Continuer ».'
      ],
      'Une fois dans un équipage, ta catégorie ne change plus. Les voitures sont tes préférences : la voiture définitive sera choisie pour l’équipage.'
    ),
    'entry-hours': guide(
      'Inscription · Heures de présence',
      [
        'Tu es noté présent toute la course. Appuie sur les heures où tu seras absent : elles sont hachurées (appuie à nouveau pour revenir).',
        'Appuie sur « Continuer ».'
      ],
      'Être présent indique ta disponibilité : tu ne conduiras pas forcément tout le temps. « Je la fais tout seul » signifie que tu comptes conduire sans coéquipier.'
    ),
    'entry-other-starts': guide(
      'Inscription · Autres horaires',
      [
        'Coche les autres départs auxquels tu pourrais aussi participer.',
        'Laisse les cases vides si seul le départ déjà choisi te convient.',
        'Appuie sur « Continuer » pour vérifier le récapitulatif.'
      ],
      'Ces départs reprennent les mêmes catégories, voitures et heures de présence relatives à la course. Vérifie que ces choix te conviennent aussi sur ces horaires.'
    ),
    'entry-summary': guide(
      'Inscription · Vérifier et confirmer',
      [
        'Relis chaque ligne du récapitulatif : catégorie, voiture, présence ou manches, selon cet événement.',
        'Pour corriger un choix, appuie sur « Modifier » sur sa ligne. Après la correction, reviens au récapitulatif.',
        'Si la course a d’autres départs, coche ceux où tu veux la même inscription.',
        'Si les champs sont proposés, ajoute les coéquipiers souhaités et un commentaire : ils sont facultatifs.',
        'Appuie sur le bouton final en bas : « Valider mon inscription », « Confirmer mon inscription », « Je participe » ou « Enregistrer », selon le formulaire.',
        'Attends le retour à la course et vérifie que ton inscription apparaît.'
      ],
      'Fermer le formulaire ne valide pas ton inscription. Indiquer un coéquipier souhaité ne crée pas automatiquement un équipage.'
    ),
    'category-cars': guide(
      'Inscription · Catégories et voitures',
      [
        'Sélectionne une ou plusieurs catégories dans lesquelles tu acceptes de rouler.',
        'Pour chaque catégorie sélectionnée, choisis tes voitures préférées ou laisse « Peu importe ».',
        'Appuie sur « Continuer » pour choisir tes départs.'
      ],
      'Tes choix s’appliquent aux départs que tu vas proposer. La catégorie et la voiture définitives dépendront de ton équipage.'
    ),
    'category-starts': guide(
      'Inscription · Départs possibles',
      [
        'Repère le jour et l’heure du départ qui te convient.',
        'Appuie sur « M’inscrire » sur ce départ : les heures de présence apparaissent.',
        'Tu es noté présent toute la course : appuie seulement sur les heures où tu seras absent.',
        'Répète ces actions pour chaque autre départ possible. Un départ que tu ne sélectionnes pas ne compte pas comme une disponibilité.',
        'Appuie sur « Voir le récapitulatif », puis confirme ton inscription à l’étape suivante.'
      ],
      'Une fois placé dans un équipage, ton inscription est conservée sur son départ et ses catégories ; tes autres possibilités sont retirées.'
    ),
    'solo-entry': guide('Inscription · Ta participation', [
      'S’il y a plusieurs manches, décoche celle que tu ne fais pas.',
      'Pour chaque manche, sélectionne ta catégorie ou « Peu importe ».',
      'Appuie sur « M’inscrire » ou « Enregistrer ».'
    ]),
    'gridfest-entry': guide(
      'Gridfest · Pilote et streamer',
      [
        'Dans « Nom sur LMU » ou « Nom en jeu », saisis ton nom exact tel qu’il apparaît dans le jeu.',
        'Sélectionne le streamer que tu souhaites représenter.',
        'Appuie sur « Continuer » et vérifie les choix proposés pour les manches.',
        'Au récapitulatif, vérifie ton nom et ton streamer, puis appuie sur « M’inscrire » ou « Enregistrer ».'
      ],
      'Une seule inscription couvre toutes les manches de ce Gridfest. Si les places du streamer sont prises, tu rejoins sa liste d’attente.'
    ),
    'create-race-1': guide('Créer une endurance · Informations', [
      'Renseigne le « Nom de l’événement » : c’est le titre que verront les pilotes.',
      'Choisis la durée en heures et minutes, le type d’événement et le circuit.',
      'Les informations supplémentaires sur les règles de course sont facultatives : renseigne-les si tu les connais.',
      'Coche « Horaires à confirmer » uniquement si tu connais le jour mais pas encore l’heure de départ.',
      'Appuie sur « Continuer ».'
    ]),
    'create-race-2': guide('Créer une endurance · Catégories', [
      'Coche chaque catégorie autorisée pour cette course.',
      'Laisse décochées les catégories qui ne participent pas.',
      'Vérifie qu’au moins une catégorie est cochée, puis appuie sur « Continuer ».'
    ]),
    'create-race-3': guide(
      'Créer une endurance · Départs',
      [
        'Dans « Date », choisis le jour de la course.',
        'Dans « Heure (Paris) », choisis l’heure et les minutes du départ. Si tu as coché « Horaires à confirmer », renseigne seulement le jour.',
        'Pour proposer un autre horaire, appuie sur « + Ajouter un départ », puis renseigne sa date et son heure.',
        'Retire une ligne ajoutée par erreur avec sa croix « × ».',
        'Vérifie tous les départs, puis appuie sur « Continuer ».'
      ],
      'Pour de nombreux départs, ouvre « Ajouter plusieurs départs d’un coup », coche les jours et les heures, puis appuie sur « Ajouter ces départs ». Chaque jour reçoit toutes les heures cochées.'
    ),
    'create-race-4': guide(
      'Créer une endurance · Récapitulatif',
      [
        'Relis le nom, le circuit, la durée et les catégories.',
        'Vérifie les dates et heures de tous les départs.',
        'Appuie sur une ligne à corriger pour revenir à son étape. Après correction, retourne au récapitulatif.',
        'Appuie sur « Créer l’événement » ou « Enregistrer les modifications ».',
        'Attends le retour à la course et vérifie les informations affichées.'
      ],
      'Fermer la fenêtre ne crée pas la course et n’enregistre pas tes modifications.'
    ),
    'create-event-1': guide('Créer un événement · Événement', [
      'Renseigne le « Nom de l’événement ».',
      'Sélectionne le simulateur utilisé pour cet événement.',
      'Si un choix de type est affiché, sélectionne celui qui correspond à ton événement.',
      'Appuie sur « Continuer ».'
    ]),
    'create-event-2': guide('Créer un événement · Horaire', [
      'Choisis la date de l’événement.',
      'Choisis l’heure et les minutes du rendez-vous, à l’heure de Paris.',
      'Si nécessaire, renseigne le « Mot de passe du serveur ». Ce champ est facultatif et pourra être modifié plus tard.',
      'Appuie sur « Continuer ».'
    ]),
    'create-event-3': guide('Créer un événement · Manches', [
      'Dans la première manche, choisis ou saisis le circuit.',
      'Renseigne les durées proposées pour les essais, les qualifications et la course, en minutes.',
      'Si besoin, renseigne les catégories, la météo et les autres réglages proposés. Les champs marqués « facultatif » peuvent rester vides.',
      'Pour une deuxième course dans ce même événement, appuie sur « + Ajouter une manche », puis renseigne ses informations.',
      'Vérifie chaque manche, puis appuie sur « Continuer ».'
    ]),
    'create-event-4': guide(
      'Créer un événement · Inscriptions',
      [
        'Vérifie les réglages d’accès s’ils sont proposés : OPEN ou SAFE détermine les pilotes autorisés à s’inscrire.',
        'Ajoute une consigne dans « Info » si nécessaire. Ce champ est facultatif.',
        'Appuie sur « Continuer » pour vérifier le récapitulatif.'
      ],
      'Le nombre de places se renseigne dans les réglages des manches lorsqu’il est proposé.'
    ),
    'create-gridfest-4': guide(
      'Créer un Gridfest · Streamers',
      [
        'Pour chaque streamer, renseigne son nom dans « Streamer » et son quota dans « Places ».',
        'Le lien Twitch et le logo sont facultatifs : tu peux les ajouter plus tard.',
        'Utilise « + Ajouter un streamer » pour ajouter les autres participants.',
        'Ajoute une consigne dans « Info » si nécessaire, puis appuie sur « Continuer ».'
      ],
      'Les pilotes choisissent leur streamer à l’inscription. Une seule inscription couvre toutes les manches du Gridfest.'
    ),
    'create-event-5': guide(
      'Créer un événement · Récapitulatif',
      [
        'Relis le nom, le simulateur et l’horaire.',
        'Vérifie les circuits, les durées, les places et les réglages de chaque manche.',
        'Appuie sur la ligne à modifier pour revenir à son étape, puis reviens au récapitulatif.',
        'Appuie sur « Créer l’événement » ou « Enregistrer ».',
        'Attends le retour à l’événement et vérifie les informations affichées.'
      ],
      'Fermer la fenêtre ne publie pas l’événement et n’enregistre pas les changements.'
    ),
    'create-rally': guide(
      'Créer une soirée rallye',
      [
        'Vérifie le départ, à l’heure de Paris.',
        'Touche « Changer » sur la ligne à régler : spéciales, lobby et voitures, départ, stream, nom.',
        'Les spéciales, la météo et la durée sont facultatives : tu peux les choisir pendant la soirée.',
        'Regarde la carte en haut : c’est celle que verront les pilotes.',
        'Appuie sur « Ajouter au planning » ou « Enregistrer ».'
      ],
      'Une seule inscription couvre toute la soirée.'
    ),
    'crew-form': guide('Composer un équipage', [
      'Donne un nom à l’équipage et choisis sa catégorie.',
      'Choisis la voiture, ou « À définir » si ce n’est pas encore décidé.',
      'Coche les pilotes. « Couverture » montre en rouge les heures sans personne.',
      'Appuie sur le bouton en bas pour créer l’équipage ou enregistrer.'
    ])
  };
  return guides[topic] || null;
}
