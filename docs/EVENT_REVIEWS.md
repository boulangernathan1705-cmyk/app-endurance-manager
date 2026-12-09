# Avis et discussions

Module optionnel par communauté (`modules.eventReviews`, Administration → Modules). Code : `server/event-reviews.mjs`,
`front/app/event-review.mjs`, migrations 0107 à 0109. Tests : `tests/event-reviews.test.mjs`, `tests/event-reviews-api.test.mjs`,
`tests/compat/event-review-panel.spec.mjs`.

- Ouverture : 30 min après la fin du dernier départ (fin = départ + durée). Une activation n'est jamais rétroactive.
- Participants sollicités : pilotes confirmés et présents de la communauté (ni absents, ni liste d'attente, ni comptes système),
  figés au moment de l'ouverture, une notification de cloche chacun. Une course officielle a une session par communauté.
- Votes : 0,5 à 5 étoiles par demi-étoile, commentaire facultatif, pendant 7 jours. Les nouveaux avis sont nominatifs ;
  les anciens avis anonymes restent anonymes.
- Discussion : réponses pendant 30 jours après l'ouverture ; lecture pendant 90 jours. Lecture par les membres (un participant lit après avoir voté ou après la clôture
  des votes), réponses par les participants et les admins. L’auteur modifie ses réponses pendant 30 jours et peut supprimer ses messages jusqu’à la purge ; un admin modère jusqu’à la purge.
- Expiration : l'API refuse tout accès au-delà de 90 jours, même avant la purge. La purge garde seulement le nombre et la
  somme des notes, puis supprime éligibilités, avis, réponses (clés étrangères) et notifications du module.
- Charge : chaque passage de maintenance (4 par heure en production) ouvre au plus 5 sessions et en archive au plus 5.

## Après-course

Le calendrier affiche les cartes terminées sans repli. La synthèse `GET /api/event-reviews/feed` est paginée (50 par réponse), limitée à la communauté et aux droits de lecture du membre. Les filtres Récentes, Mes courses et Archivées partagent les mêmes protections que la fiche de course. Les notes et aperçus ne sont pas transmis aux participants avant leur vote ou la clôture du vote. Pas de polling : lecture à l’entrée du calendrier, à la demande sur les filtres et sur Actualiser. Les liens `view=reviews` ouvrent directement le panneau, y compris depuis la cloche. Les commentaires et les notes seules sont séparés dans la fiche.

La conservation à 90 jours ne peut pas restaurer des discussions déjà purgées. Avant déploiement en production, vérifier l’information des pilotes dont les avis étaient annoncés comme conservés 30 jours.

## Tester sur dev

Dev n'a pas de Cron Trigger. Un gestionnaire de plateforme lance les deux passages à la main : Administration →
Avis et discussions → « Lancer le passage des avis (dev) » (`POST /api/event-reviews/dev-run`, refusé hors `SITE_ENV=development`).
Ce bouton ne touche que les sessions d'avis et la cloche, jamais Discord. L'expiration à 90 jours se vérifie par les tests.
