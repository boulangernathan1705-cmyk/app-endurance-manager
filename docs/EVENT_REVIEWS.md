# Commentaires et avis

Module optionnel par communauté (`modules.eventReviews`, Administration → Modules). API : `server/event-feedback.ts`, stockage : `server/event-feedback-store.ts`, interface : `front/app/event-review.ts`. Migrations 0122 et 0123 (additives).

- Un espace par événement (endurance, solo, Gridfest, course streamée ou stream seul) et communauté, ouvert au premier départ daté, sans inscrit et sans Cron ; les dates à définir ne déclenchent pas l’ouverture.
- Une note de 0,5 à 5 étoiles par demi-étoile et par membre, modifiable et supprimable, indépendante des commentaires. Les anciennes notes anonymes ne sont pas republiées nominativement.
- Commentaires multiples, réponses, cœurs ; édition/suppression de ses messages et modération par les admins. Le retrait d’une note ne supprime pas les commentaires. Le retrait d’un commentaire efface son texte et son auteur, en conservant les réponses.
- Lecture sans vote préalable. Badge Pilote sur les auteurs inscrits dans la communauté, hors absents/indisponibles.
- La fenêtre de note reste ouverte jusqu’à 7 jours après la fin, les commentaires/réponses jusqu’à 30 jours après la fin ; les données personnelles sont purgées à 90 jours (échéances historiques conservées). Les agrégats anonymes restent archivés.
- La sollicitation de fin de course reste séparée et ne notifie que les pilotes éligibles sans note.

## Navigation

Lien « Commentaires et avis » dans la course, sous les cartes calendrier et page `#event=<id>&view=reviews`. Dans la course, la discussion est en bas de la page, toujours ouverte (Nathan, 22 et 23/12/2026) ; la page à part reste pour les liens de la cloche, du calendrier et de `#avis`. Encart calendrier : les trois événements ayant les messages les plus récents, y compris les événements en cours. `#avis` : Récentes, Mes courses, Archivées. Feed communautaire paginé, sans polling. Une seule moyenne ; plus de séparation Course/Stream.

## Migration et vérification

Les anciens avis sont copiés avec leurs commentaires, réponses et cœurs. En cas de doublon de note, la plus récente compte (course à égalité). Les tables historiques sont conservées pour la transition ; les suppressions explicites et la purge doivent couvrir les deux copies. Les anciennes routes d'écriture stream sont fermées. Ne pas fusionner tant que les tests API, migration et PC/mobile ne sont pas validés. Voir [EVENT_FEEDBACK_CUTOVER.md](EVENT_FEEDBACK_CUTOVER.md).

## Présentation du fil (17 décembre 2026)

Largeur de lecture plafonnée à 980 px sur PC, fluide sur téléphone. Carte de note indépendante du fil ; le champ de commentaire est visible directement, avec l’identité du membre. Les commentaires et les réponses conservent leurs avatars, cœurs et droits. Le compteur affiche les commentaires publics non supprimés de premier niveau, sans compter les réponses. Modifier une note ne remonte pas le fil et ne supprime pas un brouillon en cours.

## DA communautaire V3 (17 décembre 2026)

Fil continu centré à 900 px, carte de note compacte, compositeur avec avatar latéral. Les cartes calendrier (liste/semaine/mois) utilisent une ligne sociale compacte liée à la discussion ; la fiche événement dispose d’une barre distincte, placée tout en bas après les départs, inscriptions, équipages ou informations de stream sur PC et mobile (décision Nathan du 18 décembre 2026). Les trois dernières conversations et #avis partagent les mêmes statistiques. Le compteur public inclut les commentaires et réponses non supprimés. Les résumés sont récupérés par lots de 50 identifiants visibles, indépendamment de la pagination du fil, et conservés uniquement pendant la visite du calendrier. Aucun polling supplémentaire. Les événements futurs et non visibles ne reçoivent pas de statistiques ; les archives ne divulguent pas les messages. Les actions de modération restent accessibles dans un menu discret.

## Catalogue Solo LMU — 21 décembre 2026
Les Daily récurrentes peuvent être notées dès le début de leur semaine officielle (même borne que la période du catalogue, mardi 10 h UTC), sans horaire individuel inventé. Les Hebdo et manches datées conservent leurs règles. Les étoiles, le formulaire et les commentaires embarqués réutilisent la présentation compacte des avis, sans double cadre ; les périodes de vote indisponibles sont expliquées. Conservation et cloisonnement par communauté inchangés.

## Deux cadres, note en un clic (23 décembre 2026, demande de Nathan)

Partout (course, page à part, Courses Solo, Time Attack) : seulement « Note de la communauté » et « Discussion », sans cadre autour ni bouton « Fermer ». Ils prennent la largeur de la page : la note à gauche, la discussion à côté ; l’un sous l’autre quand la place manque. Cette largeur remplace les plafonds de 900 et 980 px ci-dessus ; seul le texte d’un commentaire reste limité, pour la lecture.

Un clic sur une étoile (moitié gauche = demi-étoile) enregistre la note aussitôt, un autre clic la change, « Retirer ma note » l’efface. Plus de bouton « Donner une note » ni « Publier ma note ».
