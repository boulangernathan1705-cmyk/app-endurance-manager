import type {HelpTopic} from './context-help-content.ts';
// Numbered actions follow the actual controls of the current step, in both site languages.
export function guidedHelp(topic: string, locale = 'fr') {
  const en = locale === 'en';
  const guide = (fr: string, english: string, stepsFr: string[], stepsEn: string[], noteFr = '', noteEn = ''): HelpTopic => [
    en ? english : fr,
    [
      [en ? 'Step by step' : 'Étape par étape', en ? stepsEn : stepsFr],
      ...(noteFr ? [[en ? 'Good to know' : 'À savoir', en ? noteEn : noteFr] as [string, string]] : [])
    ]
  ];
  const guides: Record<string, HelpTopic> = {
    general: guide(
      'Comment obtenir de l’aide',
      'How to get help',
      [
        'Ouvre la page ou le formulaire qui t’intéresse.',
        'Appuie sur le petit « ? » à côté de la cloche. Dans un formulaire, retrouve ce même bouton dans son en-tête.',
        'Pour consulter toutes les rubriques, utilise « Aide » en bas de la page.'
      ],
      [
        'Open the page or form you need.',
        'Tap the small “?” next to the bell. In a form, find the same button in its header.',
        'For every help topic, use “Help” at the bottom of the page.'
      ]
    ),
    'entry-community': guide(
      'Avec quelle communauté rouler ?',
      'Which community will you race with?',
      [
        'Appuie sur la communauté avec laquelle tu souhaites participer.',
        'Vérifie la communauté sélectionnée, puis appuie sur « Continuer ».'
      ],
      ['Tap the community you want to race with.', 'Check the selected community, then tap “Continue”.'],
      'Ce choix détermine les équipages que tu pourras rejoindre pour cette inscription.',
      'This choice determines which crews you can join for this entry.'
    ),
    'entry-category': guide(
      'Inscription · Catégories et voitures',
      'Entry · Categories and cars',
      [
        'Appuie sur chaque catégorie dans laquelle tu veux rouler, ou sur « Toutes ».',
        'Toutes les voitures te vont ? Rien à faire. Sinon, touche celles que tu préfères sous la catégorie.',
        'Appuie sur « Continuer ».'
      ],
      [
        'Tap each category you want to race in, or “All”.',
        'Any car suits you? Nothing to do. Otherwise tap the ones you prefer under the category.',
        'Tap “Continue”.'
      ],
      'Une fois dans un équipage, ta catégorie ne change plus. Les voitures sont tes préférences : la voiture définitive sera choisie pour l’équipage.',
      'Once in a crew, your category no longer changes. Cars are your preferences: the final car will be chosen for the crew.'
    ),
    'entry-hours': guide(
      'Inscription · Heures de présence',
      'Entry · Hours present',
      [
        'Tu es noté présent toute la course. Appuie sur les heures où tu seras absent : elles sont hachurées (appuie à nouveau pour revenir).',
        'Appuie sur « Continuer ».'
      ],
      [
        'You are down as there for the whole race. Tap the hours when you will be away: they are hatched (tap again to undo).',
        'Tap “Continue”.'
      ],
      'Être présent indique ta disponibilité : tu ne conduiras pas forcément tout le temps. « Je la fais tout seul » signifie que tu comptes conduire sans coéquipier.',
      'Being there indicates your availability: you will not necessarily drive all the time. “I’ll do it alone” means you plan to drive without teammates.'
    ),
    'entry-other-starts': guide(
      'Inscription · Autres horaires',
      'Entry · Other starts',
      [
        'Coche les autres départs auxquels tu pourrais aussi participer.',
        'Laisse les cases vides si seul le départ déjà choisi te convient.',
        'Appuie sur « Continuer » pour vérifier le récapitulatif.'
      ],
      [
        'Tick the other starts you could also attend.',
        'Leave the boxes empty if only your original start suits you.',
        'Tap “Continue” to check the summary.'
      ],
      'Ces départs reprennent les mêmes catégories, voitures et heures de présence relatives à la course. Vérifie que ces choix te conviennent aussi sur ces horaires.',
      'These starts copy the same categories, cars and hours relative to the race. Check those choices also suit you at these times.'
    ),
    'entry-summary': guide(
      'Inscription · Vérifier et confirmer',
      'Entry · Check and confirm',
      [
        'Relis chaque ligne du récapitulatif : catégorie, voiture, présence ou manches, selon cet événement.',
        'Pour corriger un choix, appuie sur « Modifier » sur sa ligne. Après la correction, reviens au récapitulatif.',
        'Si la course a d’autres départs, coche ceux où tu veux la même inscription.',
        'Si les champs sont proposés, ajoute les coéquipiers souhaités et un commentaire : ils sont facultatifs.',
        'Appuie sur le bouton final en bas : « Valider mon inscription », « Confirmer mon inscription », « Je participe » ou « Enregistrer », selon le formulaire.',
        'Attends le retour à la course et vérifie que ton inscription apparaît.'
      ],
      [
        'Read each summary row: category, car, availability or rounds, depending on this event.',
        'To correct a choice, tap “Edit” on its row. After correcting it, return to the summary.',
        'If the race has other starts, tick those where you want the same entry.',
        'If offered, add preferred teammates and a comment: both are optional.',
        'Tap the final button at the bottom: “Confirm my entry”, “I’m in” or “Save”, depending on the form.',
        'Wait to return to the race and check that your entry appears.'
      ],
      'Fermer le formulaire ne valide pas ton inscription. Indiquer un coéquipier souhaité ne crée pas automatiquement un équipage.',
      'Closing the form does not confirm your entry. Naming a preferred teammate does not automatically create a crew.'
    ),
    'category-cars': guide(
      'Inscription · Catégories et voitures',
      'Entry · Categories and cars',
      [
        'Sélectionne une ou plusieurs catégories dans lesquelles tu acceptes de rouler.',
        'Pour chaque catégorie sélectionnée, choisis tes voitures préférées ou laisse « Peu importe ».',
        'Appuie sur « Continuer » pour choisir tes départs.'
      ],
      [
        'Select one or more categories you are willing to race in.',
        'For each selected category, choose preferred cars or leave “Any”.',
        'Tap “Continue” to choose your starts.'
      ],
      'Tes choix s’appliquent aux départs que tu vas proposer. La catégorie et la voiture définitives dépendront de ton équipage.',
      'Your choices apply to the starts you will offer. The final category and car depend on your crew.'
    ),
    'category-starts': guide(
      'Inscription · Départs possibles',
      'Entry · Possible starts',
      [
        'Repère le jour et l’heure du départ qui te convient.',
        'Appuie sur « M’inscrire » sur ce départ : les heures de présence apparaissent.',
        'Tu es noté présent toute la course : appuie seulement sur les heures où tu seras absent.',
        'Répète ces actions pour chaque autre départ possible. Un départ que tu ne sélectionnes pas ne compte pas comme une disponibilité.',
        'Appuie sur « Voir le récapitulatif », puis confirme ton inscription à l’étape suivante.'
      ],
      [
        'Find a day and start time that suits you.',
        'Tap “Enter” on that start: the hours present appear.',
        'You are down as there for the whole race: only tap the hours when you will be away.',
        'Repeat for each other possible start. An unselected start does not count as availability.',
        'Tap “View summary”, then confirm your entry in the next step.'
      ],
      'Une fois placé dans un équipage, ton inscription est conservée sur son départ et ses catégories ; tes autres possibilités sont retirées.',
      'Once placed in a crew, your entry is kept for its start and categories; your other possibilities are removed.'
    ),
    'solo-entry': guide(
      'Inscription · Ta participation',
      'Entry · Your participation',
      [
        'Vérifie la manche affichée en haut de l’étape.',
        'Sélectionne la catégorie qui te convient ou « Peu importe ».',
        'Appuie sur « Continuer ». Si une autre manche est proposée, indique ton choix pour celle-ci.',
        'Vérifie le récapitulatif, puis appuie sur « M’inscrire » ou « Enregistrer ».'
      ],
      [
        'Check the round displayed at the top of this step.',
        'Select the category you want or “Any”.',
        'Tap “Continue”. If another round is offered, make your choice for it.',
        'Check the summary, then tap “Enter” or “Save”.'
      ]
    ),
    'gridfest-entry': guide(
      'Gridfest · Pilote et streamer',
      'Gridfest · Driver and streamer',
      [
        'Dans « Nom sur LMU » ou « Nom en jeu », saisis ton nom exact tel qu’il apparaît dans le jeu.',
        'Sélectionne le streamer que tu souhaites représenter.',
        'Appuie sur « Continuer » et vérifie les choix proposés pour les manches.',
        'Au récapitulatif, vérifie ton nom et ton streamer, puis appuie sur « M’inscrire » ou « Enregistrer ».'
      ],
      [
        'Under “LMU name” or “In-game name”, enter your name exactly as shown in the game.',
        'Select the streamer you want to represent.',
        'Tap “Continue” and check the choices offered for the rounds.',
        'In the summary, check your name and streamer, then tap “Enter” or “Save”.'
      ],
      'Une seule inscription couvre toutes les manches de ce Gridfest. Si les places du streamer sont prises, tu rejoins sa liste d’attente.',
      'One entry covers every round of this Gridfest. If the streamer has no seats left, you join their waiting list.'
    ),
    'create-race-1': guide(
      'Créer une endurance · Informations',
      'Create an endurance · Information',
      [
        'Renseigne le « Nom de l’événement » : c’est le titre que verront les pilotes.',
        'Choisis la durée en heures et minutes, le type d’événement et le circuit.',
        'Les informations supplémentaires sur les règles de course sont facultatives : renseigne-les si tu les connais.',
        'Coche « Horaires à confirmer » uniquement si tu connais le jour mais pas encore l’heure de départ.',
        'Appuie sur « Continuer ».'
      ],
      [
        'Fill in “Event name”: this is the title drivers will see.',
        'Choose the length in hours and minutes, event type and circuit.',
        'Additional race-rule information is optional: fill it in if known.',
        'Tick “Schedule to be confirmed” only if you know the day but not the start time yet.',
        'Tap “Continue”.'
      ]
    ),
    'create-race-2': guide(
      'Créer une endurance · Catégories',
      'Create an endurance · Categories',
      [
        'Coche chaque catégorie autorisée pour cette course.',
        'Laisse décochées les catégories qui ne participent pas.',
        'Vérifie qu’au moins une catégorie est cochée, puis appuie sur « Continuer ».'
      ],
      [
        'Tick every category allowed in this race.',
        'Leave categories that do not take part unticked.',
        'Check at least one category is ticked, then tap “Continue”.'
      ]
    ),
    'create-race-3': guide(
      'Créer une endurance · Départs',
      'Create an endurance · Starts',
      [
        'Dans « Date », choisis le jour de la course.',
        'Dans « Heure (Paris) », choisis l’heure et les minutes du départ. Si tu as coché « Horaires à confirmer », renseigne seulement le jour.',
        'Pour proposer un autre horaire, appuie sur « + Ajouter un départ », puis renseigne sa date et son heure.',
        'Retire une ligne ajoutée par erreur avec sa croix « × ».',
        'Vérifie tous les départs, puis appuie sur « Continuer ».'
      ],
      [
        'Under “Date”, select the race day.',
        'Under “Time (Paris)”, select the start hour and minutes. If “Schedule to be confirmed” is ticked, enter only the day.',
        'To offer another start time, tap “+ Add a start”, then fill in its date and time.',
        'Remove an accidentally added row with its “×” button.',
        'Check every start, then tap “Continue”.'
      ],
      'Pour de nombreux départs, ouvre « Ajouter plusieurs départs d’un coup », coche les jours et les heures, puis appuie sur « Ajouter ces départs ». Chaque jour reçoit toutes les heures cochées.',
      'For many starts, open “Add several starts at once”, tick the days and hours, then tap “Add these starts”. Every selected day receives all selected times.'
    ),
    'create-race-4': guide(
      'Créer une endurance · Récapitulatif',
      'Create an endurance · Summary',
      [
        'Relis le nom, le circuit, la durée et les catégories.',
        'Vérifie les dates et heures de tous les départs.',
        'Appuie sur une ligne à corriger pour revenir à son étape. Après correction, retourne au récapitulatif.',
        'Appuie sur « Créer l’événement » ou « Enregistrer les modifications ».',
        'Attends le retour à la course et vérifie les informations affichées.'
      ],
      [
        'Read the name, circuit, length and categories.',
        'Check every start date and time.',
        'Tap a row to return to its step and correct it. Afterwards, return to the summary.',
        'Tap “Create event” or “Save changes”.',
        'Wait to return to the race and check the displayed information.'
      ],
      'Fermer la fenêtre ne crée pas la course et n’enregistre pas tes modifications.',
      'Closing the window does not create the race or save your changes.'
    ),
    'create-event-1': guide(
      'Créer un événement · Événement',
      'Create an event · Event',
      [
        'Renseigne le « Nom de l’événement ».',
        'Sélectionne le simulateur utilisé pour cet événement.',
        'Si un choix de type est affiché, sélectionne celui qui correspond à ton événement.',
        'Appuie sur « Continuer ».'
      ],
      [
        'Fill in “Event name”.',
        'Select the simulator used for this event.',
        'If an event-type choice is displayed, select the matching type.',
        'Tap “Continue”.'
      ]
    ),
    'create-event-2': guide(
      'Créer un événement · Horaire',
      'Create an event · Schedule',
      [
        'Choisis la date de l’événement.',
        'Choisis l’heure et les minutes du rendez-vous, à l’heure de Paris.',
        'Si nécessaire, renseigne le « Mot de passe du serveur ». Ce champ est facultatif et pourra être modifié plus tard.',
        'Appuie sur « Continuer ».'
      ],
      [
        'Choose the event date.',
        'Choose the meeting hour and minutes, in Paris time.',
        'If needed, fill in “Server password”. This field is optional and can be changed later.',
        'Tap “Continue”.'
      ]
    ),
    'create-event-3': guide(
      'Créer un événement · Manches',
      'Create an event · Rounds',
      [
        'Dans la première manche, choisis ou saisis le circuit.',
        'Renseigne les durées proposées pour les essais, les qualifications et la course, en minutes.',
        'Si besoin, renseigne les catégories, la météo et les autres réglages proposés. Les champs marqués « facultatif » peuvent rester vides.',
        'Pour une deuxième course dans ce même événement, appuie sur « + Ajouter une manche », puis renseigne ses informations.',
        'Vérifie chaque manche, puis appuie sur « Continuer ».'
      ],
      [
        'In the first round, select or type the circuit.',
        'Fill in the offered practice, qualifying and race lengths, in minutes.',
        'If needed, enter categories, weather and other offered settings. Fields marked “optional” may stay empty.',
        'For a second race in this event, tap “+ Add a round”, then enter its details.',
        'Check each round, then tap “Continue”.'
      ]
    ),
    'create-event-4': guide(
      'Créer un événement · Inscriptions',
      'Create an event · Entries',
      [
        'Vérifie les réglages d’accès s’ils sont proposés : OPEN ou SAFE détermine les pilotes autorisés à s’inscrire.',
        'Ajoute une consigne dans « Info » si nécessaire. Ce champ est facultatif.',
        'Appuie sur « Continuer » pour vérifier le récapitulatif.'
      ],
      [
        'Check the access settings if offered: OPEN or SAFE determines which drivers may enter.',
        'Add an instruction under “Info” if needed. This field is optional.',
        'Tap “Continue” to check the summary.'
      ],
      'Le nombre de places se renseigne dans les réglages des manches lorsqu’il est proposé.',
      'The seat limit is set in the round settings when offered.'
    ),
    'create-gridfest-4': guide(
      'Créer un Gridfest · Streamers',
      'Create a Gridfest · Streamers',
      [
        'Pour chaque streamer, renseigne son nom dans « Streamer » et son quota dans « Places ».',
        'Le lien Twitch et le logo sont facultatifs : tu peux les ajouter plus tard.',
        'Utilise « + Ajouter un streamer » pour ajouter les autres participants.',
        'Ajoute une consigne dans « Info » si nécessaire, puis appuie sur « Continuer ».'
      ],
      [
        'For each streamer, enter their name under “Streamer” and their quota under “Seats”.',
        'The Twitch link and logo are optional: you can add them later.',
        'Use “+ Add a streamer” to add the other participants.',
        'Add an instruction under “Info” if needed, then tap “Continue”.'
      ],
      'Les pilotes choisissent leur streamer à l’inscription. Une seule inscription couvre toutes les manches du Gridfest.',
      'Drivers choose their streamer when entering. One entry covers every Gridfest round.'
    ),
    'create-event-5': guide(
      'Créer un événement · Récapitulatif',
      'Create an event · Summary',
      [
        'Relis le nom, le simulateur et l’horaire.',
        'Vérifie les circuits, les durées, les places et les réglages de chaque manche.',
        'Appuie sur la ligne à modifier pour revenir à son étape, puis reviens au récapitulatif.',
        'Appuie sur « Créer l’événement » ou « Enregistrer ».',
        'Attends le retour à l’événement et vérifie les informations affichées.'
      ],
      [
        'Read the name, simulator and schedule.',
        'Check the circuits, lengths, seats and settings of every round.',
        'Tap a row to edit its step, then return to the summary.',
        'Tap “Create event” or “Save”.',
        'Wait to return to the event and check the displayed information.'
      ],
      'Fermer la fenêtre ne publie pas l’événement et n’enregistre pas les changements.',
      'Closing the window does not publish the event or save changes.'
    ),
    'create-rally': guide(
      'Créer une soirée rallye',
      'Create a rally evening',
      [
        'Vérifie le départ, à l’heure de Paris.',
        'Touche « Changer » sur la ligne à régler : spéciales, lobby et voitures, départ, stream, nom.',
        'Les spéciales, la météo et la durée sont facultatives : tu peux les choisir pendant la soirée.',
        'Regarde la carte en haut : c’est celle que verront les pilotes.',
        'Appuie sur « Ajouter au planning » ou « Enregistrer ».'
      ],
      [
        'Check the start, in Paris time.',
        'Tap “Change” on the line to set: stages, lobby and cars, start, stream, name.',
        'Stages, weather and length are optional: you can choose them during the evening.',
        'Look at the card on top: it is the one drivers will see.',
        'Tap “Add to planning” or “Save”.'
      ],
      'Une seule inscription couvre toute la soirée.',
      'One entry covers the whole evening.'
    ),
    'crew-1': guide(
      'Équipage · Voiture et nom',
      'Crew · Car and name',
      [
        'Vérifie ou sélectionne la catégorie proposée.',
        'Renseigne le « Nom de l’équipage ».',
        'Choisis la voiture, ou « Voiture à définir » si le choix n’est pas encore fait.',
        'Appuie sur « Continuer ».'
      ],
      [
        'Check or select the offered category.',
        'Fill in “Crew name”.',
        'Choose the car, or “Car to be decided” if not chosen yet.',
        'Tap “Continue”.'
      ]
    ),
    'crew-2': guide(
      'Équipage · Pilotes',
      'Crew · Drivers',
      [
        'Coche les pilotes que tu souhaites placer dans l’équipage.',
        'Regarde leurs disponibilités et les heures qui restent sans pilote.',
        'Décoche un pilote pour le retirer de ta sélection, si la composition est modifiable.',
        'Appuie sur « Continuer ».'
      ],
      [
        'Tick the drivers you want to place in the crew.',
        'Check their availability and hours still missing a driver.',
        'Untick a driver to remove them from your selection, if the lineup can be edited.',
        'Tap “Continue”.'
      ]
    ),
    'crew-3': guide(
      'Équipage · Confirmer',
      'Crew · Confirm',
      [
        'Vérifie le nom, la catégorie, la voiture et les pilotes.',
        'Regarde la couverture des heures de course.',
        'Utilise « Modifier » sur une ligne pour corriger un choix.',
        'Appuie sur le bouton final en bas pour créer l’équipage ou enregistrer ses modifications.'
      ],
      [
        'Check the name, category, car and drivers.',
        'Check the race-hours coverage.',
        'Use “Edit” on a row to correct a choice.',
        'Tap the final button at the bottom to create the crew or save its changes.'
      ]
    )
  };
  return guides[topic] || null;
}
