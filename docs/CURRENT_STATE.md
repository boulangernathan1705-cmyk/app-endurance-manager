# État actuel d'Endurance Manager

Dernière mise à jour vérifiée : **28 décembre 2026** (à actualiser après chaque jalon ou mise en production ; toujours revérifier les PR ouvertes et la CI avant d'intervenir).

## Versions et environnements

| Environnement | Branche Git | Worker Cloudflare | Base D1 | État vérifié |
| --- | --- | --- | --- | --- |
| Production (`endurance-manager.app`, `*.endurance-manager.app`) | `main` | `endurance-manager-prod` | `endurance-manager-prod` | **v3.0.26** (modules par communauté, lancement plus rapide, notifications regroupées/panneau mobile, agenda, recherche de pilote, première course), migrations jusqu'à `0137` (`0137_entry_community.sql`) |
| Développement (`dev.endurance-manager.app` et `dev2.endurance-manager.app`) | `dev` | `endurance-manager-dev` | `endurance-manager-dev` | **v3.0.26 + consolidation D1–D9 + accueil TDZ (attend l'accord de La Praline) + choix de l'audit du 28 décembre**, mode privé (`DEV_PRIVATE=on`), sans Cron, migrations jusqu'à `0138` (0139 et 0140 : tables vides de la connexion Google abandonnée, numéros à ne pas reprendre) |
| Relais mur des stands, un par site | `main`, `dev` | `endurance-manager-relais`, `endurance-manager-relais-dev` | Aucune (Durable Objects `LiveRoom`) | En ligne depuis le 23 décembre 2026 (`wrangler.relay-*.jsonc`) |
| Plugin SimHub servi par le site | `connectors/simhub-plugin/v0/` | — | — | Version publique `0.5.2` (code source dans le dépôt distinct `endurance-manager-plugin`) |

> Note : `dev2` n'est pas une branche Git ni une base D1 séparée ; c'est un second sous-domaine de test servi par le Worker `endurance-manager-dev` (branche `dev`).

## Travaux en cours et PR ouvertes

| PR | Direction | Statut | Sujet et remarque |
| --- | --- | --- | --- |
| `#1052` | `feature/energy-model-dev-parity → dev` | Draft (8 déc.) | Modèle énergétique commun plugin / mur équipage. PR la plus récente conservée (`#1033` fermée le 24 déc.). Validation terrain encore requise. |

- **Consolidation du 26 décembre 2026 (D1–D9 sur `dev`)** : correctifs de catalogue iRacing/LMU (`#1290`), barres d'action mobiles (`#1291`), étanchéité inter-communautés (`#1292`), fiabilité modales/PWA/hors ligne (`#1293`), lectures D1 et index `0138` (`#1294`), chargement paresseux/cache images/veille du mur (`#1295`), contrastes/clavier/traduction (`#1296`), logique serveur fusion/avis/Solo/recherche (`#1297`), et resserrement du garde-fou CSS + documentation (D9). Mise en production `dev → main` en attente de l'accord explicite de Nathan.
- **PR `#1033`** (`plugin-0.4.15 → dev`) : **fermée** le 24 décembre 2026 (version `0.4.15` dépassée, seule `#1052` est conservée).

## Points à vérifier hors dépôt

- **Administration Discord sur un vrai iPhone** : ouvrir Administration puis Discord sur un téléphone physique et vérifier que la barre Enregistrer / Annuler reste bien au-dessus du menu du bas avec la marge `safe-area-inset-bottom`.
- **Observabilité Cloudflare et D1 Insights** : vérifier la remontée des traces (10 % sur le site ; 100 % sur le relais avec `redact_query_string: true`) et comparer les relevés `event=request_usage` / D1 Insights avant et après la mise en production des lots D5 (index `0138`, batching Discord, cache `caches.default` sur les combos).
- **Bot Discord et notifications push en conditions réelles** : confirmer l'adhésion aux fils par édition de mentions, la recherche de pilote dans un salon Discord, la non-duplication en cas de double clic, le diagnostic vocal sur `commu-dev` et les notifications push téléphone (voir [DISCORD_BOT_AUDIT_2026-10-31.md](DISCORD_BOT_AUDIT_2026-10-31.md)).
- **Agenda et SimHub en conditions réelles** : tester la synchro agenda iPhone/Google et une vraie session SimHub en piste avec le relais du mur.

## Repères qualité et dette technique

- **Tests** : 143 fichiers de tests unitaires (`tests/*.test.ts`, 1 029 tests) et 57 parcours navigateur (`tests/compat/*.spec.ts`).
- **Cliquet anti-régression CSS** ([design-token-guard.test.ts](../tests/design-token-guard.test.ts), 62 feuilles hors `tokens.css`) : **737 `!important`**, **720 couleurs hex brutes**, **345 `rgba/hsla`** sur `dev`, plafonds resserrés exactement au réel (341 règles de marge retirées sur 22 fichiers ; 3 feuilles mobiles = `213 !important`). `styles/ux-refresh.css` est à `0` direct (importe 16 sous-feuilles). Plafond `0` pour toute nouvelle feuille.
- **Cliquet anti-régression TypeScript** ([ts-any-guard.test.ts](../tests/ts-any-guard.test.ts)) : **688** occurrences de `any` / `@ts-*` réparties dans 96 fichiers de production (`0` dans `shared/` et `relay/`). Plafond `0` pour tout nouveau fichier ou fichier déjà propre.
- **Gros fichiers ≥ 40 Ko** : notamment `server/recap-discord.ts`, `front/combos-page.ts`, `front/app/time-attack-preview.ts`, `styles/pages/endurance-cards.css`, `styles/ux-departure-planning.css`, `front/pit-wall.ts`, `server/crew-discord.ts`, `styles/combos.css`, `server/combos.ts`, `server/lmu-sync.ts`, `server/worker.ts`.
