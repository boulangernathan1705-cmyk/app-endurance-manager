# Synchronisation officielle Le Mans Ultimate et Courses de la semaine Solo

La synchronisation LMU est **entièrement manuelle** (un gestionnaire de plateforme la déclenche depuis **Administration → Plateforme → Synchronisation Le Mans Ultimate**, aucun Cron automatique) et **n’interroge jamais `racecontrol.gg` ni aucun compte joueur Steam / RaceControl**.

## Sources officielles utilisées

1. **Actualités officielles `lemansultimate.com`** (API publique WordPress ou page `/news/`) :
   - **Calendrier trimestriel des Special Events** : pré-crée à l’avance les endurances connues en *« Départ à préciser »* (`schedulePending: true`), en ignorant les circuits `TBA`.
   - **Annonce de saison Online Championships** : détecte automatiquement le lien vers le fil officiel de la saison.
2. **Forum officiel des Championnats de saison** (`community.lemansultimate.com`, lien permanent du forum `https://community.lemansultimate.com/` ou `.../index.php?forums/online-discussion.8/`, ou lien auto-détecté) :
   - Détecte automatiquement le fil de la **dernière saison en cours** (Season 14, puis Season 15, etc.) sans avoir à changer l’URL à chaque saison.
   - Importe chaque manche du **Championnat Équipe (`TEAM CHAMPIONSHIP`)** dans le calendrier LMU (`event_type = 'lmu'`, `driver_change_required = 1`, durées, catégories, pneus par durée, limites de piste et créneaux UTC exacts).
   - Extrait les **Championnats Online Solo** uniquement pour la page d’information `Courses de la semaine Solo` (jamais dans le calendrier `events`).
3. **Salon Discord suivi** (ID numérique configuré côté plateforme, lu au clic par le bot via `GET /channels/{id}/messages?limit=50`, y compris les messages transférés `message_snapshots` et embeds) :
   - Importe les **Special Events (Team)** dans le calendrier LMU avec les créneaux UTC exacts, la taille de grille, les pneus et la météo ; remplace sans doublon l’événement éventuellement pré-créé depuis `lemansultimate.com`.
   - Alimente la page **Courses de la semaine Solo** avec les **Daily** (Bronze / Silver / Gold) et les **Weekly Races (Solo)**.
   - Prérequis côté portail développeur Discord : l’option **Message Content Intent** doit être activée sur le bot pour lire le texte des messages suivis. En cas d’absence, le suivi affiche un diagnostic explicite.
4. **Secours par copier-coller** :
   - Permet au gestionnaire de coller un message Discord LMU, le texte du fil officiel Championnats ou le calendrier Special Events, avec **aperçu avant validation**.

## Séparation stricte Calendrier / Information Solo

- **Calendrier Endurance (`events`, `community_id = 'official'`, `created_by = 'system:lmu'`)** : reçoit **uniquement** les endurances équipe (**Special Events Team**) et le **Championnat Équipe** (`TEAM CHAMPIONSHIP`).
- **Page « Courses de la semaine Solo » (`/lmu/#courses-solo`, table `lmu_weekly_solo`, `GET /api/lmu/weekly-solo`)** : page d’information en lecture seule (aucune inscription, aucun équipage, aucun mélange avec les endurances équipe). L’entrée `Courses Solo` et le raccourci sur `/lmu/` apparaissent uniquement lorsqu’au moins une semaine solo a été synchronisée.

## Protections et exploitations

- Verrou D1 (`lmu_sync_lock`), cache des sources avec ETag (`lmu_sync_sources`), historique 14 jours (`lmu_sync_runs`) et file de signalements (`lmu_sync_conflicts`).
- Une course déjà occupée par des inscrits ou des équipages n’est jamais écrasée de façon incompatible : un signalement est ouvert dans **Administration → Plateforme → Synchronisation LMU** pour arbitrage (`Appliquer` si libre, `Conserver`, ou ouvrir la fiche course).
- Les URL configurées sont strictement limitées à `https://community.lemansultimate.com/` et `https://lemansultimate.com/`.
- Tests unitaires et d’intégration D1 : `node --test tests/lmu-sync.test.mjs`.
