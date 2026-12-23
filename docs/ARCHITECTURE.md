# Architecture d’Endurance Manager

## Où intervenir

| Périmètre | Point d’entrée | Contrat à préserver | Vérification ciblée |
| --- | --- | --- | --- |
| Connexion Discord | `server/discord-oauth.ts` | Préserver les cookies par environnement, le retour vers la communauté et l’usage unique de l’état OAuth. | `sites.test.ts`, `api.test.ts` |
| Session, cache de courses | `front/app/api-client.ts`, `front/app/race-service.ts` | Dédupliquer et revalider les listes dans leur contexte de session. Invalider après une mutation ou un changement d’accès. | `api-client.test.ts`, `event-refresh.test.ts`, `week-view.test.ts` |
| Routes, inscriptions et départs | `server/worker.ts`, `server/event-list.ts`, `server/event-departures.ts`, `server/api-shared.ts` | Lors du retrait d’un départ, préserver les inscriptions et équipages selon les règles de report. Appliquer les écritures du report avec la version attendue de la course. | `api.test.ts`, `event-refresh.test.ts`, `registration-pilot-flow.test.ts` |
| Préférences d’inscription | `front/app/registration-preferences.ts`, `front/app/registration.ts` | Partager la saisie des coéquipiers et du commentaire entre le formulaire de course et le créateur d’équipage. Garder le brouillon et le format envoyé à l’API. | `crew-registration.spec.ts`, `registration-pilot-flow.test.ts` |
| Supervision du bot | `front/admin/discord-supervision.ts`, `server/api-platform.ts` | Charger le suivi à l’ouverture du panneau. La vérification d’un fil est une lecture réservée aux gestionnaires de la plateforme. | `admin-supervision.spec.ts`, `discord-diagnostic.test.ts` |
| Configuration Discord | `front/admin/discord-page.ts` (brouillon, barre), `discord-server.ts` (dessin), `discord-panels.ts` (réglages), `discord-answers.ts` (réponses), `server/discord-layout.ts`, `server/discord-plan.ts` (résumé avant d’enregistrer) | Garder la structure des réglages enregistrés et les droits affichés par salon. Tout changement de ce que fait le bot se reporte dans le résumé : un test compare les deux. | `recap-setup.spec.ts`, `recap-discord.test.ts` |
| Tâches Discord | `server/worker-with-migrations.ts`, `server/discord-weekly.ts`, `server/recap-discord.ts`, `server/crew-discord.ts` | Conserver la cadence, les limites d’appels, la fermeture sûre des fils et vocaux et les règles de mentions. | `recap-discord.test.ts`, `crew-discord.test.ts` |
| Rappel sur le site | `server/race-bell-reminders.ts` | Conserver le filtre par communauté, les épreuves officielles partagées, le seuil de 24 h et le suivi transactionnel par pilote et horaire (`race_bell_reminders`, pont lecture seule vers `race_reminders`). | `crew-discord.test.ts`, `event-last-start.test.ts` |
| Fiches combo | `front/combos-page.ts`, `front/combos-stats.ts`, `server/combos.ts` | Préserver l’API et les droits du plugin SimHub. La ligne équipage donne le même poids à chaque pilote affiché. | `combos.test.ts`, `combos-stats.test.ts` |
| Mur des stands | `front/pit-wall.ts`, `front/live-page.ts`, `server/live.ts`, `relay/worker.ts` | Préserver les mises à jour de session et la reconnexion. Vérifier la branche du relais avant de toucher à son protocole ou à ses dépendances. | `live.test.ts`, `relay-pass.test.ts`, `pit-wall-idle.spec.ts` |
| CSS et responsive | [Charte graphique](DESIGN_SYSTEM.md) | Garder l’ordre de cascade et les variantes de chaque communauté et simulateur. | `scripts/css-compare.ts`, `tests/visual/` |

Les pages et le plugin passent par le Worker pour leurs API. Les requêtes métier du site accèdent à D1 via le binding `DB`. Le suivi du muret passe par le relais lorsqu’un laissez-passer est disponible. Le plugin, le site et le relais partagent le contrat de télémétrie. Voir les [règles de déploiement](../DEPLOYMENT.md) avant de le modifier.

## Valider un lot

- Lancer `npm run check`, qui contrôle aussi les cycles d’imports statiques, et les tests ciblés du tableau. Les tests navigateur utilisent une base locale ou des API simulées.
- Vérifier les interfaces avec plusieurs communautés et des profils distincts. Pour une retouche CSS, garder les références visuelles et comparer la géométrie.
- Pour D1, comparer le plan, les résultats et leur ordre avant/après. Mesurer les lignes lues par exécution et par période dans Cloudflare sur un trafic comparable. Les instructions mesurées en SQLite local ne sont pas des lignes facturées par D1.
- Contrôler la version servie sur `dev` et `dev2` avant validation. Voir [l’usage des requêtes](REQUEST_USAGE.md) et [les permissions Discord](DISCORD_ROLES.md).
