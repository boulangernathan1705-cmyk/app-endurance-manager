# Feuille de route Endurance Manager

Direction validée par Nathan (17 décembre 2026) : **phase de consolidation**. Le site dispose déjà des fonctionnalités cœur pour plusieurs communautés ; la priorité est la qualité, la fiabilité et la performance avant d'ouvrir de nouvelles pages.

## Ordre d'exécution retenu

### 1. Clôturer les derniers réglages du calendrier *(en cours)*
- Finaliser les derniers ajustements en cours (`v3.0.13`, PR #1130 et réglages associés sur PC et téléphone).
- **Geler les évolutions du calendrier** une fois stabilisé : n'intervenir ensuite que sur des anomalies avérées.
- Vérifier l'accès testeur `dev`/`dev2` (Nioah) et arbitrer les deux PR plugin ouvertes (#1033, #1052).

### 2. Finir les dernières optimisations du site *(priorité immédiate suivante)*
- Poursuivre la consolidation technique à coût Cloudflare constant (voir [OPTIMISATION.md](OPTIMISATION.md) et [REQUEST_USAGE.md](REQUEST_USAGE.md)).
- Réduire progressivement la dette CSS (abaisser les plafonds de `tests/design-token-guard.test.ts`, alléger `styles/ux-refresh.css` à rendu constant vérifié via `scripts/css-compare.ts`, résorber les écarts connus de `DESIGN.md`).
- Mutualiser les composants et réduire les duplications JS/CSS, harmoniser les breakpoints (`760 / 761 px`) et améliorer les performances mobiles.
- Mesurer les gains réels en production (Workers Observability `request_usage`, D1 Insights, mobile réel) avant de lancer des micro-optimisations supplémentaires.

### 3. Pages communautaires facultatives : accueil TDZ, partenaires et boutique *(après la fin des optimisations)*
- Concevoir un système **facultatif et réutilisable** par communauté (sans développer un site distinct par communauté ni multiplier les exceptions techniques).
- **Pilote TDZ** :
  - **Page d'accueil TDZ** : reprendre les repères graphiques d'Endurance Manager, présenter la communauté aux nouveaux arrivants, conserver la photo de la Praline tout au long de la page (éventuellement réduite après sa présentation).
  - **Page partenaires**.
  - **Page boutique** (lien et intégration dans la continuité de l'approche B validée précédemment).
- Maquettes HTML représentatives **PC et téléphone** obligatoires et validées par Nathan avant développement.

### 4. Chantiers produit en suivi continu
- **Page d’un event endurance** (9 choix de Nathan, 22 décembre) : lot 1 (cartes de pilote, « Inscrit dans LMU ») puis lot 2 (inscription à plusieurs catégories, absences). Voir [DECISIONS.md](DECISIONS.md).
- **Organisation des équipages** : recueillir les retours des responsables en conditions réelles, simplifier les frictions restantes (éviter les boutons redondants, couvrir les scénarios multi-départs / multi-catégories), sans relancer de refonte totale.
- **Automatisation des courses** :
  - *iRacing* : fiabiliser les sources secondaires (`IRACING_SECONDARY_SOURCES=on`), les horaires manquants, la déduplication et le suivi des erreurs.
  - *Le Mans Ultimate* : étudier les sources officielles et autorisées en lecture seule (faible fréquence : max 1 fois/jour, 2 le mardi à 7 h et 19 h heure de Paris ; sans RaceOS via Steam, sans scraping agressif ni exposition d'identifiants).
- **Intégration Discord** :
  - Auditer et réduire l'encombrement des messages générés sans perte d'information ni spam (comparer formats classiques, embeds, messages actualisés avant de choisir).
  - Lever les deux dernières fragilités documentées dans [DISCORD_BOT_AUDIT_2026-10-31.md](DISCORD_BOT_AUDIT_2026-10-31.md).
- **Ouverture à de nouvelles communautés** : présenter le site indépendamment du plugin SimHub (qui reste facultatif), étudier si pertinent un lien vers une inscription externe (ex. SimGrid pour des courses solo).

## Ce que l'on ne fait PAS à court terme

- Pas de réécriture complète du site ni de changement d'architecture (Workers + D1 + ES modules sans framework). Exception décidée le 22 décembre 2026 : passage à TypeScript par petits lots, à comportement constant (voir [DECISIONS.md](DECISIONS.md)).
- Pas de refonte globale de la direction artistique ni d'application mobile native.
- Pas de transformation d'Endurance Manager en réseau social ni de remplacement de Discord.
- Pas de multiplication de modules secondaires sans besoin concret.
- Aucun nouvel abonnement ou service payant Cloudflare sans accord explicite de Nathan.
