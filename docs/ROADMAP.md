# Feuille de route Endurance Manager

Direction validée par Nathan (17 décembre 2026, confirmée les 24 et 26 décembre 2026) : **phase de consolidation**. Le site dispose déjà des fonctionnalités cœur pour plusieurs communautés et a livré en production `v3.0.14`–`v3.0.24` ; la priorité est la stabilité, la mesure terrain et la qualité avant d'ouvrir de nouvelles pages.

## Ordre d'exécution retenu

### 1. Stabiliser et publier les lots de consolidation D1–D9 *(en cours sur `dev`)*
- `v3.0.19`–`v3.0.24` : **livrées en production** (liens courts, apparence par communauté, notifications regroupées/panneau mobile, agenda, recherche de pilote, lancement plus rapide, modules par communauté).
- Lots de consolidation du 26 décembre 2026 (**D1–D9**) livrés sur `dev` (`#1290`–`#1297` + D9) : correctifs catalogue iRacing, barres d'action mobile, isolation inter-communautés, fiabilité modales/PWA/hors ligne, optimisation D1 + index `0138`, chargement/cache/veille mur, contrastes/clavier/traduction, bugs serveur fusion/avis/Solo, garde-fous CSS et documentation.
- Mise en production `dev → main` **uniquement après accord explicite de Nathan**, puis suivi des relevés réels **Cloudflare D1 Insights / Workers Observability** (`request_usage`) et vérification sur un vrai iPhone (`Administration > Discord`).
- Conserver PR `#1052` (modèle énergétique) en attente de validation terrain (`#1033` fermée).

### 2. Finir les dernières optimisations du site *(priorité immédiate suivante)*
- Poursuivre la consolidation technique à coût Cloudflare constant (voir [OPTIMISATION.md](OPTIMISATION.md) et [REQUEST_USAGE.md](REQUEST_USAGE.md)).
- Réduire progressivement la dette CSS : les plafonds de `tests/design-token-guard.test.ts` sont désormais resserrés exactement au réel (D9) ; reste notamment à résorber les **213 `!important`** cumulés des 3 feuilles mobiles (`mobile.css`, `mobile-density-v2.css`, `mobile-final.css`) et alléger `styles/ux-refresh.css` à rendu constant via `scripts/css-compare.ts`.
- Réduire progressivement la dette TypeScript `any` (en partant de `front/types.ts` et des écrans actifs, sous contrôle de `tests/ts-any-guard.test.ts`).
- Mutualiser les composants et découper au fil de l'eau les plus gros fichiers (`server/recap-discord.ts`, `front/app/time-attack-preview.ts`, `front/combos-page.ts`).

### 3. Pages communautaires facultatives : accueil TDZ, partenaires et boutique *(après la pause et les mesures)*
- Concevoir un système **facultatif et réutilisable** par communauté (sans développer un site distinct par communauté ni multiplier les exceptions techniques).
- **Pilote TDZ** :
  - **Page d'accueil TDZ** : reprendre les repères graphiques d'Endurance Manager, présenter la communauté aux nouveaux arrivants, conserver la photo de la Praline tout au long de la page (éventuellement réduite après sa présentation).
  - **Page partenaires**.
  - **Page boutique** (lien et intégration dans la continuité de l'approche B validée précédemment).
- Maquettes HTML représentatives **PC et téléphone** obligatoires et validées par Nathan avant développement.

### 4. Chantiers produit en suivi continu
- **Organisation des équipages** : recueillir les retours des responsables sur la nouvelle vue en cartes à glisser (`v3.0.16`) et la fiche d'une course (`v3.0.17`).
- **Automatisation des courses** :
  - *iRacing* : fiabiliser les sources secondaires (`IRACING_SECONDARY_SOURCES=on`), les horaires manquants, la déduplication et le suivi des erreurs.
  - *Le Mans Ultimate* : suivre la synchro automatique (mardi et jeudi à 20 h heure de Paris) et la détection des conflits/fusions depuis l'Espace gestionnaire.
- **Intégration Discord** :
  - Auditer et réduire l'encombrement des messages générés sans perte d'information ni spam (comparer formats classiques, embeds, messages actualisés avant de choisir).
  - Lever les deux dernières fragilités documentées dans [DISCORD_BOT_AUDIT_2026-10-31.md](DISCORD_BOT_AUDIT_2026-10-31.md).
- **Ouverture à de nouvelles communautés** : présenter le site indépendamment du plugin SimHub (qui reste facultatif), étudier si pertinent un lien vers une inscription externe (ex. SimGrid pour des courses solo).

## Ce que l'on ne fait PAS à court terme

- Pas de réécriture complète du site ni de changement d'architecture (Workers + D1 + ES modules sans framework). La conversion TypeScript par petits lots est terminée (voir [LANGUAGES.md](LANGUAGES.md)).
- Pas de refonte globale de la direction artistique ni d'application mobile native.
- Pas de transformation d'Endurance Manager en réseau social ni de remplacement de Discord.
- Pas de multiplication de modules secondaires sans besoin concret.
- Aucun nouvel abonnement ou service payant Cloudflare sans accord explicite de Nathan.
