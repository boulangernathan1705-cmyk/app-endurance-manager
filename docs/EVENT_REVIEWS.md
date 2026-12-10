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

## Navigation

Un seul nom partout : « Avis ». Chaque course terminée a une page Avis (`#event=<id>&view=reviews`), ouverte par :
le lien court sous la carte du calendrier (« Donner mon avis » ou « ★ 4,2/5 · 5 avis »), le bouton « Avis » en haut de
la page de course, le cadre « Avis » du calendrier (3 dernières courses) et la cloche. « Tout voir » ouvre la page `#avis`
(Récentes, Mes courses, Archivées). La page de course ne recopie plus les avis en bas. Dans la page Avis : les
commentaires d'abord, les notes sans commentaire à la demande ; pas de bouton « Actualiser » (lecture à l'ouverture).

La synthèse `GET /api/event-reviews/feed` est paginée (50 par réponse), limitée à la communauté et aux droits de lecture du membre. Les notes et aperçus ne sont pas transmis aux participants avant leur vote ou la clôture du vote. Pas de polling.

La conservation à 90 jours ne peut pas restaurer des discussions déjà purgées.

## Avis sur le stream

Code : `server/stream-reviews.mjs` (règles communes dans `server/review-rules.mjs`), migration 0117, test
`tests/stream-reviews-api.test.mjs`. Un stream (événement `stream`, ou course dont un équipage a « Je streame ce départ »)
se note par tous les membres de la communauté, pilotes et streamer compris. Page Avis : les deux notes
séparées en haut, un bouton par formulaire (« Donner mon avis », « Noter le stream »), puis tous les commentaires dans une
seule liste, du plus récent au plus ancien, filtres Tous / Pilotes / Stream et étiquette « pilote » ou « stream »
(`/list?mode=comments|ratings`). Les cartes du calendrier et le cadre Avis montrent une note mélangée.
Pas de cloche ni de réponses. Ouverture à la fin du stream (heure de fin donnée, sinon 2 h après le début ; fin de course
+ 30 min pour une course streamée), 7 jours pour noter, lecture 90 jours puis suppression (passage de maintenance).
La synthèse renvoie `streams` (première page des récentes) : « Noter le stream » sous la carte et dans le cadre Avis.

## Tester sur dev

Dev n'a pas de Cron Trigger. Un gestionnaire de plateforme lance les deux passages à la main : Administration →
Avis et discussions → « Lancer le passage des avis (dev) » (`POST /api/event-reviews/dev-run`, refusé hors `SITE_ENV=development`).
Ce bouton ne touche que les sessions d'avis et la cloche, jamais Discord. L'expiration à 90 jours se vérifie par les tests.
