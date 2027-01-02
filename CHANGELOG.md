# Nouveautés d'Endurance Manager

## v3.0.39 — 2 janvier 2027

- **Discord** : une endurance déjà clôturée rouvre automatiquement son fil dédié (et le vocal d’équipage si besoin) lorsque de nouveaux départs à venir lui sont ajoutés (ex. deuxième samedi ELMS US Tour).
- **Équipages** : tableau et fenêtre de course fiabilisés (statuts serveur, annulation d’action, transfert d’équipage sécurisé, demandes partielles, badge « À revérifier » et retouches visuelles PC/téléphone).
- **Mon compte et alertes** : bandeau nom LMU et fenêtre d’alertes harmonisés avec le reste du site.

## v3.0.38 — 1er janvier 2027

- **Équipages** : la cloche te prévient quand ton équipage est inscrit dans le jeu.
- **Nom dans LMU** : indique ton nom en jeu dans « Mon compte », seuls les responsables d’équipages le voient.

### 🛠️ Pour les admins

- **Équipages** : un bouton « Inscrire dans LMU » à côté du nom ; il devient « Vérifier dans LMU » si l’équipage change.

## v3.0.37 — 31 décembre 2026

- **Mur des stands** : alignement sur le modèle énergétique commun du plugin SimHub (autonomie, source, marge de sécurité, besoins et arrêts restants affichés sans être recalculés).
- **Compatibilité** : prise en charge du protocole delta `v2` et du relais sans changement de comportement pour le plugin public `0.5.5` actuel.

## v3.0.36 — 31 décembre 2026

- **Sécurité et réseau** : envois HTTP trop lourds bloqués avant la base, réponses LMU lues en flux, réponses `304` sur la cloche et l’agenda, liens agenda hachés progressivement (anciens liens conservés) et délai max sur les requêtes.
- **Performances et fiabilité** : index D1 pour les streams, tâches automatiques étalées sur 4 créneaux, archives chargées à la demande, lecture multi-communautés groupée, Smart Placement et alerte Discord optionnelle après deux échecs de synchro (sans cloche).
- **Nettoyage** : retrait de l’ancien mur des stands (`/mur-des-stands.html` redirige vers `/mur.html`), utilitaire partagé et garde-fou TypeScript renforcé.

## v3.0.35 — 31 décembre 2026

- **Pages Event** : même en-tête épuré que les Endurances (circuit et réglages en puces compactes sur une manche, zéro double photo), bloc d'inscription sobre avec un seul menu « ⋯ », photos des circuits saisis à la main (Daytona, Spa, Sebring…), pastilles d'inscrits par catégorie en multiclasse, onglets par manche sur téléphone, mot de passe serveur masqué (« Afficher » / « Copier ») dans le bloc vert des inscrits confirmés et places confirmées vérifiées par manche (pas d'accès au mot de passe en liste d'attente).
- **Image de la semaine** : nouveau style Paddock EM avec catégories et jours regroupés, nouveaux formats Story 9:16 et export OBS 16:9 transparent, et attente du bon format avant téléchargement.
- **Calendrier** : cadre continu avec les commentaires, survol teinté sur tous les simulateurs, jours vides plus lisibles et bouton « Partager la semaine » aligné avec les filtres.

## v3.0.34 — 30 décembre 2026

- **Partager** : l'image d'une course montre le circuit, le stream, le départ et les réglages ; celle de la semaine est refaite dans le même style.
- **TDZ** · **Events** : le circuit de la course apparaît derrière le logo, dans la couleur du simulateur.
- **Circuits** : le drapeau du pays s'affiche partout, du Mois à « Mes courses ».

## v3.0.33 — 30 décembre 2026

- **Calendrier** : une course dont l'horaire n'est pas encore connu s'affiche à sa date, plus en bas de chaque semaine.

## v3.0.32 — 30 décembre 2026

- **Circuits** : le tracé apparaît aussi sur les cartes et la page des endurances, avec des virages arrondis et un trait pour la ligne d'arrivée.

## v3.0.31 — 30 décembre 2026

- **Plugin SimHub 0.5.5** : pages plus simples, pneus usés sur le Stream Deck et nouveau profil pour le modèle XL. La mise à jour se propose toute seule dans SimHub.
- **Stream Deck** : ton profil se met à jour sans créer de copie, avec « Mettre à jour mon profil » dans Commandes.
- **Mon équipe** : le plugin montre qui de l'équipe roule en ce moment.

## v3.0.30 — 30 décembre 2026

- **Courses solo LMU** : sur ordinateur, toutes les courses et le détail de celle que tu choisis tiennent sur une seule page.
- **Circuits** : le drapeau du pays devant chaque circuit, sur le site et sur Discord.

## v3.0.29 — 30 décembre 2026

- **Vue Mois** : le mois a son propre cadre, et deux courses le même jour gardent des cartes lisibles.
- **ELMS US Tour** : chaque manche affiche ses deux samedis, dès le 2 janvier pour Road Atlanta.

## v3.0.28 — 29 décembre 2026

- **Partager** : envoie une course, ou toute la semaine, sous forme d'image sur Discord, Insta ou X.
- **Calendrier iRacing** : les 24 Heures de Daytona et les 12 Heures de Bathurst arrivent au calendrier.

## v3.0.27 — 28 décembre 2026

- **Équipages iRacing** : la voiture choisie reste enregistrée, et seules les communautés qui roulent sur iRacing sont proposées.
- **Téléphone** : les barres d'action ne passent plus sous le menu du bas.
- **Notifications** : tu ne reçois plus celles d'une communauté que tu as quittée.

## v3.0.26 — 27 décembre 2026

- **Plugin SimHub 0.5.2** : nouveau profil Stream Deck pour le stand, qui s'ouvre sur les pneus et l'énergie, et écran du plugin rangé avec une seule liste d'affichages. La mise à jour se propose toute seule dans SimHub.

## v3.0.25 — 27 décembre 2026

- **Plugin SimHub 0.5.0** : LMU 1.5 reconnue, mur pilote plus léger, erreurs notées sur ton PC pour le diagnostic, et « Repartir de zéro » vérifie le Control Mapper avant de toucher à quoi que ce soit. La mise à jour se propose toute seule dans SimHub.

## v3.0.24 — 25 décembre 2026

- **Plusieurs communautés** : le menu montre les modules de la communauté ouverte, et l'appli installée passe de l'une à l'autre sans ouvrir le navigateur.
- **Inscription à une course officielle** : choisis la communauté avec laquelle tu roules, ou « Toujours avec celle-ci ».

### 🛠️ Pour les admins

- **Administration** : une ligne par communauté dans le menu de ton compte.

## v3.0.21 — 24 décembre 2026

- **Notifications** : les 5 dernières, puis « Afficher plus » ; les inscriptions d'une course tiennent sur une ligne, et « À faire » signale ce qui attend ta réponse.

## v3.0.20 — 24 décembre 2026

- **Notifications** : dans la cloche, choisis d'être aussi prévenu sur Discord ou sur ton téléphone.
- **Agenda** : « Synchroniser mon agenda », dans le menu de ton compte, y met tes courses et les tient à jour.

### 🛠️ Pour les admins

- **Chercher un pilote** : quand un équipage a des heures sans personne, le bot publie la recherche sur Discord.

## v3.0.19 — 24 décembre 2026

- **Liens partagés sur Discord** : une adresse courte pour chaque course (`/c/…`) avec son aperçu (circuit, date, départs, catégories) et retour sur la course après connexion.
- **Confirmations dans la page** : toutes les fenêtres de confirmation suivent désormais l'apparence du site et se traduisent avec le navigateur.

### 🛠️ Pour les admins

- **Apparence par communauté** : couleur auto-contrastée, bannière cadrable ou bande générée, phrase d'accueil visiteurs, jusqu'à trois liens sur le logo, logo dédié aux events solo et aperçu en direct.

## v3.0.18 — 23 décembre 2026

- **Mes courses** : retrouve et modifie tes inscriptions directement depuis le calendrier.
- **TDZ** · **Time Attack** : un classement par catégorie sur LMU, et les défis du mois sous le calendrier.

### 🛠️ Pour les admins

- **Administration** : tout est refait, avec les salons Discord réglés sur le dessin de ton serveur.

## v3.0.17 — 23 décembre 2026

- **Page d'une course** : chaque horaire montre ses équipages. Touche un équipage ou un pilote pour voir ses heures et ses voitures.
- **Events solo** : inscris-toi sur un seul écran et décoche les manches que tu ne fais pas.

## v3.0.16 — 23 décembre 2026

- **Absent** : tu le dis une seule fois, pour toute la course.
- **Équipages** : les responsables placent les pilotes en les glissant dans un équipage.

## v3.0.15 — 23 décembre 2026

- **Inscription endurance** : choisis plusieurs catégories d'un coup, puis indique seulement tes heures d'absence.
- **« Inscrit dans LMU » ou « Inscrit dans iRacing »** : tu sais quand ton équipage est vraiment inscrit dans le jeu.
- **TDZ** · **Courses Solo LMU** : les Daily, les courses de la semaine et les championnats du jeu, avec leurs règles.

### 🛠️ Pour les admins

- **Planning** : prépare tes events et tes streams sur le mois, puis publie-les quand tu veux.
- **Courses Solo LMU** : à activer dans Administration, puis Modules.

## v3.0.14 — 22 décembre 2026

- **Endurances LMU officielles** : les événements spéciaux et le championnat en équipe arrivent seuls dans le calendrier.
- **Commentaires** : ouverts dès l'annonce de la course, en bas de sa page.

## v3.0.9 — 16 décembre 2026

### 🛠️ Pour les admins

- **Courses officielles** : tu es prévenu si la course que tu crées ressemble à une officielle.

## v3.0.8 — 16 décembre 2026

- **Calendrier** : un seul calendrier réunit toutes tes communautés.
- **Communauté principale** : choisis-la dans le menu du compte, le site prend sa bannière.

## v3.0.7 — 15 décembre 2026

- **iRacing** : 27 circuits en plus, avec leur photo et leur tracé.

## v3.0.6 — 10 décembre 2026

- **TDZ** · **Avis sur le stream** : tout le monde peut noter un stream pendant 7 jours, même sans rouler.

## v3.0.5 — 9 décembre 2026

- **LMU 1.5** : Indianapolis, Watkins Glen et la Chevrolet Camaro ZL1 sont là.
- **TDZ** · **Time Attack** : un défi chrono chaque mois, avec son classement.

## v3.0.2 — 1er décembre 2026

- **FMT** · **Plugin SimHub** : il se met à jour depuis SimHub.

## Novembre 2026

- **Accueil** : la semaine en grand, avec les courses LMU et iRacing, les events et les streams. Une vue par mois aussi.
- **Équipages** : fais une demande d'équipage, un responsable te place.
- **Heures de présence** : une barre par pilote, et les heures sans personne ressortent.
- **Horaires à définir** : inscris-toi avant de connaître l'heure, tu es prévenu quand elle arrive.
- **Discord** : une affiche annonce chaque matin les courses du jour.
- **TDZ** · **Streams** : ils sont dans le calendrier, avec leurs horaires et le lien Twitch.
- **TDZ** · **Avis** : après une course, donne une note et discute avec les autres.
- **FMT** · **Plugin SimHub** : la fiche mémo et le mur des stands sont sur une seule page.

### 🛠️ Pour les admins

- **Administration** : des onglets clairs, et un logo du bot propre à ton serveur.
- **Discord** : les demandes d'équipage peuvent arriver dans un salon, et le calendrier peut prévenir @everyone chaque semaine.
- **Droits du bot** : la cloche te prévient s'il en manque un.

## Octobre 2026

- **Cloche** : elle te prévient des changements dans ton équipage et te rappelle ta course 24 h avant.
- **Inscription** : propose plusieurs départs et les coéquipiers avec qui tu veux rouler.
- **Events solo** : inscris-toi aux events de ta communauté, avec une liste d'attente.
- **Discord** : chaque course a son fil et chaque équipage son vocal. Tu peux te dire absent sans quitter Discord.
- **Aide** : le petit « ? » explique l'écran ouvert.
- **Connexion** : elle dure 30 jours, et tes communautés sont retrouvées toutes seules.
- **TDZ** · **Gridfest** : choisis le streamer que tu représentes.
- **FMT** · **Mur des stands** : suis la voiture de l'équipe en direct.

### 🛠️ Pour les admins

- **Discord** : un seul réglage, question par question, et le bot range les courses pour toi.
- **Météo prévue** : ajoute-la à une endurance, en 5 créneaux comme dans LMU.

## Septembre 2026

- **Ouverture du site** le 26 septembre : endurances LMU et iRacing, inscriptions et équipages.
- **iRacing** : les endurances officielles arrivent seules dans le calendrier.
- **Application** : installe le site sur ton téléphone ou ton ordinateur.
