# Vérifications avant la publication du lot d’optimisation

Ce suivi reprend les points de l’audit du 25 novembre 2026. La référence de production est le commit `0f9051c`. Les mesures locales et les vérifications sur dev portent sur le lot de consolidation.

| Point de l’audit | État et preuve attendue |
| --- | --- |
| 1–2. Objectifs et référence | Les comparaisons portent sur les contrats, la géométrie, les requêtes et les dépendances. La longueur des fichiers reste un indicateur pour repérer les responsabilités mélangées. |
| 3. CSS | La charte, les feuilles de navigation et les pages ont été regroupées par rôle. Le découpage a conservé la cascade. Les surcharges historiques qui participent au rendu demandent une preuve d’équivalence avant suppression. Contrôler sur dev les fiches Endurance validées, les petits écrans et les variantes de communauté. |
| 4. Administration | Configuration et aperçus Discord, supervision de plateforme, diagnostic par communauté et recadrage ont leurs propres modules. Les vues Membres, Rôles, Modules et Apparence restent coordonnées par le panneau. |
| 5. Bot Discord | Les lectures des récapitulatifs, leur publication et les rappels sur le site sont séparés. Les opérations sur les vocaux et les fils restent couvertes par des tests avec Discord simulé. Les budgets, les mentions et la planification restent des invariants. |
| 6. Serveur | Lecture des courses, report des départs et connexion Discord sont isolés. Les contrats des routes, le cloisonnement des inscriptions et le retour OAuth sont contrôlés par les tests existants. |
| 7. Frontend | Les requêtes de courses et le cache sont mutualisés. La séparation des champs de formulaire a retiré les cycles identifiés. Les préférences de coéquipiers et le commentaire ont leur propre module commun au formulaire et au créateur d’équipage. Le répartiteur d’actions et le parcours d’inscription restent des points d’entrée de coordination. |
| 8. Cloudflare et D1 | Les trois requêtes du relevé ont été traitées. Comparer les résultats avant/après, les plans et les métriques par exécution. En production, comparer aussi les lignes lues, les écritures, les erreurs et la fréquence sur deux périodes de trafic comparable. |
| 9. Caches et actualisations | Le cache des courses est contextualisé et les réponses conditionnelles sont testées. Le site détecte le changement de version via `/front/version.json`. Cloudflare revalide ses ressources statiques par défaut. Vérifier aussi le comportement d’un onglet ouvert pendant un déploiement, dont un formulaire en cours. |
| 10. Muret et télémétrie | Le rendu se suspend à vide, la carte évite les écritures redondantes et les onglets gardent le focus. Il reste à relever le comportement pendant une vraie session SimHub et à confirmer le branchement du relais sur son compte Cloudflare. |
| 11. Fiches combo | Les calculs de rythme et de pneus sont séparés du rendu. Le résumé par condition réutilise l’agrégat des pneus et évite une requête D1. Les tests couvrent le contrat du plugin et les anciennes télémétries. Voir le relevé ci-dessous. |
| 12. Documentation | [Architecture](ARCHITECTURE.md), [charte](DESIGN_SYSTEM.md), [permissions](DISCORD_ROLES.md) et [usage des requêtes](REQUEST_USAGE.md) indiquent où commencer et quels tests lancer. Les économies de tokens restent à mesurer sur une tâche réelle. |
| 13. Qualité | Les contrôles existants couvrent le build, les parcours et les références visuelles. Le graphe des imports statiques est désormais vérifié. L’inventaire tient compte des logos et émojis construits dynamiquement et des captures Playwright. Chaque ressource signalée par l’audit automatique doit être vérifiée sur ses usages dynamiques avant une éventuelle suppression. |
| 14. Régressions et cloisonnement | Rejouer les parcours pilote et administrateur de plusieurs communautés. Les tests du dépôt couvrent les permissions des courses partagées, les écritures concurrentes et le report des inscriptions. Le chantier de protections GitHub est suivi dans l’audit sécurité. |
| 15–17. Branches, validation et publication | Garder des branches et contrôles par sujet. Vérifier ensemble les lots et la version réellement servie sur dev et dev2. Relever les différences d’apparence dues aux PR visuelles validées séparément. La publication en une seule fois sur main demande le feu vert de Nathan. |

## Vérifications sur la version intégrée

- Inscription, modification, changement de communauté, course officielle partagée, course sans horaire, puis ajout ou retrait d’un départ.
- Cycle de connexion Discord, diagnostic administrateur et supervision de plateforme avec fixtures. Le bot réel reste désactivé sur dev.
- Fiches LMU et iRacing sur téléphone et ordinateur, puis ouverture d’une page conservée pendant un changement de version.
- Muret sur une vraie session SimHub, avec rafraîchissement, changement d’onglet et reconnexion. La documentation du relais indique une branche de production à confirmer dans Cloudflare avant toute intervention sur son code.
- Vérification du commit publié et mesure D1 après la mise en production. Les instructions SQLite locales ne mesurent pas les lignes lues facturées.

[Documentation Cloudflare sur la revalidation des ressources](https://developers.cloudflare.com/workers/static-assets/headers/) et [le décalage entre versions](https://developers.cloudflare.com/workers/versions-and-deployments/version-skew/).

## Relevé D1 des fiches combo

D1 Insights, du 19 au 26 novembre 2026 à 12 h, heure de Paris. Les requêtes impliquant une table `combo_*` ont totalisé environ 20 623 lignes lues et 431 écrites sur dev. Quelques requêtes identifiées en production représentent deux lignes lues et aucune écrite sur cette période. La requête retirée du résumé représente 2 995 lignes lues pour 73 exécutions sur dev. Ces compteurs sont des estimations historiques. Le prochain relevé doit comparer les lignes lues par ouverture de fiche avec un jeu de sessions comparable. La conservation des télémétries est inchangée.

## Consolidation du site — audit du 7 décembre 2026

Référence de l'audit : main `e95a67cd`. Les mesures connectées ont été faites en local avec des données de démonstration ; les métriques Cloudflare et le direct réel restent à mesurer. Vérifier les constats sur dev avant chaque lot.

Ordre validé : corrections prioritaires (CLS, poids des logos de catégories, Time Attack, clavier Équipages), consolidation du socle graphique existant, optimisation ciblée des ressources et appels réseau, harmonisation page par page, résorption progressive des couches CSS, puis validation comparative complète.

- P1-01 : la première vue ne doit plus afficher le pied de page au milieu de l'écran pendant le chargement. Le correctif de ce lot traite le clignotement du pied de page sur LMU/iRacing/Events. Mesurer ensuite les autres déplacements (dont la barre de compte et l'administration) avant de déclarer le CLS résolu. Objectif : CLS ≤ 0,1 sur les scénarios mesurés à froid, sans dégrader le rendu final. 
- P1-02 : réexporter les logos existants en petites variantes nettes (sans changer leur identité ni les usages grand format), vérifier les octets et les dimensions avant/après.
- P1-03 et P1-04 : tenir compte des PR Équipages #989 et Time Attack #945/#1005 avant tout changement des mêmes fichiers. Vérifier notamment que le repli du logo ne dépend pas d'une URL Discord obsolète et que l'identité TDZ reste conforme à la charte.
- La charte existante, ses exceptions validées et ses tokens restent les références. Les largeurs suivent la fonction de la page : ne pas imposer une limite unique aux écrans de données. Les changements visibles importants sont proposés et validés séparément. Ne pas supprimer du CSS sur la seule base de sa couverture à froid.
- Cache long seulement après versionnement cohérent des assets et tests de changement de version ; préserver le cloisonnement des caches et la fraîcheur des données. Optimiser la traduction sans décider de sa suppression.
- Conserver le mur équipage et les contrats plugin/relais ; mesurer le direct en conditions réelles. Toute suppression de l'ancien mur dépend d'une vérification de ses usages et d'une décision distincte.
- Comparer les résultats à données, résolutions, réseau et moteur identiques (trois passages froid/chaud minimum, CLS, LCP, INP si interaction réelle, poids et appels, plus les tests de non-régression). Les gains D1/Workers sont à vérifier sur des fenêtres de trafic comparables, pas à supposer à partir de la seule réduction du nombre d'appels.

Les lots restent indépendants, sur branches dédiées avec PR vers dev, et aucune publication main sans validation explicite.

### Notifications : retours sur l'onglet

La cloche conserve sa lecture initiale et son actualisation toutes les 60 s lorsque l'onglet est visible et actif. Un retour sur l'onglet ou une sortie d'inactivité ne relance pas une lecture si la dernière réponse réussie date de moins de 20 s (même seuil que les courses). Après une erreur, une première lecture manquante ou un retour avec données anciennes, la lecture reste possible immédiatement. Aucun changement de marquage lu, d'accès, de données ni de fréquence périodique ; aucun nouveau service Cloudflare. Le gain dépend du nombre de retours rapides sur la page, à mesurer.


### Traductions : chargement conditionnel du dictionnaire complémentaire

Le module `front/i18n-content.ts` ne traduit et n'observe le DOM qu'en anglais. Il n'est plus demandé systématiquement par le HTML : le socle le charge dynamiquement lorsque la locale sélectionnée est `en`. La normalisation française, les dates, le sélecteur et toutes les traductions existantes sont conservés. Une ouverture à froid en français évite le transfert de ce fichier et son initialisation ; aucun service ou calcul serveur ajouté. Mesurer les octets compressés réellement économisés et vérifier le rendu anglais, y compris les mutations du DOM et le changement de langue avec rechargement. Les tests de traduction restent inchangés hors contrat de chargement.

### CSS : isolation des styles d'administration

Le fichier `styles/admin.css` (environ 23 000 caractères source) est publié dans `page-admin.css` au lieu du bundle commun. Seules les pages qui le déclarent explicitement (`members.html`, `charte.html`) le chargent ; les autres conservent une feuille commune plus légère. Aucune règle CSS supprimée, aucune dépendance ou transformation Cloudflare ajoutée. Le mécanisme PAGE_ONLY existant charge les styles spécifiques après le bundle commun : vérifier en CI les effets de cascade sur l'administration et la charte, sans modifier les références visuelles. Une requête statique supplémentaire uniquement sur ces deux pages, et aucune requête API ou D1 supplémentaire. Mesurer le poids compressé et les temps de chargement.

### Cache : premier lot CSS identifié par son contenu

Le build publie le CSS commun avec une empreinte SHA-256 de ses octets compilés, et conserve `/app.css` comme alias sans cache prolongé. Les pages hors muret utilisent le fichier identifié par son contenu, avec un cache navigateur de 30 jours (`immutable`) limité à `/assets/css/`. Une nouvelle feuille donne un nouveau nom ; une modification sans impact CSS conserve le même nom. Les deux pages du mur conservent leurs liens habituels. En cas d'échec de chargement pendant une publication, le script de compatibilité déjà présent réessaie une seule fois l'alias stable. Aucun cache prolongé pour HTML, API ou sessions. Le garde-fou de build vérifie que le dossier ne contient que le fichier attendu et que les octets sont identiques à l'alias. Tester aussi le passage entre versions, l'en-tête effectif sur dev et les octets transférés à chaud ; le secours nécessite JavaScript, et la conservation des anciens fichiers entre déploiements n'est pas assurée. Aucun nouveau produit Cloudflare ni réglage de compte.

### JavaScript : un script par page

`scripts/bundle.ts` regroupe et réduit avec esbuild (version fixée) les modules de chaque page, dans des fichiers `/assets/js/<nom>-<empreinte>.js` gardés 30 jours par le navigateur. Les parties communes à plusieurs pages restent partagées, et un `import()` reste chargé à la demande. Mesuré le 23 décembre 2026 sur la page LMU : 95 fichiers et 325 Ko compressés (gzip) avant, 24 fichiers et 210 Ko après ; à la deuxième ouverture, 111 requêtes avant et 18 après (site local, `scripts/benchmark-browser.ts`).

- Nouvelle version en ligne : un script demandé qui n'existe plus recharge la page une seule fois (`front/lazy-load.ts`, `front/compat.ts`).
- Les modules un par un (`/front/*.mjs`, `/shared/*.mjs`, `/app.js`…) ne sont plus publiés : la v3.0.16 les gardait pour les pages ouvertes avant elle. Restent `front/compat.js`, `front/game-context.js` et `front/version.json`.
- `LOCAL_HTTP=1` (tests du navigateur) : l'adresse des modules que les tests importent renvoie au module de la page. L'audit refuse ce build ailleurs.

### CSS : une seule adresse pour la feuille commune, et les styles morts retirés

Toutes les pages, y compris les murs et les pages d'information, chargent la même feuille `/assets/css/app-<empreinte>.css` : venir du site ne la télécharge plus une seconde fois (89 Ko compressés en gzip). Les feuilles propres à une page (`/assets/css/page-<nom>-<empreinte>.css`) sont gardées 30 jours elles aussi. Les adresses sans empreinte (`/app.css`, `/page-<nom>.css`) restent publiées pour le secours de `front/compat.ts` et les pages déjà ouvertes.

Le 23 décembre 2026, les styles qui ne pouvaient plus servir ont été retirés des sources : 67 classes qu'aucun code n'écrit, et 114 déclarations toujours remplacées plus loin par le même sélecteur dans le même contexte. `scripts/css-compare.ts` : aucune différence sur 20 pages, en 1366, 820 et 390 pixels. `app.css` passe de 91,9 à 89,0 Ko compressés : presque tout le reste sert vraiment. Découper la feuille par page ferait télécharger plus à qui passe de l'accueil à LMU : ne pas le faire sans mesure contraire.

### Navigation mobile : éviter la reconstruction à l’identique

La barre inférieure observe toujours les modifications de navigation et de contenu. Elle compare désormais le HTML source de ses onglets avant de remplacer le DOM : un rafraîchissement sans changement de libellé, destination, état actif, compteur ou permission conserve les liens et leur focus. Les changements réels et la disparition/réapparition de la barre restent traités, y compris les traductions. Aucun appel réseau supplémentaire ; le gain de mutations DOM reste à mesurer. Le test de compatibilité couvre un rafraîchissement, le changement de permissions, la navigation et la suppression/recréation de la barre.


## Clôture du lot du 7 décembre 2026 — contrôle avant publication

Les consolidations 17 à 20 sont fusionnées et ont chacune passé les contrôles qualité, navigateurs et visuels de la CI. Le déploiement Cloudflare de `endurance-manager-dev` du 7 décembre à 22 h 35 (Paris), version 974, est confirmé par le build réussi du commit `abe147912bd40387c49057f62cf84735fd5886f6`. Les consolidations 21 et 22 restent soumises à leurs contrôles et à la fusion avant le contrôle intégré final.

| PR | Économie structurelle vérifiable | Limite |
| --- | --- | --- |
| #1026 | Une lecture de chronos actifs pour plusieurs simulateurs ; aucune sans défi. Recherche historique de simulateur limitée à deux identifiants. | Les lignes de chronos restent nécessaires. |
| #1027 | Pas de lecture des noms de créateurs invisibles ; métadonnées des communautés officielles limitées aux entrées affichées. | Mesurer la latence lorsque la lecture de créateur reste nécessaire. |
| #1028 | Une seule jointure communautés/appartenances pour la session et une seule énumération pour les deux listes. | Les permissions sont toujours relues. |
| #1029 | Pas de COUNT SQL si la liste des notifications contient moins de 30 éléments. | Comptage complet si la page est pleine. |
| #1030 | Pseudonyme déjà résolu et une seule lecture des réglages de stream dans la session. | Les écritures gardent leurs propres contrôles. |
| #1031 | Horloges d'invalidation limitées au périmètre de la liste ; expiration stream conservée. | Nouvelle version d'ETag : une première réponse 200 après publication. |

Aucun nouvel index, migration, service Cloudflare, cache d'autorisation ou changement de cadence dans ces six PR. La migration additive 0115 du World Record appartient au lot fonctionnel précédent ; elle est incluse dans la publication habituelle des migrations, sans copie des données de dev vers prod.

### Relevé exploratoire D1

Lecture de D1 Insights le 7 décembre, base `endurance-manager-dev`, sur deux fenêtres de 21 heures (UTC) :

| Fenêtre | Requêtes | Lignes lues | Lignes écrites |
| --- | ---: | ---: | ---: |
| 6 décembre, 00 h–21 h | 375 | 730 | 154 |
| 7 décembre, 00 h–21 h | 2 019 | 12 767 | 13 |

Les fenêtres ont la même durée mais pas le même trafic, ni le même code sur toute leur durée ; le dernier déploiement vérifié est postérieur à la deuxième fenêtre. Elles ne constituent donc pas une mesure de gain ou de régression. Aucun pourcentage global ni coût économisé ne peut en être déduit. Comparer les journaux `request_usage` à route, statut, profil, volume de données et version équivalents, puis mesurer sur une période représentative. Garder les réglages de journalisation actuels.

### Portes de sortie

- Vérifier les PR #1030 et #1031 puis le commit intégré : `check`, quatre moteurs/profils navigateur et références visuelles, sans régénérer les captures pour masquer une régression.
- Confirmer par Workers Builds le commit effectivement déployé sur dev, commun à dev et dev2 ; tester les deux communautés avec un compte autorisé, puis vérifier les restrictions avec un compte non autorisé dans les scénarios de test.
- Comparer à données et réseau identiques les temps de chargement, CLS, LCP, requêtes et octets à froid et à chaud (trois passages minimum), ainsi que les mesures D1 par exécution. Ne pas annoncer de gain non mesuré.
- Vérifier le calendrier mois/semaine/liste, inscriptions, équipages, fiches mémo, notifications, World Record et attribution TDZ en lecture/édition/archive. Tester une session SimHub réelle et le retour d'un onglet pendant un déploiement.
- Examiner le diff complet dev/main (y compris les changements des autres chantiers), les migrations et le changelog. Ne pas supposer que la publication ne contient que les optimisations.
- Publier par PR dev vers main seulement après accord explicite de Nathan ; vérifier ensuite le build de production et les métriques. Aucune modification du relais ou du plugin dans ce lot.

Stopper les micro-optimisations spéculatives : les éventuelles nouvelles PR de code doivent répondre à un écart observé dans cette validation. Les contrôles réels non réalisés restent ouverts.


### Benchmark comparatif contrôlé

`scripts/benchmark-browser.ts <main/public> <dev/public>` compare les deux builds locaux dans Chromium, sur les profils bureau et Pixel 7. Trois itérations alternées par profil et version, 12 courses fictives et 24 inscriptions par course, même heure fixe et réponses API simulées avec 80 ms de délai. Une première navigation puis un rechargement dans le même contexte ; cache HTTP statique modélisé (CSS identifié par contenu et photos, autres ressources revalidées), aucune compression HTTP. Mesure des octets de corps effectivement servis, requêtes HTTP/API/session, temps jusqu'au calendrier et au compte visibles, LCP, somme des décalages de mise en page sans interaction et tâches longues observées pendant le chargement. Mesure séparée des mutations DOM et de la durée lors d'une actualisation identique. Les résultats bruts sont conservés en artefact GitHub ; ne pas assimiler cette somme des décalages à un CLS terrain ni cette mesure de rafraîchissement à l'INP.

Le workflow **Controlled performance benchmark** utilise la référence main du 4 décembre `e95a67cd7033f2dc3f8cbc36447e3b256ca4ef2c`. Il tourne sur les PR modifiant le benchmark et peut ensuite être lancé manuellement ; aucune exécution périodique ni nouveau service Cloudflare. Pas de données réelles, de secrets ni de modification des protections de dev. Les résultats ne mesurent pas la latence D1, le CDN réel, le réseau d'un pilote ou la consommation CPU de production. Le mode privé de dev force notamment `private, no-store` et vérifie l'identité avant les ressources : ne pas désactiver cette protection pour comparer les performances. Compléter le benchmark par des tests autorisés sur les deux communautés et les métriques serveur existantes.


## Clôture des optimisations — décembre 2026

La référence de cette dernière série est la publication main `f517609a71117822f44b062ce2664024cc343ed8` (#1035). Les PR #1036–1041 couvrent la navigation et le calendrier, la conservation des vues sans édition, les actualisations tardives, les associations stream/équipage et les lectures du récapitulatif Discord. Le benchmark compare une actualisation sans modification puis une modification contrôlée du nom d'une seule course, avec nombre de jours du calendrier et nœuds de navigation conservés, mutations et durée. Le workflow peut être lancé manuellement avec un autre commit de référence et se déclenche sur les changements du code de rendu ciblé de dev. Aucun trafic ou donnée de production ni nouveau service Cloudflare.

Critères de sortie : CI qualité et navigateurs sur l'ensemble intégré, aucune régression des parcours et références visuelles, benchmark du dev intégré contre cette référence (ne pas confondre résultats synthétiques et terrain), contrôle Workers/D1 avant publication. Pas de publication main sans accord explicite. Les résultats restent à renseigner après exécution. Les optimisations générales sont ensuite clôturées ; les nouvelles interventions devront répondre à une régression mesurée ou aux besoins des évolutions graphiques.

## Lot final de consolidation front-end et assets — 17 décembre 2026

Gains vérifiés sur le build Workers (`public/`), à rendu visuel constant et à coût Cloudflare constant (aucune dépendance ni nouveau service) :

- **Aide contextuelle à la demande** (`front/context-help.ts`) : suppression de l’import statique vers `context-help-content.ts` et `context-help-steps.ts`, chargés uniquement au clic sur `?` (**−41 Ko bruts** et 2 requêtes retirées sur toutes les pages).
- **Dictionnaire anglais conditionnel** (`front/i18n.ts`, `front/i18n-en.ts`) : extraction du dictionnaire `EN` / `HELP_TEXT` / `LEGAL_TEXT` / `PATTERNS` (**57,7 Ko**) chargé côté navigateur uniquement lorsque la locale sélectionnée est `en` (sans top-level `await`, pour préserver le graphe ES sous WebKit/Safari ; `ensureEnglishLoaded()` utilisé dans les tests unitaires). En français, `index.html` et `fiches-combo.html` passent de **~158 Ko à ~60 Ko bruts de JS initial (−61 %)**.
- **Formulaires organisateur à la demande** (`front/app/actions.ts`, `front/app/router.ts`) : chargement dynamique de `event-form.ts`, `plan-event-form.ts`, `stream-form.ts` et `rally-form.ts` uniquement lors de l’ouverture ou soumission d’un formulaire. Sur `/lmu/`, `/iracing/` et `/events/`, le JS préchargé passe de **1 036 Ko / 81 `modulepreload`** à **867 Ko / 72 `modulepreload`** (**−169 Ko bruts, −9 requêtes HTTP**).
- **Minification CSS sûre au build, isolation et cache polices** (`scripts/build.ts`, `scripts/audit-codebase.ts`) :
  - Minification sûre des feuilles compilées (préservation des chaînes, `url()`, `calc()`, sélecteurs et marqueurs de feuilles) : `app.css` passe de **680,6 Ko à 569,0 Ko bruts (−111,6 Ko)** et de **125,6 Ko à 92,5 Ko gzip (−26,4 %)**.
  - Isolation de `styles/community-request.css` dans `page-community-request.css` (`PAGE_ONLY`).
  - Cache `public, max-age=2592000, immutable` sur `/images/fonts/*` (10 polices `.woff2`, 188,7 Ko).
- **Logos événements optimisés sans changement d’URL** (`images/event-access/*.png`, hors `gridfest-*.png`) : optimisation PNG palette 8 bits en place sur les 14 logos `open-*`, `safe-*`, `training-*`, `endurance-*` (PSNR composité 35,2–38,8 dB), passant de **1 239,6 Ko à 293,8 Ko (−945,9 Ko, −76 %)**.

Limites : tests navigateur, comparaisons visuelles et benchmark comparatif exécutés via la CI GitHub ; relevés terrain Cloudflare (`event=request_usage`, D1 Insights) et test sur téléphone physique à confirmer après déploiement `dev` puis publication autorisée.
