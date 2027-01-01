# État actuel d'Endurance Manager

Dernière mise à jour vérifiée : **31 décembre 2026** (à actualiser après chaque jalon ou mise en production ; toujours revérifier les PR ouvertes et la CI avant d'intervenir).

## Inscriptions sur `dev` · 1er janvier 2027

Le lot validé après les PR #1363 à #1370 conserve l’inscription manuelle dans le jeu. Les fenêtres reprennent les cartes EM. La case sous le nom de l’équipage est commune aux trois vues et réservée aux détenteurs du droit « Équipages » dans sa communauté. La migration 0146 ajoute la revérification des équipages et la 0147 actualise les listes après modification du nom LMU. Les noms LMU sont exclus du résumé Discord. Voir les [décisions](DECISIONS.md). La production reste inchangée.

## Versions et environnements

| Environnement | Branche Git | Worker Cloudflare | Base D1 | État vérifié |
| --- | --- | --- | --- | --- |
| Production (`endurance-manager.app`, `*.endurance-manager.app`) | `main` | `endurance-manager-prod` | `endurance-manager-prod` | **v3.0.37** (modèle énergétique commun plugin / mur des stands + audit technique D1–D6 + alerte synchro Discord D11 sans cloche), migrations jusqu'à `0142` |
| Développement (`dev.endurance-manager.app` et `dev2.endurance-manager.app`) | `dev` | `endurance-manager-dev` | `endurance-manager-dev` | **v3.0.36 + accueil TDZ** (`450116a5`), mode privé (`DEV_PRIVATE=on`), sans Cron |
| Relais mur des stands, un par site | `main`, `dev` | `endurance-manager-relais`, `endurance-manager-relais-dev` | Aucune (Durable Objects `LiveRoom`) | En ligne depuis le 23 décembre 2026 (`wrangler.relay-*.jsonc`) ; reconstruction prévue avec `shared/live.ts` (`v3.0.37`) |
| Plugin SimHub servi par le site | `connectors/simhub-plugin/v0/` | — | — | Version publique `0.5.5` (code source dans le dépôt distinct `endurance-manager-plugin` ; `MakeEnergyModel` derrière `#if EM_DEV`) |

> Note : `dev2` n'est pas une branche Git ni une base D1 séparée ; c'est un second sous-domaine de test servi par le Worker `endurance-manager-dev` (branche `dev`).

## Travaux en cours et PR ouvertes

- Les PR de l'audit technique (`#1350`–`#1357`), la mise en production `v3.0.36` (`#1358`) et la resynchronisation `main → dev` (`#1359`) sont fusionnées.
- L'ancienne PR draft `#1052` (modèle énergétique commun pré-TypeScript sur `front/live-page.mjs`) est remplacée par le portage TypeScript sur `shared/live.ts` et `front/pit-wall.ts` (`v3.0.37`).
- **Fiche pilote (`feat/pilot-profile` vers `dev`)** : table `pilot_profiles` (migration `0148`), API `/api/pilots` isolée par communauté et sans `lmu_name`, page « Stand paddock » (`/#profil`, 2 colonnes, `1100 px`), noms soulignés cliquables et pré-cochage des catégories/voitures préférées sur les nouvelles inscriptions endurance.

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
