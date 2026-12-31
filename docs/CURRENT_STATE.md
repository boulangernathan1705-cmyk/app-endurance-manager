# État actuel d'Endurance Manager

Dernière mise à jour vérifiée : **31 décembre 2026** (à actualiser après chaque jalon ou mise en production ; toujours revérifier les PR ouvertes et la CI avant d'intervenir).

## Versions et environnements

| Environnement | Branche Git | Worker Cloudflare | Base D1 | État vérifié |
| --- | --- | --- | --- | --- |
| Production (`endurance-manager.app`, `*.endurance-manager.app`) | `main` | `endurance-manager-prod` | `endurance-manager-prod` | **v3.0.35** (`d7dd4a7`, pages Event alignées sur l'Endurance, partage Story/OBS, tracés de circuits, plugin SimHub 0.5.5, cours solo, modules par communauté), migrations jusqu'à `0141` |
| Développement (`dev.endurance-manager.app` et `dev2.endurance-manager.app`) | `dev` | `endurance-manager-dev` | `endurance-manager-dev` | **v3.0.35 + accueil TDZ** (`22ab9f7`, + PR D1–D6 de l'audit technique du 31/12), mode privé (`DEV_PRIVATE=on`), sans Cron |
| Relais mur des stands, un par site | `main`, `dev` | `endurance-manager-relais`, `endurance-manager-relais-dev` | Aucune (Durable Objects `LiveRoom`) | En ligne depuis le 23 décembre 2026 (`wrangler.relay-*.jsonc`) |
| Plugin SimHub servi par le site | `connectors/simhub-plugin/v0/` | — | — | Version publique `0.5.5` (code source dans le dépôt distinct `endurance-manager-plugin`) |

> Note : `dev2` n'est pas une branche Git ni une base D1 séparée ; c'est un second sous-domaine de test servi par le Worker `endurance-manager-dev` (branche `dev`).

## Travaux en cours et PR ouvertes

| PR | Direction | Statut | Sujet et remarque |
| --- | --- | --- | --- |
| `#1052` | `feature/energy-model-dev-parity → dev` | Draft (8 déc.) | Modèle énergétique commun plugin / mur équipage. Validation terrain encore requise. |
| `#1350`–`#1355` | `audit/d1..d6 → dev` | En revue | Lots de l'audit technique du 31 décembre 2026 (lectures bornées D1, index streams D2, Cron D3, ETag/agenda/placement D4, garde-fou TS + `esc()` + retrait ancien mur D5, accueil multi-communautés D6). |

## Points à vérifier hors dépôt

- **Administration Discord sur un vrai iPhone** : ouvrir Administration puis Discord sur un téléphone physique et vérifier que la barre Enregistrer / Annuler reste bien au-dessus du menu du bas avec la marge `safe-area-inset-bottom`.
- **Observabilité Cloudflare et D1 Insights** : vérifier la remontée des traces (10 % sur le site ; 100 % sur le relais avec `redact_query_string: true`) et comparer les relevés `event=request_usage` (inclut désormais `notifications`) / D1 Insights après MEP.
- **Bot Discord et notifications push en conditions réelles** : confirmer l'adhésion aux fils par édition de mentions, la recherche de pilote dans un salon Discord, la non-duplication en cas de double clic, le diagnostic vocal sur `commu-dev` et les notifications push téléphone (voir [DISCORD_BOT_AUDIT_2026-10-31.md](DISCORD_BOT_AUDIT_2026-10-31.md)).
- **Agenda et SimHub en conditions réelles** : tester la synchro agenda iPhone/Google et une vraie session SimHub en piste avec le relais du mur.

## Repères qualité et dette technique

- **Tests** : 148 fichiers de tests unitaires (`tests/*.test.ts`) et 57 parcours navigateur (`tests/compat/*.spec.ts`).
- **Cliquet anti-régression CSS** ([design-token-guard.test.ts](../tests/design-token-guard.test.ts), 61 feuilles hors `tokens.css` après retrait de `styles/live.css`) : **724 `!important`**, **699 couleurs hex brutes**, **342 `rgba/hsla`**. `styles/ux-refresh.css` est à `0` direct (importe 16 sous-feuilles). Plafond `0` pour toute nouvelle feuille.
- **Cliquet anti-régression TypeScript** ([ts-any-guard.test.ts](../tests/ts-any-guard.test.ts)) : **637** occurrences de `any` / `@ts-*` (directives `@ts-*` vérifiées avant retrait des commentaires + `any` génériques inclus) réparties dans 99 fichiers de production (`0` dans `relay/`). L'ancien mur (`mur-des-stands.html`, `front/live-page.ts`, `styles/live.css`) est retiré avec redirection 301 vers `/mur.html` ; `esc()` est mutualisé dans `shared/html.ts`.
- **Gros fichiers ≥ 40 Ko** : notamment `server/recap-discord.ts`, `front/combos-page.ts`, `front/app/time-attack-preview.ts`, `styles/pages/endurance-cards.css`, `styles/ux-departure-planning.css`, `front/pit-wall.ts`, `server/crew-discord.ts`, `styles/combos.css`, `server/combos.ts`, `server/lmu-sync.ts`, `server/worker.ts`.
