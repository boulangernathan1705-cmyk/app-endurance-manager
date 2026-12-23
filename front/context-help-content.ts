import {guidedHelp} from './context-help-steps.ts';
// One small answer per screen. Text stays here, outside the race and administration logic.
// Un titre, puis des paragraphes [titre, texte ou étapes numérotées].
export type HelpTopic = [string, [string, string | string[]][]];

export function contextHelp(topic: string, permissions: string[] = [], locale = 'fr'): HelpTopic | null {
  const guided = guidedHelp(topic, locale);
  if (guided) return guided;
  const en = locale === 'en';
  const t = (fr: string, english: string) => (en ? english : fr);
  const can = (key: string) => permissions.includes(key) || permissions.includes('admin');
  const item = (frTitle: string, enTitle: string, fr: string, english: string): [string, string] => [t(frTitle, enTitle), t(fr, english)];
  const cars = item(
    'Tes préférences',
    'Your preferences',
    '« Peu importe la voiture » signifie que tu acceptes le choix de ton équipage. Si tu en préfères certaines, touche-les. Ce choix ne fixe pas encore sa voiture. En LMP2, rien à choisir : il n’y a qu’une voiture.',
    '“Any car” means you accept your crew’s choice. If you prefer some, tap them. This does not set the crew’s car yet. In LMP2 there is nothing to choose: there is only one car.'
  );
  const hours = item(
    'Quand peux-tu rouler ?',
    'When can you drive?',
    'Tu es noté présent toute la course : disponible du début à la fin, sans forcément conduire tout le temps. Appuie sur les heures où tu seras absent.',
    'You are down as there for the whole race: available from start to finish, without necessarily driving all the time. Tap the hours when you will be away.'
  );
  const confirm = item(
    'Vérifier puis confirmer',
    'Check, then confirm',
    'Vérifie tes choix. Appuie sur « Modifier » pour corriger une ligne, puis sur le bouton de confirmation en bas pour enregistrer ton inscription. Fermer la fenêtre ne la valide pas.',
    'Check your choices. Use “Edit” to correct a row, then the confirmation button at the bottom to save your entry. Closing the window does not confirm it.'
  );
  const topics: Record<string, HelpTopic> = {
    'events-calendar': [
      t('Trouver un événement', 'Find an event'),
      [
        item(
          'Ouvrir un événement',
          'Open an event',
          'Appuie sur un événement pour voir ses manches et ses inscrits. Utilise « Filtres » pour choisir un simulateur ou une période.',
          'Tap an event to see its rounds and entries. Use “Filters” to choose a simulator or date range.'
        ),
        item(
          'Retrouver ta participation',
          'Find your entry',
          '« Mes inscriptions » rassemble les événements auxquels tu participes. « Archivés » permet de consulter les événements passés.',
          '“My entries” brings together events you entered. “Archived” lets you view past events.'
        )
      ]
    ],
    calendar: [
      t('Trouver une course', 'Find a race'),
      [
        item(
          'Ouvrir une course',
          'Open a race',
          'Appuie sur la course qui t’intéresse pour voir ses départs et ses pilotes. Dans Endurance, vérifie que tu as choisi ton simulateur : LMU ou iRacing.',
          'Tap a race to see its starts and drivers. In Endurance, check you have selected your simulator: LMU or iRacing.'
        ),
        item(
          'Retrouver tes courses',
          'Find your races',
          '« Mes courses » affiche celles où tu es inscrit. Si une course manque, vérifie les filtres ou regarde dans « Archivés ».',
          '“My races” shows races you entered. If a race is missing, check the filters or look under “Archived”.'
        )
      ]
    ],
    race: [
      t('Participer à cette endurance', 'Enter this endurance race'),
      [
        item(
          'Choisir ton inscription',
          'Choose your entry',
          'Appuie sur « M’inscrire », puis choisis tes catégories, tes voitures et tes heures d’absence. Vérifie tes choix et confirme à la dernière étape.',
          'Tap “Enter”, then choose your categories, cars and the hours you are away. Check your choices and confirm at the last step.'
        ),
        item(
          'Trouver un équipage',
          'Find a crew',
          'Être inscrit ne signifie pas encore avoir un équipage. Utilise « Rejoindre » sur un équipage avec des places libres, ou attends qu’un organisateur te place.',
          'Being entered does not mean you have a crew yet. Use “Join” on a crew with open seats, or wait for an organizer to place you.'
        ),
        ...(can('crews')
          ? [
              item(
                'Créer ou gérer un équipage',
                'Create or manage a crew',
                '« Créer un équipage » permet de choisir sa voiture et ses pilotes. « Gérer » permet de modifier un équipage existant.',
                '“Create a crew” lets you choose its car and drivers. “Manage” lets you edit an existing crew.'
              )
            ]
          : []),
        item(
          'Tu ne participes pas ?',
          'Not taking part?',
          '« Absent » prévient les organisateurs que tu ne participeras pas à cet événement. Ce bouton ne sert pas à indiquer une présence partielle.',
          '“Absent” tells organizers you will not take part in this event. It is not for marking partial availability.'
        )
      ]
    ],
    'entry-category': [
      t('Choisir tes catégories et tes voitures', 'Choose your categories and cars'),
      [
        item(
          'Une ou plusieurs catégories',
          'One or more categories',
          'Appuie sur chaque catégorie qui te convient, ou sur « Toutes ». La catégorie de ton équipage sera retenue. Une fois dans un équipage, elle ne change plus.',
          'Tap each category that suits you, or “All”. Your crew’s category will be kept. Once in a crew, it no longer changes.'
        ),
        cars
      ]
    ],
    'entry-hours': [
      t('Indiquer ta présence', 'Set your availability'),
      [
        hours,
        item(
          'Rouler seul',
          'Driving alone',
          '« Je la fais tout seul » signifie que tu comptes conduire toute la course sans coéquipier. Ce choix est différent d’être simplement disponible toute la course.',
          '“I’ll do it alone” means you plan to drive the entire race without teammates. This is different from simply being available for the whole race.'
        )
      ]
    ],
    'entry-other-starts': [
      t('Autres départs possibles', 'Other possible starts'),
      [
        item(
          'Proposer plusieurs horaires',
          'Offer several start times',
          'Sélectionne les autres départs auxquels tu pourrais participer. Cela aide à trouver un équipage : tu indiques des possibilités, pas l’obligation de courir à tous ces horaires.',
          'Select other starts you could attend. This helps find a crew: these are possibilities, not a commitment to race at every start.'
        )
      ]
    ],
    'entry-summary': [t('Confirmer ton inscription', 'Confirm your entry'), [confirm]],
    'category-cars': [
      t('Catégories et voitures', 'Categories and cars'),
      [
        item(
          'Une ou plusieurs catégories',
          'One or more categories',
          'Sélectionne les catégories qui te conviennent. Ce choix s’applique à tous les départs que tu proposeras ensuite ; la catégorie de ton équipage sera retenue.',
          'Select the categories that suit you. This applies to every start you offer next; your crew’s category will be kept.'
        ),
        cars
      ]
    ],
    'category-starts': [
      t('Proposer tes disponibilités', 'Offer your availability'),
      [
        item(
          'Choisir tes départs',
          'Choose your starts',
          'Appuie sur « M’inscrire » pour chaque départ possible, puis ajuste tes heures de présence. Un départ sans inscription ne compte pas comme une disponibilité.',
          'Tap “Enter” for each possible start, then adjust your hours present. A start you have not entered does not count as availability.'
        ),
        hours,
        item(
          'Après la formation de ton équipage',
          'Once your crew is formed',
          'Quand tu es placé dans un équipage, ton inscription est conservée sur son départ et ses catégories ; tes autres possibilités sont retirées.',
          'When you are placed in a crew, your entry is kept for its start and categories; your other possibilities are removed.'
        )
      ]
    ],
    entries: [
      t('Retrouver tes inscriptions', 'Find your entries'),
      [
        item(
          'Ouvrir ta participation',
          'Open your entry',
          'Appuie sur « Voir la course » pour retrouver ton départ, ton équipage et les boutons de modification.',
          'Tap “View race” to find your start, crew and edit buttons.'
        ),
        item(
          'Changer tes disponibilités',
          'Change your availability',
          'Sur la page de la course, utilise le menu « … » pour modifier ton inscription. « Quitter » un équipage te laisse inscrit ; « Me désinscrire » retire ta participation.',
          'On the race page, use the “…” menu to edit your entry. Leaving a crew keeps your race entry; withdrawing removes your participation.'
        )
      ]
    ],
    crew: [
      t('Composer un équipage', 'Build a crew'),
      [
        item(
          'Voiture et pilotes',
          'Car and drivers',
          'Choisis la voiture et les pilotes proposés pour ce départ. Leurs disponibilités permettent de repérer les heures où il manque quelqu’un.',
          'Choose the car and drivers offered for this start. Their availability helps spot hours with no driver.'
        ),
        item(
          'Inscrit dans le jeu',
          'Entered in the game',
          'Quand tu as inscrit l’équipage dans le jeu, touche « Marquer « Inscrit dans LMU » » sur sa carte : ses pilotes le voient, et plus personne ne le rejoint tout seul.',
          'Once you have entered the crew in the game, tap “Mark ‘Entered in LMU’” on its card: its drivers see it, and nobody joins it on their own any more.'
        ),
        item(
          'Supprimer un équipage',
          'Delete a crew',
          'Les pilotes restent inscrits à la course, sans cet équipage. Les modifications sont possibles avant le départ.',
          'Drivers stay entered in the race, without this crew. Changes are possible before the start.'
        )
      ]
    ],
    solo: [
      t('Participer à cet événement', 'Enter this event'),
      [
        item(
          'Une seule inscription',
          'A single entry',
          'Utilise « M’inscrire ». Toutes les manches sont cochées : décoche celle que tu ne fais pas.',
          'Use “Enter”. Every round is ticked: untick the one you are not doing.'
        ),
        item(
          'Liste d’attente',
          'Waiting list',
          'Si les places sont prises, tu rejoins la liste d’attente. Tu obtiens une place lorsqu’elle se libère, dans l’ordre de la liste.',
          'If all seats are taken, you join the waiting list. You receive a seat when one opens, in list order.'
        )
      ]
    ],
    rally: [
      t('Participer à cette soirée rallye', 'Join this rally evening'),
      [
        item(
          'Une inscription pour la soirée',
          'One entry for the evening',
          'Utilise « M’inscrire » pour participer à la soirée. Cette inscription couvre tout le programme des spéciales.',
          'Use “Enter” to join the evening. This entry covers the entire stage program.'
        ),
        item(
          'Rejoindre le lobby',
          'Join the lobby',
          'Consulte les informations de la soirée pour retrouver l’hôte, les voitures et les consignes. Le mot de passe d’un lobby privé est réservé aux inscrits.',
          'Check the evening’s details for the host, cars and instructions. Private lobby passwords are reserved for entered drivers.'
        )
      ]
    ],
    grindfest: [
      t('Participer au Gridfest', 'Enter the Gridfest'),
      [
        item(
          'Représenter un streamer',
          'Represent a streamer',
          'Choisis le streamer que tu veux représenter et renseigne ton nom en jeu. Ton inscription vaut pour toutes les manches de cet événement.',
          'Choose the streamer you want to represent and enter your in-game name. Your entry covers every round of this event.'
        ),
        item(
          'Places et liste d’attente',
          'Seats and waiting list',
          'Chaque streamer a son nombre de places. S’il est complet, regarde ta position dans sa liste d’attente.',
          'Each streamer has a seat limit. If full, check your position in that streamer’s waiting list.'
        )
      ]
    ],
    planning: [
      t('Préparer ton planning', 'Prepare your schedule'),
      [
        item(
          'Ajouter un event',
          'Add an event',
          'Appuie sur « ＋ » le jour voulu, puis choisis ce que tu fais avec ta communauté.',
          'Tap “＋” on the day you want, then choose what you do with your community.'
        ),
        item(
          'Partir d’un mois vierge',
          'Start from a blank month',
          'Éteins tous les filtres : le mois est vide et ne montre que ce que tu prépares. Les filtres ne changent rien pour les pilotes.',
          'Turn every filter off: the month is empty and only shows what you prepare. The filters change nothing for drivers.'
        ),
        item(
          'Publier quand tu es prêt',
          'Publish when ready',
          'Un event pas publié n’est vu que des admins. « Publier » met en ligne ceux que tu coches, tout de suite ou au moment choisi. Les autres ne bougent pas.',
          'An unpublished event is seen by admins only. “Publier” puts the ones you tick online, at once or at the time you choose. The others stay as they are.'
        ),
        item(
          'Ma chaîne',
          'My channel',
          'Ton nom, tes liens, ton logo et tes heures habituelles, repris à chaque stream. Un autre admin peut préparer un event pour toi avec ta chaîne.',
          'Your name, links, logo and usual hours, reused on every stream. Another admin can prepare an event for you with your channel.'
        )
      ]
    ],
    'create-race': [
      t('Préparer une endurance', 'Set up an endurance race'),
      [
        item(
          'Les informations essentielles',
          'Essential information',
          'Renseigne le nom, le circuit et la durée, puis les catégories et les départs. Les horaires sont ceux de Paris. « Horaires à confirmer » permet de renseigner le jour et d’ajouter l’heure plus tard.',
          'Enter the name, circuit and length, then the categories and starts. Times are Paris time. “Schedule to be confirmed” lets you enter the day and add the time later.'
        ),
        item(
          'Enregistrer',
          'Save',
          'Vérifie le récapitulatif, puis utilise le bouton final pour créer la course ou enregistrer tes modifications. Fermer la fenêtre ne les enregistre pas.',
          'Check the summary, then use the final button to create the race or save your changes. Closing the window does not save them.'
        )
      ]
    ],
    'create-event': [
      t('Préparer un événement', 'Set up an event'),
      [
        item(
          'Événement et manches',
          'Event and rounds',
          'Renseigne le simulateur et la date, puis les informations de chaque manche. Une manche correspond à une course de cet événement.',
          'Enter the simulator and date, then the details for each round. A round is one race within this event.'
        ),
        item(
          'Avant de publier',
          'Before publishing',
          'Vérifie les places disponibles et le récapitulatif, puis valide avec le bouton final. Fermer la fenêtre ne publie pas l’événement.',
          'Check the seat limit and summary, then confirm with the final button. Closing the window does not publish the event.'
        )
      ]
    ],
    'admin-overview': [
      t('Démarrer ta communauté', 'Set up your community'),
      [
        item(
          'Par où commencer ?',
          'Where to start?',
          'Suis les actions proposées dans « Démarrage de la communauté ». « À surveiller » indique ce qui nécessite une intervention, avec le bouton pour y accéder.',
          'Follow the actions under “Community setup”. “To watch” shows what needs attention, with a button to reach it.'
        )
      ]
    ],
    'admin-people': [
      t('Membres et autorisations', 'Members and permissions'),
      [
        item(
          'Donner accès au site',
          'Grant site access',
          'Ouvre « Rôles ». Sur le rôle Discord concerné, coche « Accès Endurance Manager », puis les actions autorisées. Chaque case est enregistrée immédiatement.',
          'Open “Roles”. For the Discord role concerned, tick “Endurance Manager access”, then the allowed actions. Each checkbox saves immediately.'
        ),
        item(
          'À qui donner le rôle ?',
          'Who gets the role?',
          'Attribue le rôle aux personnes depuis Discord. « @everyone » concerne tout le serveur. Les autorisations de plusieurs rôles se cumulent.',
          'Assign the role to people in Discord. “@everyone” covers the whole server. Permissions from multiple roles add together.'
        ),
        item(
          'Un membre manque ou ses droits ont changé ?',
          'Missing member or changed permissions?',
          'La liste montre les membres déjà venus sur le site. « Actualiser depuis Discord » relit les rôles des membres affichés.',
          'The list shows members who have already visited the site. “Refresh from Discord” reads the displayed members’ roles again.'
        )
      ]
    ],
    'admin-roles': [
      t('Membres et autorisations', 'Members and permissions'),
      [
        item(
          'Donner accès au site',
          'Grant site access',
          'Ouvre « Rôles ». Sur le rôle Discord concerné, coche « Accès Endurance Manager », puis les actions autorisées. Chaque case est enregistrée immédiatement.',
          'Open “Roles”. For the Discord role concerned, tick “Endurance Manager access”, then the allowed actions. Each checkbox saves immediately.'
        ),
        item(
          'À qui donner le rôle ?',
          'Who gets the role?',
          'Attribue le rôle aux personnes depuis Discord. « @everyone » concerne tout le serveur. Les autorisations de plusieurs rôles se cumulent.',
          'Assign the role to people in Discord. “@everyone” covers the whole server. Permissions from multiple roles add together.'
        ),
        item(
          'Un membre manque ou ses droits ont changé ?',
          'Missing member or changed permissions?',
          'La liste montre les membres déjà venus sur le site. « Actualiser depuis Discord » relit les rôles des membres affichés.',
          'The list shows members who have already visited the site. “Refresh from Discord” reads the displayed members’ roles again.'
        )
      ]
    ],
    'admin-members': [
      t('Les membres', 'Members'),
      [
        item(
          'Qui apparaît ici ?',
          'Who is listed?',
          'Les membres de ton serveur Discord déjà venus sur le site. « Sans accès » montre ceux qu’aucun de leurs rôles ne laisse entrer.',
          'Members of your Discord server who already visited the site. “No access” shows those none of whose roles let them in.'
        ),
        item(
          'Un rôle a changé ?',
          'A role changed?',
          '« Relire sur Discord » relit tout de suite les rôles des membres. Sinon, c’est fait chaque jour.',
          '“Read again on Discord” reads the members’ roles at once. Otherwise it is done every day.'
        )
      ]
    ],
    'admin-discord': [
      t('Le bot sur ton serveur', 'The bot on your server'),
      [
        item(
          'Régler',
          'Set up',
          '« Régler Discord » pose les questions une par une : comment ranger les courses, les vocaux d’équipage, l’annonce du jour. Rien n’est publié avant « Activer » à la dernière étape.',
          '“Set up Discord” asks the questions one by one: how to lay out the races, crew voice channels, the daily announcement. Nothing is posted before “Enable” at the last step.'
        ),
        item(
          'Si quelque chose manque',
          'If something is missing',
          'Le diagnostic montre ce que le bot a fait cette semaine. « Réparer » refait tout de suite ce qui doit être sur ton serveur.',
          'The diagnostic shows what the bot did this week. “Repair” redoes at once what should be on your server.'
        )
      ]
    ],
    'admin-modules': [
      t('Choisir tes fonctions', 'Choose your features'),
      [
        item(
          'Activer un module',
          'Enable a module',
          'Utilise son interrupteur : le changement est enregistré immédiatement. Active seulement les fonctions utiles à ta communauté.',
          'Use its switch: the change saves immediately. Enable only features useful to your community.'
        ),
        item(
          'Configurer',
          'Configure',
          'Quand un bouton « Régler » est proposé, ouvre-le pour choisir les paramètres du module.',
          'When a “Configure” button is offered, open it to choose the module’s settings.'
        )
      ]
    ],
    'admin-look': [
      t('Personnaliser ta communauté', 'Customize your community'),
      [
        item(
          'Voir puis enregistrer',
          'Preview, then save',
          'Modifie les champs et regarde l’aperçu. Utilise le bouton « Enregistrer » du formulaire pour conserver tes changements.',
          'Edit the fields and check the preview. Use the form’s “Save” button to keep your changes.'
        )
      ]
    ],
    'admin-platform': [
      t('Gérer les communautés', 'Manage communities'),
      [
        item(
          'Vérifier la communauté concernée',
          'Check the community concerned',
          'Cet onglet concerne la plateforme entière. Vérifie le nom et l’adresse de la communauté avant de modifier ses réglages.',
          'This tab affects the whole platform. Check the community’s name and address before editing its settings.'
        )
      ]
    ],
    recap: [
      t('Régler Discord', 'Set up Discord'),
      [
        item(
          'Ranger les courses',
          'Lay out the races',
          'Dans les deux cas, chaque course a son fil. « Catégorie du bot » : le bot crée sa catégorie et y range tout, les courses de la semaine puis les vocaux d’équipage. « Dans tes salons » : tu choisis le salon des courses et la catégorie des vocaux.',
          'Either way, each race gets its thread. “Bot’s category”: the bot makes its own category and puts everything in it, the week’s races then the crew voice channels. “In your channels”: you pick the races’ channel and the voice channels’ category.'
        ),
        item(
          'Choisir où publier',
          'Choose where to post',
          'Pour chaque récap, choisis un salon ou « Ne pas publier ». « Voir les messages » montre ce que le bot écrira, sans rien envoyer. Le bot doit avoir accès aux salons choisis.',
          'For each recap, pick a channel or “Do not post”. “See the messages” shows what the bot will write without sending anything. The bot needs access to the chosen channels.'
        ),
        item(
          'Annonce du jour',
          'Daily announcement',
          'Chaque matin à 7h30, le bot annonce dans le salon choisi l’affiche des events et endurances du jour, avec le bouton S’inscrire. @everyone seulement les jours de stream : il lui faut « Mentionner @everyone » dans ce salon. Avec un lien du stream, l’annonce dit quand il commence (l’heure se règle sur l’event).',
          'Every morning at 7:30, the bot posts the day’s poster of events and endurances in the chosen channel, with a Sign up button. @everyone on stream days only: it needs “Mention @everyone” in that channel. With a stream link, the announcement says when it starts (the time is set on the event).'
        )
      ]
    ]
  };
  return topics[topic] || null;
}
