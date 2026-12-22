# Équipages sur Discord et rappels de course

Deux modules, activés par les admins de chaque communauté avec un simple interrupteur dans **Administration → Modules**.

## Salons d'équipage (`crewChannels`)

- Dès sa création (horaire connu), chaque équipage reçoit **son salon vocal**, nommé « 🏎️ LMU · 6h de Spa · Équipage A » (simu, course, équipage). Le bot le crée dans la catégorie choisie dans le réglage Discord (**Vocaux d’équipage**, par défaut en haut du serveur) et range les vocaux de cette catégorie : LMU puis iRacing, chacun par date de départ. Un vocal créé ailleurs (avant ce choix, ou dans une catégorie de course retirée) y est déplacé une fois et renommé. Si cette catégorie est supprimée sur Discord, le choix revient à « En haut du serveur » et les admins en sont prévenus.
- Dans le chat du vocal, une carte à la couleur de la simu : circuit et nombre de voitures, « ✅ Inscrit dans LMU » quand le responsable l’a validé sur le site (rien sinon), départ et arrivée (à l'heure de chaque joueur), durée, voiture, pilotes (le responsable en premier), météo, nombre de pneus, limites de piste, partage équitable, le logo de la catégorie en vignette et un bouton « Page de la course ». Sans mention ni notification.
- Après l'arrivée, un message une seule fois : « Course terminée, bien joué … », l'heure de fermeture du vocal et un bouton vers les prochaines endurances.
- Le récap est modifié à chaque changement (voiture, horaire, pilotes…), sans renvoyer de mention.
- 2 h après la fin prévue, le vocal est supprimé avec son chat (dès qu'aucun pilote de l'équipage n'y est connecté). Un équipage supprimé avant sa course est fermé tout de suite.
- Un vocal ou un récap supprimés à la main sur Discord sont recréés au passage suivant.
- Les vocaux autorisent les fonctions habituelles d'un membre : connexion, parole et détection de la voix, caméra et partage d'écran, activités, soundboard et sons externes, statut du vocal, invitations, chat, liens, fichiers, réactions, emojis et stickers externes, commandes d'applications, messages vocaux et sondages. Les droits de modération et d'administration restent ceux des rôles du serveur. La synchronisation corrige aussi les vocaux existants sans les recréer ; un changement de permissions des catégories ne remplace pas leurs règles.
- Les équipages ouverts par la première version (catégorie + salon texte + vocal) perdent leur catégorie et leur salon texte au passage suivant ; les salons texte archivés sont supprimés 30 jours après leur course.

Droits du bot : tant qu'il ne les a pas, l'interrupteur est grisé et le bouton **Donner les droits au bot** l'invite à nouveau avec : voir les salons, gérer les salons, envoyer des messages, lire l'historique (puis **C'est fait** pour revérifier). Le site lit les droits réels du bot sur le serveur. Sans ce module, le bot ne fait que lire les membres et leurs rôles.

## Rappels de course (`raceReminders`)

- 24 h avant le départ : une notification dans la cloche pour les pilotes inscrits au passage du rappel (avec leur équipage, et le lien de leur vocal s'il existe), et un message silencieux dans le chat du vocal qui nomme les pilotes sans mention `@`.
- 1 h avant : un message dans le chat du vocal.
- Si le départ change d'horaire, les rappels du vocal et de la cloche sont recomptés. La cloche suit désormais chaque envoi par pilote et par horaire de départ (table `race_bell_reminders`, migration 0121) : un pilote inscrit dans les dernières 24 h ou sur un départ déplacé reçoit bien son rappel sans doublon. Voir [l'audit du bot](DISCORD_BOT_AUDIT_2026-10-31.md).

## Fonctionnement

Tout passe par l'API REST de Discord avec `DISCORD_BOT_TOKEN`, sans serveur supplémentaire : une tâche réservée aux équipages toutes les 5 minutes (`:00`, `:05`, `:10`, etc.), avec 8 requêtes Discord au plus par passage, synchronise les vocaux et les rappels. Après un changement sur une course, une inscription ou un équipage, la file des changements continue de passer toutes les 2 minutes pour la communauté concernée. Les nettoyages et les autres tâches de maintenance restent toutes les 15 minutes, sans relancer une seconde synchronisation des équipages aux quarts d'heure. Seules les lignes qui ont quelque chose à faire sur Discord sont traitées, pour rester dans le budget d'appels à la base par passage. Code : `server/crew-discord.ts`, tables : migrations `0044_crew_discord.sql` et `0045_crew_channels.sql`.
- Quand le récap est réglé sur **Une catégorie par course**, le vocal d’un équipage est créé dans la catégorie de sa course et porte le seul nom de l’équipage. La catégorie s’ouvre 7 jours avant le départ (15 jours pour une 24 h) ; un nouveau vocal l’attend au plus 1 h, sinon il est créé dans la catégorie choisie puis déplacé (et renommé) une fois. La ligne « Vocaux d’équipage » est alors masquée.
