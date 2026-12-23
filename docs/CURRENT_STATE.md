# État actuel d'Endurance Manager

Dernière mise à jour vérifiée : **17 décembre 2026** (à actualiser après chaque jalon ou mise en production ; toujours revérifier les PR ouvertes et la CI avant d'intervenir).

## Versions et environnements

| Environnement | Branche Git | Worker Cloudflare | Base D1 | État vérifié |
| --- | --- | --- | --- | --- |
| Production (`endurance-manager.app`, `*.endurance-manager.app`) | `main` | `endurance-manager-prod` | `endurance-manager-prod` | **v3.0.12** (`79d4c9fa`, PR #1126), déploiement vert, migrations jusqu'à `0121` |
| Développement (`dev.endurance-manager.app` et `dev2.endurance-manager.app`) | `dev` | `endurance-manager-dev` | `endurance-manager-dev` | **v3.0.13 préparée** (`cd10a619`, PR #1128 + #1129), mode privé (`DEV_PRIVATE=on`), sans Cron |
| Relais mur des stands, un par site | `main`, `dev` | `endurance-manager-relais`, `endurance-manager-relais-dev` | Aucune (Durable Objects `LiveRoom`) | En ligne depuis le 23 décembre 2026 (`wrangler.relay-*.jsonc`) |
| Plugin SimHub servi par le site | `connectors/simhub-plugin/v0/` | — | — | Version publique `0.4.7` (code source dans le dépôt distinct `endurance-manager-plugin`) |

> Note : `dev2` n'est pas une branche Git ni une base D1 séparée ; c'est un second sous-domaine de test servi par le Worker `endurance-manager-dev` (branche `dev`).

## Travaux en cours et PR ouvertes

| PR | Direction | Statut | Sujet et remarque |
| --- | --- | --- | --- |
| `#1130` | `dev → main` | Ouverte | **v3.0.13** : isolation des streams inter-communautés, logos non coupés en Liste et visuels PC (PR #1128 + changelog #1129). Publication soumise à la CI verte et à l'accord explicite de Nathan. |
| `#1033` | `plugin-0.4.15 → dev` | Ouverte (7 déc.) | Publication de la release plugin `0.4.15` dans `connectors/simhub-plugin/v0/`. À arbitrer face aux versions plus récentes du dépôt plugin (`0.4.17` en pre-release). |
| `#1052` | `feature/energy-model-dev-parity → dev` | Draft (8 déc.) | Modèle énergétique commun plugin / mur équipage. Validation terrain encore requise (reprise multi-pilotes, HUD LMU, parité plugin DEV, géométrie stands). |

- **Calendrier** : derniers réglages suivis dans une conversation dédiée ; éviter les modifications concurrentes sur le calendrier tant que ce lot n'est pas clôturé.

## Points à vérifier hors dépôt

- **Testeur Nioah (Les Moissonneuses) sur `dev` / `dev2`** : le code est livré (`DEV_TESTER_DISCORD_IDS`, PR #1120). Vérifier côté dashboard Cloudflare (`endurance-manager-dev`) que son identifiant Discord est bien configuré et confirmer la connexion sans droit admin.
- **Mesures terrain Cloudflare / D1 / mobile physique** : comparer les relevés réels `event=request_usage` et D1 Insights en production suite aux optimisations de décembre, ainsi que le comportement en session SimHub réelle (voir [OPTIMISATION.md](OPTIMISATION.md)).
- **Bot Discord (2 points ouverts)** : diagnostic vocal élargi (refus historique sur `commu-dev`) et confirmation réelle sur client Discord de l'adhésion aux fils par édition de mentions (voir [DISCORD_BOT_AUDIT_2026-10-31.md](DISCORD_BOT_AUDIT_2026-10-31.md)).

## Repères qualité et dette technique

- **Tests unitaires** : 817 tests verts (`npm test`), 0 asset inutilisé dans `scripts/audit-codebase.ts`.
- **Cliquet anti-régression CSS** ([design-token-guard.test.ts](../tests/design-token-guard.test.ts), 61 feuilles hors `tokens.css`) : plafonds actuels à **1 375 `!important`**, **1 161 couleurs hex brutes**, **452 `rgba/hsla`**, et 12 sous-feuilles dans `styles/ux-refresh.css` (plafond `0` pour toute nouvelle feuille).
- **Gros fichiers ≥ 40 Ko** : 33 fichiers repérés par `npm run audit` (notamment `server/recap-discord.ts`, `front/combos-page.ts`, `styles/pages/endurance-cards.css`, `styles/ux-departure-planning.css`, `front/members-page.ts`).
