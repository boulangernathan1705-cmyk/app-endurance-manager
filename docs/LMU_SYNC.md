# Synchronisation officielle Le Mans Ultimate et Courses de la semaine Solo

La synchronisation LMU tourne **automatiquement le mardi et le jeudi à 20 h (heure de Paris)**, sur la tâche planifiée existante (minutes de maintenance de 20 h : un essai à 20 h 07, repris à 20 h 23, 37 et 53 tant qu’aucun passage automatique n’a réussi). Un gestionnaire de plateforme peut toujours la lancer à la main depuis **Espace gestionnaire → Calendriers**. `LMU_SYNC=off` coupe le passage automatique. Elle **n’interroge jamais `racecontrol.gg` ni aucun compte joueur Steam / RaceControl**. Le Cron de `dev` étant vide, `dev` reste en manuel.

## Sources officielles utilisées

1. **Actualités officielles `lemansultimate.com`** (API publique WordPress ou page `/news/`) :
   - **Calendrier trimestriel des Special Events** : pré-crée à l’avance les endurances connues en _« Départ à préciser »_ (`schedulePending: true`), en ignorant les circuits `TBA`.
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

## Module activable par communauté : « Courses Solo LMU »

**Ouvert sur dev et en production depuis la v3.0.15** (`lmuSoloAvailable`, `server/dev-environment.ts` : répondre `false` y ferme le module, l’onglet et l’API partout).

- **Calendrier Endurance (`events`, `community_id = 'official'`, `created_by = 'system:lmu'`)** : reçoit **uniquement** les endurances équipe (**Special Events Team**) et le **Championnat Équipe** (`TEAM CHAMPIONSHIP`).
- **Module « Courses Solo LMU » (`modules.lmuWeeklySolo`, désactivé par défaut)** : activable librement par chaque administrateur de communauté dans **Administration → Modules**. Il n’ouvre que l’onglet des pilotes : sans lui, un organisateur (`create_race`) lit quand même ce programme pour annoncer une course depuis le Planning.
  - Le menu montre la page chez les communautés qui l’ont allumée, et seulement là (Nathan, 25 décembre 2026).
  - Accessible via un onglet dédié dans le menu principal (**Courses Solo** sur PC, **Solo LMU** dans la barre mobile), **sans encart supplémentaire dans le calendrier**.
  - **2 onglets distincts** (`/lmu/#courses-solo` et `/lmu/#courses-solo=championnats`, API `GET /api/lmu/weekly-solo`) :
    1. **Courses de la semaine** : Daily (**Bronze / Argent / Or**) et Hebdomadaires Solo.
    2. **Championnats (saison complète)** : toutes les manches des championnats Solo (manches 1 à 8) + le Championnat Équipe avec liens directs vers les fiches Endurance du calendrier pour s’inscrire.
  - **Affiches (29 décembre 2026)** pour les courses de la semaine, voir [DECISIONS.md](DECISIONS.md) ; la suite vaut pour les championnats.
  - **Présentation alignée Endurance** : circuit en fond façon Endurance, palette par rang (**Bronze**, **Argent**, **Or**, **Platine** pour les championnats), 100 % en français avec horaires convertis à l’heure de Paris et fiche complète en lecture seule au clic sur chaque carte.

## Protections et exploitations

- Verrou D1 (`lmu_sync_lock`), cache des sources avec ETag (`lmu_sync_sources`), historique 14 jours (`lmu_sync_runs`) et file de signalements (`lmu_sync_conflicts`).
- Une course déjà occupée par des inscrits ou des équipages n’est jamais écrasée de façon incompatible : un signalement est ouvert dans **Espace gestionnaire → Calendriers** pour arbitrage (`Appliquer` si libre, `Conserver`, ou ouvrir la fiche course).
- **Année des dates** : une date sans année prend l’année la plus proche de la publication (date de l’article, du message Discord ou du fil). Un calendrier du 1er trimestre publié en décembre tombe donc dans l’année suivante ; avec l’année dans le titre, les lignes qui repassent en janvier passent à l’année suivante.
- **Doublons entre sources** : un Special Event déjà importé sous une autre clé (le calendrier et Discord n’ont pas daté la semaine pareil) est reconnu par son circuit et ses jours ; la nouvelle clé est rattachée à la même course.
- **Course déjà créée par une communauté** (`server/lmu-community-merge.ts`) : après chaque synchronisation, une endurance de communauté à venir qui est la même course (circuit, durée, départs occupés) fusionne seule avec l’officielle : inscrits, équipages, absences et commentaires suivent, les pilotes sont prévenus. Au moindre écart (départ occupé absent de l’officielle, durée, catégorie, doublon), rien ne bouge : un signalement propose « Fusionner » ou « Garder séparée » (définitif). Les courses « Championnat privé » et celles déjà commencées ne sont jamais touchées.
- **Course retirée** : une course importée à venir, dans une semaine (Special Events) ou une saison (Championnat Équipe) que la source a lue en entier, mais qu’aucune source n’annonce plus, ouvre un signalement « Retirée du calendrier officiel ». Rien n’est supprimé. « Conserver » le clôt ; une course de nouveau annoncée efface son signalement.
- **Discord** : les messages sont lus du plus ancien au plus récent, le plus récent d’une semaine l’emporte. Pour les Courses Solo, un message ne remplace que ce qu’il liste (un message Daily seul garde les Weekly ; un niveau sans course garde les siennes).
- Les URL configurées sont strictement limitées à `https://community.lemansultimate.com/` et `https://lemansultimate.com/`.
- Tests unitaires et d’intégration D1 : `node --test tests/lmu-sync.test.ts`.

### Présentation Solo — décisions validées le 19 décembre 2026

Navigation par flèches (composants `week-nav` / `week-step` du calendrier), bornée aux semaines synchronisées disponibles ; retour à la semaine de référence. La date de synchronisation reste en administration. Les cartes conservent les photos, le trait oblique rouge LMU, les logos officiels et le gabarit natif. Les cadences, aides et couvertures ne sont mutualisées dans un niveau SR que si communes à toutes les courses ; les exceptions restent visibles. Le règlement se lit dans la fiche (une colonne sur téléphone, deux sur PC), sans répétition des badges du bandeau. Les championnats gardent leurs créneaux Paris, les variantes précises des circuits, les liens Endurance et la progression des manches réelles. Aucun changement de source, données, permissions ou API. Le catalogue associe déjà Watkins Glen Grand Prix au plan Long Circuit et le tracé Short à son plan distinct : aucune substitution de visuel.
