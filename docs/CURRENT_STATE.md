# État actuel d'Endurance Manager

Dernière mise à jour vérifiée : **24 décembre 2026** (à actualiser après chaque jalon ou mise en production ; toujours revérifier les PR ouvertes et la CI avant d'intervenir).

## Versions et environnements

| Environnement | Branche Git | Worker Cloudflare | Base D1 | État vérifié |
| --- | --- | --- | --- | --- |
| Production (`endurance-manager.app`, `*.endurance-manager.app`) | `main` | `endurance-manager-prod` | `endurance-manager-prod` | **v3.0.20** (première course, synchro de l'agenda, recherche de pilote, notifications), migrations jusqu'à `0136` |
| Développement (`dev.endurance-manager.app` et `dev2.endurance-manager.app`) | `dev` | `endurance-manager-dev` | `endurance-manager-dev` | **Aligné sur v3.0.20**, mode privé (`DEV_PRIVATE=on`), sans Cron |
| Relais mur des stands, un par site | `main`, `dev` | `endurance-manager-relais`, `endurance-manager-relais-dev` | Aucune (Durable Objects `LiveRoom`) | En ligne depuis le 23 décembre 2026 (`wrangler.relay-*.jsonc`) |
| Plugin SimHub servi par le site | `connectors/simhub-plugin/v0/` | — | — | Version publique `0.4.7` (code source dans le dépôt distinct `endurance-manager-plugin`) |

> Note : `dev2` n'est pas une branche Git ni une base D1 séparée ; c'est un second sous-domaine de test servi par le Worker `endurance-manager-dev` (branche `dev`).

## Travaux en cours et PR ouvertes

| PR | Direction | Statut | Sujet et remarque |
| --- | --- | --- | --- |
| `#1052` | `feature/energy-model-dev-parity → dev` | Draft (8 déc.) | Modèle énergétique commun plugin / mur équipage. PR la plus récente conservée (`#1033` fermée le 24 déc.). Validation terrain encore requise. |

- **PR `#1033`** (`plugin-0.4.15 → dev`) : **fermée** le 24 décembre 2026 (version `0.4.15` dépassée, seule `#1052` est conservée).
- **Pause fonctionnelle courte après `v3.0.19`** (décision de Nathan du 24 décembre 2026) : laisser les pilotes et admins éprouver les refontes `v3.0.14`–`v3.0.19` et relever les mesures réelles Cloudflare D1 Insights / Workers Observability avant d'ouvrir de nouvelles pages.

## Points à vérifier hors dépôt

- **Aperçus Discord des liens courts (`/c/...`)** : `dev` étant privé, le rendu réel dans un salon Discord se vérifie juste après la mise en production de `v3.0.19`.
- **Observabilité Cloudflare (site + relais du mur)** : déployée avec `v3.0.19` (traces à 10 % sur le site ; logs et traces à 100 % sur le relais avec `redact_query_string: true` pour masquer `?pass=`). Vérifier la remontée des traces dans le dashboard Cloudflare.
- **Mesures terrain Cloudflare / D1 / mobile physique** : comparer les relevés réels `event=request_usage` et D1 Insights en production suite aux optimisations de décembre (`#1224`, `#1235`, migration `0129`, cache Edge des images communautaires), ainsi que le comportement en session SimHub réelle (voir [OPTIMISATION.md](OPTIMISATION.md)).
- **Bot Discord (2 points ouverts)** : diagnostic vocal élargi (refus historique sur `commu-dev`) et confirmation réelle sur client Discord de l'adhésion aux fils par édition de mentions (voir [DISCORD_BOT_AUDIT_2026-10-31.md](DISCORD_BOT_AUDIT_2026-10-31.md)).
- **Ajouts de `v3.0.20`** : à essayer en vrai, `dev` ne le permet pas : agenda iPhone et Google, recherche de pilote dans un salon Discord, notification sur Discord et sur téléphone.

## Repères qualité et dette technique

- **Tests** : 130 fichiers de tests unitaires (`tests/*.test.ts`, ~944+ tests) et 55 parcours navigateur (`tests/compat/*.spec.ts`).
- **Cliquet anti-régression CSS** ([design-token-guard.test.ts](../tests/design-token-guard.test.ts), 61 feuilles hors `tokens.css`) : **734 `!important`**, **645 couleurs hex brutes**, **347 `rgba/hsla`** sur `dev` ; `styles/ux-refresh.css` est à `0` direct (importe 16 sous-feuilles). Plafond `0` pour toute nouvelle feuille.
- **Cliquet anti-régression TypeScript** ([ts-any-guard.test.ts](../tests/ts-any-guard.test.ts)) : **688** occurrences de `any` / `@ts-*` réparties dans 96 fichiers de production (`0` dans `shared/` et `relay/`). Plafond `0` pour tout nouveau fichier ou fichier déjà propre.
- **Gros fichiers ≥ 40 Ko** : notamment `server/recap-discord.ts`, `front/combos-page.ts`, `front/app/time-attack-preview.ts`, `server/crew-discord.ts`, `front/pit-wall.ts`, `server/combos.ts`, `server/lmu-sync.ts`, `styles/pages/endurance-cards.css`, `styles/ux-departure-planning.css`.
