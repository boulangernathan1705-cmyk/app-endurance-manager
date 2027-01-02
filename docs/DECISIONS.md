# Décisions et invariants produit

Répertoire concis des choix validés et des orientations en cours ; les règles détaillées restent dans leurs documents d'origine. Chaque nouvelle entrée précise la date, le contexte, la décision, les modules concernés, le statut et la référence PR/commit si elle existe. Conserver l'historique lorsqu'une décision en remplace une autre.

**Statuts explicites :** `Proposé` · `À approfondir` · `Validé` · `En développement` · `En test` · `Fusionné` · `En production` · `Abandonné` · `Remplacé`. Ne jamais présenter une proposition ou une piste comme livrée.

## Organisation (26 novembre 2026)

- Plusieurs IA peuvent aider le même projet, au choix de Nathan. Une documentation commune sur GitHub, sans dialogue automatique entre IA ni outil d'orchestration.
- Nathan exprime les besoins en français, échange par itérations, valide les choix et teste le résultat ; l'agent assume la réalisation technique. Maquettes ou propositions avant un changement important, en particulier graphique.
- Site : validation sur dev avant publication ; accord explicite pour la production. Le plugin suit son propre processus de release. Voir [AI_WORKFLOW.md](AI_WORKFLOW.md) et [DEPLOYMENT.md](../DEPLOYMENT.md).

## Invariants existants (références)

- Communautés distinctes : permissions vérifiées côté serveur, rôles Discord et séparation des données. Les modules optionnels restent soumis aux réglages et droits de la communauté ; une fiche mémo désactivée ne doit pas apparaître aux pilotes. Voir [README](../README.md) et [DISCORD_ROLES.md](DISCORD_ROLES.md).
- LMU et iRacing : préserver les spécificités de chaque simulateur, les inscriptions et les équipages existants. Voir [MULTI_GAME.md](MULTI_GAME.md) et [IRACING_SYNC.md](IRACING_SYNC.md).
- Interface : simplicité, textes courts, cohérence avec la charte ; conserver l'identité de la communauté et distinguer les simulateurs et les types d'événements. Vérifier mobile et ordinateur. Voir [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md).
- Site, plugin et relais : préserver leurs contrats partagés ; le relais est déployé à part du site et le plugin a son propre dépôt. Le plugin SimHub reste facultatif pour utiliser le site communautaire. Voir [ARCHITECTURE.md](ARCHITECTURE.md) et [DEPLOYMENT.md](../DEPLOYMENT.md).

Ne pas inventer de comportement à partir de ce résumé : pour les détails d'un module, consulter sa documentation et le code actuel.

## Page de profil pilote · 1er janvier 2027 · abandonnée

Nathan n’en veut pas : page, noms soulignés, pré-cochage et table `pilot_profiles` (#1374) retirés de `dev` avant toute mise en production. Ne pas la reproposer telle quelle.

## Bouton « Inscrire dans LMU » · 1er janvier 2027 (midi)

Nathan remplace la case et l’aide à l’inscription (D8) par un petit bouton à droite du nom, sur la carte et dans la fenêtre de l’équipage. Il dit quoi faire dans le jeu : « Inscrire dans LMU », « Vérifier dans LMU » après un changement, puis « ✓ Inscrit », qu’un appui retire. Un nom long le fait passer dessous. Les noms LMU se copient dans le menu ⋯. Droits, confirmation à un pilote, « Annuler » et notification : inchangés.

## Commande d’inscription en jeu · 1er janvier 2027 · remplacée

À la demande de Nathan, une seule case « Inscrit dans LMU » ou « Inscrit dans iRacing » se trouve sous le nom de l’équipage dans le tableau, la fenêtre de course et l’aide à l’inscription. Elle reste au même endroit pour confirmer, revérifier ou retirer le statut. Plus de doublon dans le menu ou en bas de carte. L’exception à un pilote conserve sa confirmation supplémentaire au même emplacement. Ces choix remplacent les dispositions correspondantes de D2 du 31 décembre et de D08 et D09 de l’audit concernant l’emplacement des commandes.

Seul le droit « Équipages » de la communauté de l’équipage autorise la commande, en lecture de la liste comme en écriture. Être propriétaire de l’équipage suffit toujours pour la gestion de sa composition, mais ne donne pas ce droit. Les pilotes conservent le statut en lecture seule. La case atteste d’une inscription manuelle dans le simulateur.

## Audit des inscriptions du 1er janvier 2027

Nathan a validé les dix corrections. Elles remplacent les points correspondants de M1, D2, D4, D6 et D8 ci-dessous.

- **Nom LMU (D01, D02, D05 à D07)**. Le pilote peut reprendre son pseudo Discord et vérifier la valeur avant de l’enregistrer. Une ancienne fermeture ne renseigne aucun nom. La demande concerne une endurance LMU rejointe à venir. Le report reste propre au compte et à la session, distinct des alertes facultatives. La suppression passe par une confirmation dans le compte. Le résumé Discord contient uniquement les pseudos. La copie du nom LMU reste réservée aux responsables dans l’aide à l’inscription.
- **Confirmation (D03, D04, D08, D10)**. Le responsable inscrit manuellement l’équipage dans le jeu, puis confirme dans EM. Le serveur vérifie la version et le nombre de pilotes. Deux pilotes suffisent même sans couverture complète. À un pilote, une confirmation explicite est requise dans le menu. À zéro, seul le retrait est possible. Le retrait reste silencieux. Après un changement de pilotes par un responsable, de voiture, de catégorie ou de départ, le statut devient « À revérifier ». Un transfert touche les deux équipages confirmés. Un renommage conserve le statut. Un départ volontaire le retire.
- **Fenêtres (D03, D09)**. Conserver la photo de course, la diagonale du simulateur et les couleurs de la communauté. Afficher la course, l’horaire et le nombre restant. Attendre la réponse avant de changer de fiche, conserver le même équipage en cas de refus et signaler les erreurs de copie.

## Parcours des gestionnaires d’équipages et suivi des pilotes (31 décembre 2026 – 1er janvier 2027)

Statut : `En production` (`v3.0.38`, PR `#1377`), complété sur `dev` par `#1379`.

- **D1 (fusionné sur `dev`, PR #1363)** : passer `gameEntered` à `true` envoie aussitôt la notification `crew_entered` (« Ton équipage … est inscrit dans LMU / iRacing ») aux pilotes de l’équipage sauf l’auteur ; retirer la coche ne renvoie rien. Les alertes MP Discord et téléphone la relaient automatiquement si le pilote les a allumées.
- **D2 (fusionné sur `dev`, PR #1364)** : deux coches de préparation sur les cartes `#equipages` (**Voiture** et **Inscrit dans LMU / iRacing**, **sans coche Couverture**), suppression du doublon `✓ Inscrit` en haut à droite, bouton de validation directe dès **2 pilotes** (sans exiger la couverture), et message de confirmation avec **Annuler**.
- **D3 (fusionné sur `dev`, PR #1365)** : distinguer **Équipage prêt** (orange) et **Inscrit LMU / iRacing** (vert) dans **Mes courses**, ajouter la ligne **Inscription LMU / iRacing** (`Confirmée` / `En attente du responsable`), et promouvoir `Marquer « Inscrit dans LMU / iRacing »` en action principale de la fenêtre d’équipage tant que l’équipage n’est pas inscrit.
- **D4 (fusionné sur `dev`, PR #1366)** : afficher une fenêtre discrète une seule fois lors de la prochaine connexion aux pilotes n’ayant aucune alerte externe active (**Plus tard**, **Ne plus me le demander**, ou activation immédiate MP Discord / appareil), en gardant les alertes **éteintes par défaut**. Compléter l’Aide (`help.ts`, section Équipages pour admins et droit `crews`) et les aides contextuelles « ? ».
- **D5 (fusionné sur `dev`, PR #1367)** : pendant la composition sur `#equipages` (`composing: true`), différer `crew_added` de 2 minutes (`readyAt`) pour fusionner le renommage et le choix de voiture dans une seule notification finale, publier immédiatement au passage `gameEntered = true`, et annuler sans bruit si l’équipage ou l’ajout est retiré entre-temps.
- **M1 · Option B (fusionné sur `dev`, PR #1368)** : chaque pilote peut enregistrer une fois son **nom LMU** (fenêtre unique et entrée **Nom dans LMU** dans le menu du compte) ; le nom Discord reste affiché partout sur le site et les cartes restent épurées. Le serveur ne renvoie `lmuName` qu’aux gestionnaires `crews` sur les courses LMU.
- **D6 · Option A (fusionné sur `dev`, PR #1369, affiné par `#1372`)** : entrée **Copier pour Discord** dans le menu `⋯` d’un équipage sur `#equipages` avec copie directe en un clic et confirmation en bas (nom, catégorie, course/horaire, voiture, **pseudos Discord uniquement — noms LMU exclus du résumé Discord**, et lien).
- **D8 · Option B (remplacé par `#1375`)** : le tiroir guidé ouvert par **Inscrire dans LMU / iRacing (N)** (PR `#1370`) est remplacé par le petit bouton direct à droite du nom et **Copier les noms LMU** dans le menu `⋯`.
- **D7 (refusé pour cette fois)** : bouton « J’ai vu, je suis prêt » côté pilote. Ne pas réaliser ; à reproposer seulement si un besoin concret réapparaît.
- **Invariants conservés** : alertes MP Discord et téléphone éteintes par défaut (24 décembre), enregistrement immédiat avec **Annuler** sur `#equipages` (23 décembre), aucun bot Discord réel sur `dev`.

## Audit technique : code, architecture, réseau et dette (31 décembre 2026)

Statut : `En test` (PR dédiées vers `dev`, publication `dev → main` uniquement après accord explicite de Nathan).

- **D1 (accepté)** : borner les lectures HTTP avant toute requête D1 (`discordMutationTarget`), sur `/api/me/alerts`, `/discord/interactions` et en flux sur `lmu-sync`.
- **D2 (accepté)** : index `registrations_community_user(community_id, user_id, created_at)` (`0142`) et borne `e.last_start` dans `streamCrews()`, verrouillé par `tests/read-budget.test.ts`.
- **D3 (accepté)** : étaler les 16 tâches de maintenance du Cron sur les 4 créneaux (`:07`, `:23`, `:37`, `:53`) et passer `cache.put` / `pluginAccess` dans `ctx.waitUntil`.
- **D4 (accepté)** : `ETag`/304 et métriques `request_usage` sur `/api/notifications`, `AbortSignal.timeout(10s)` dans `api-client.ts`, `token_hash` doux (`0143`) + `rateLimit` + `ETag`/304 sur l'agenda, `workers_dev: false` + `placement: smart` + `compatibility_date: 2026-12-31` dans `wrangler.prod.jsonc`.
- **D5 · Option b (accepté)** : réparer `tests/ts-any-guard.test.ts` (détection `@ts-*` avant retrait des commentaires et `any` génériques), mutualiser `esc()` dans `shared/html.ts`, mettre à jour la doc en `v3.0.35`, et **retirer l'ancien mur des stands** (`mur-des-stands.html`, `front/live-page.ts`, `styles/live.css`) avec redirection `301` vers `/mur.html`.
- **D6 (accepté)** : ne plus pré-charger automatiquement `archived` à l'accueil et regrouper `eventRows` multi-communautés dans `listPilotCalendar`.
- **D11 (accepté, affiné le 31 décembre)** : alerte sur le salon Discord staff (`SYNC_ALERT_CHANNEL_ID`, jamais sur `dev`) après deux échecs consécutifs de synchro iRacing ou LMU `auto`, **sans notification dans la cloche**.

## Attente par manche et partage de la semaine (31 décembre 2026)

- En complément de la PR #1346, le pilote voit ses places confirmées et son rang par manche. L'attente seule apparaît en orange. Seule une place confirmée donne au pilote accès au mot de passe commun. Le serveur applique cette règle. Gridfest garde ses messages privés.
- Le calendrier garde le partage de la semaine au second plan. Pendant la préparation d'un format, les actions sur l'image attendent le nouveau fichier. Si le rendu échoue, le dernier format disponible reste sélectionné.
- Modules concernés : inscriptions individuelles, calendrier, Mes courses, API événements et partage. Statut : `En test`.

## Cohérence entre pages Endurance et pages Event (31 décembre 2026)

- **D1 · Option A (Calque Endurance)** — _Remplace le choix du 30 décembre qui gardait le circuit d'une manche unique dans sa carte dessous._ Sur un Event à 1 manche, le circuit et les réglages montent en puces compactes dans l'en-tête et la carte du bas s'ouvre directement sur `Pilotes`. Sur 2 manches ou plus, chaque carte de manche passe en puces compactes sans photo de fond (zéro double photo). Les logos de catégories restent à 18 px et Gridfest conserve son affichage propre.
- **D2 · Option A (Carte sobre et menu unique)** — Le bloc d'inscription Event adopte le fond uni et la bordure fine `1 px` des départs Endurance ; le vert apparaît uniquement quand le pilote est inscrit. Le second menu `⋯` disparaît du bloc d'inscription ; `Inscrire un autre pilote` rejoint le menu `⋯` unique de l'en-tête pour les admins.
- **D3 · Circuits saisis en texte libre** — `artworkTrack` (`front/endurance-card.ts`) normalise aussi les noms libres (ex. `DAYTONA`, `Spa-Francorchamps`, `Sebring`, `Mount Panorama`, `Circuit de la Sarthe`) vers les photos locales existantes. Les IDs officiels gardent la priorité et les circuits inconnus conservent le fond par simulateur.
- **D4 · Bouton `Absent` sur les Events** — Laissé à côté de `M'inscrire` dans cette PR en attendant la confirmation explicite de Nathan (le libellé de la carte indiquait de le garder avec le conseil « ne rien changer », alors que la description proposait de le sortir au-dessus).
- **D5 · Option A (Pastilles inscrits par catégorie)** — Sur un Event multiclasse (`>= 2` catégories et `>= 1` inscrit), la ligne `Pilotes` affiche à droite des pastilles compactes `[logo] N` pour les pilotes confirmés de chaque catégorie (`front/app/solo.ts`, `styles/pages/weekly-calendar.css`).
- **D6 · Option A (Onglets multi-manches sur téléphone)** — Dès 2 manches, la version mobile (`<= 760 px`) affiche les onglets `.planning-tabs.solo-round-tabs` (nom court du circuit, nombre de pilotes, point cyan si inscrit) et une seule carte de manche à la fois ; sur ordinateur, les cartes restent côte à côte (`front/app/event-view.ts`, `front/app/actions.ts`, `front/types.ts`, `styles/pages/weekly-calendar.css`).
- **D7 · Option B (Mot de passe masqué dans le bloc vert `Inscrit`)** — Sur les Events `roundPage`, le mot de passe serveur quitte la case séparée pour s'intégrer en bas du bloc vert `.solo-entry-block.is-mine`, masqué par défaut (`••••••••`) avec les boutons `Afficher`/`Masquer` et `Copier`. Il n'est jamais écrit en clair dans le DOM initial ni exposé aux non-inscrits ; Gridfest conserve `Par MP Discord`.
- Modules : `front/app/solo.ts`, `front/app/event-view.ts`, `front/app/actions.ts`, `front/types.ts`, `front/endurance-card.ts`, `styles/pages/weekly-calendar.css`, `styles/pages/tdz-event-artwork.css`, `tests/share-card.test.ts`, `tests/solo-event-details.test.ts`, `tests/compat/solo-header.spec.ts`, `tests/compat/solo-rounds-entry.spec.ts`. Statut : `En test`.

## Drapeau devant les circuits (30 décembre 2026)

- Le drapeau du pays est devant le nom du circuit partout où il est affiché : calendrier, pages des courses, Time Attack,
  images à partager, affiche du jour. Dans les messages Discord, il remplace 📍 (Nathan). Pour les tracés, voir la section suivante.
- « Partout sur le site dès qu'une course n'a qu'une manche » (Nathan, 30 décembre) : là où le circuit n'est pas écrit (vue Mois, « Mes courses »,
  Équipages, courses à publier), le drapeau est devant le nom de la course. Plusieurs circuits : pas de drapeau unique.
- Aucun drapeau pour une surprise, un circuit à venir, un rallye ou un nom inconnu (Discord garde alors 📍).
- Captures vues, « Oui, site et Discord » (Nathan, 30 décembre). Module : `shared/circuit-flags.ts`. Statut : `En test`.

## Le même tracé de circuit partout (30 décembre 2026)

- « J'aime bien le nouveau tracé, on pourrait le mettre aussi sur les cartes endu et dans l'endu elle-même » (Nathan). Il remplace son choix du 29 décembre.
- Carte d'une endurance : tracé en bas à droite, à côté des départs et des pilotes ; masqué si les textes ont besoin de la place. Page d'une course : il remplace l'ancien plan (numéros de virages, flèche du nord), qui ne reste que pour les circuits pas encore dessinés.
- « De beaux angles arrondis en respectant le circuit exact » (Nathan) : chaque tracé est une courbe lissée, refaite depuis tous les points d'OpenStreetMap. L'écart avec la route reste dans l'épaisseur du trait.
- Sens du dessin et ligne d'arrivée : Nathan a choisi circuit par circuit (30 décembre). La ligne d'arrivée est en bas, à plat ; le dessin reste plus large quand cela rendait le circuit trop petit (COTA, Bathurst…) et à Spa. Un petit trait de la couleur d'accent la montre, aussi sur les images à partager. Position approchée : Suzuka, Montréal, Motegi, Lédenon.
- Modules : `shared/circuit-outlines.ts`, `front/app/solo-look.ts`, `front/app/week-view.ts`, `front/app/event-view.ts`, `styles/pages/endurance-cards.css`. Statut : `En production` (`v3.0.32`).

## Courses solo : la présentation d'Endurance Manager (30 décembre 2026)

- La présentation reste celle du 21 décembre : cartes du calendrier avec la photo coupée en biais, règles en tableau, fiche en bandeau puis chiffres.
- Sur grand écran, toutes les cartes restent à gauche et la course choisie est ouverte à droite ; ailleurs elle s'ouvre en page. La durée de la course ressort, la cadence des départs reste en petit (Nathan).
- Drapeau devant le nom du circuit et tracé à droite de la durée : on reconnaît vite le circuit (Nathan).
- **Abandonné** : le tableau « mur des stands » et la présentation façon RaceControl (affiches, plaques et pictos, `v3.0.28`). « On a perdu l'identité Endurance Manager » (Nathan). Ne pas reprendre le style d'un autre site.
- Endurances : elles ont aussi le tracé depuis le 30 décembre (section précédente).
- Gardé : la météo n'est jamais inventée. Quand LMU ne la donne pas, elle est absente au lieu de « Dégagé » (`server/lmu-parsers.ts`, `server/lmu-sync.ts`).
- Modules : `front/app/lmu-weekly-solo.ts`, `front/app/race-card.ts`, `front/app/solo-look.ts`, `styles/pages/lmu-weekly-solo.css`. Statut : `En production` (`v3.0.30`).

## Équipages – fiche événement (2 décembre 2026)

- Création depuis le départ, y compris sans pilote ; gestion et suppression accessibles au responsable depuis la fiche. Préserver la présentation existante PC/mobile.
- Inscription classique : rejoindre un équipage ouvert. Inscription par catégorie (plusieurs départs futurs) : composition réservée aux responsables, contrôlée côté API. Le pilote peut quitter son équipage sans perdre son inscription. Un équipage fermé reste modifiable par son responsable. (Ouvert / fermé : remplacé le 22 décembre par « Inscrit dans LMU ».)
- Suite validée à implémenter : transfert atomique d'un pilote, déplacement d'un équipage vers un autre départ avec contrôle des disponibilités, affectations rapides et confirmation des inscriptions concurrentes retirées. Refonte de la page responsables et des raccourcis dans des lots séparés.

## Équipages – cartes à glisser (23 décembre 2026)

- La page des responsables part des cartes des pilotes : une ligne de courses, « À placer » à gauche, les équipages à droite (l’un sous l’autre sur téléphone). On prend une carte et on la pose dans un équipage, dans un autre, dans « À placer » ou sur « Nouvel équipage ». Sans souris : appui long pour glisser, ou toucher le pilote puis choisir son équipage (clavier aussi).
- Chaque geste est enregistré aussitôt, avec « Annuler ». Une question seulement quand quelque chose serait perdu : autres inscriptions du pilote retirées par son affectation, équipage supprimé, demande refusée, changement de départ.
- Voitures voulues (Nathan, 23 décembre) : écrites sur la carte de chaque pilote, dans la liste comme dans l’équipage ; celles de ses pilotes passent en premier dans le choix de la voiture, avec leur nombre. Rien quand toutes lui vont, ni en LMP2.
- Le nom et la voiture se changent dans la carte ; une seule barre de couverture par équipage. Une demande est un équipage en pointillés, à créer ou à refuser.
- Retirés : compteurs, filtres, période, comparatif, propositions automatiques et l’« atelier » de dev.
- Modules : `front/app/crews-page.ts` (dessin, heures), `front/app/crews-board.ts` (gestes, enregistrement), `front/crews-overview.ts` (calculs), `styles/pages/crew-organisers.css`. Statut : `En production` (`v3.0.16`).

## Équipages – tableau des responsables (2 décembre 2026)

- **Remplacé** le 23 décembre 2026 par les cartes à glisser (ci-dessus).
- Regrouper les départs par événement uniquement sur la page Équipages ; période 14/30/60 jours ou toutes, 30 par défaut, mémorisée. Indicateurs cliquables (pilotes à affecter, demandes, équipages à compléter, prêts), préparation distincte du verrouillage. Prêt = fermé, voiture choisie, couverture intégrale.
- Pilotes à gauche, équipages à droite (empilés dans cet ordre sur mobile) ; garder les disponibilités, préférences et demandes. Création vide ou présélection compatible, glisser-déposer facultatif sur PC via le même parcours que le sélecteur. Comparatif par catégorie, fermé par défaut, pour plusieurs départs datés, lecture seule et données déjà chargées. Distinguer indisponible et non renseigné ; heures cumulées ne garantissent pas la couverture. Transfert/affectation sur équipage fermé dépend du lot API fiche événement (#989).

## Accueil des visiteurs de TDZ (24 décembre 2026)

- Un visiteur non connecté de `tdz.endurance-manager.app` voit une page faite pour TDZ, sur le concept de La Praline : son portrait au centre, six univers autour (Streaming, YouTube, Évents, Coaching, Partenaires, Shop) qui s'ouvrent au survol ou au toucher. « Rejoindre le Discord » reste toujours visible. Un membre connecté garde le calendrier ; la page reste ouverte à `/tdz`.
- La page a son propre style et ne suit pas la charte (choix de Nathan). Les autres communautés gardent leur accueil.
- Écarts avec la maquette reçue : « Mes inscriptions » absent (page supprimée), et pas de lien qui ne mène un visiteur qu'à la connexion (Calendrier, Time attack, Équipages) : seulement « Se connecter », images non étirées, textes des cartes jamais coupés. Un lien sans adresse connue n'est pas affiché (shop, liens affiliés).
- Sous le titre : « Créateur de la communauté des Tondeuz Agazon. » (mots de Nathan). Le lien collé dans Discord montre le titre, cette phrase et le portrait.
- La carte Évents montre, sans connexion, le prochain évent OPEN : jour, heure, jeu, circuits, nombre d'inscrits ; jamais un pilote, un mot de passe ou une note, jamais un évent SAFE, un stream ou un évent « Pas publié ». Sans évent à venir, le texte d'origine reste. Accord de La Praline à demander avant la production.
- 2 janvier 2027 (D9 · Option A) : sur ordinateur, un clic dans une carte déjà ouverte au survol l'épingle silencieusement (sans icône ni pastille) ; elle se referme via la croix, Échap ou un clic à l'extérieur.
- Modules : `tdz.html` (textes, prix, liens), `styles/pages/tdz-home.css`, `front/tdz-home.ts`, `server/tdz-home.ts`. Statut : `En test`.

## Mes courses dans le calendrier (23 décembre 2026)

- La page « Mes inscriptions » est supprimée ; `#inscriptions` ouvre le calendrier. L'encadré « Mes courses » (`front/app/my-races.ts`) montre la prochaine course et déplie les autres (une seule course : une ligne, titre « Ta prochaine course »). Toucher une ligne ouvre une petite fenêtre : voir, modifier, se désinscrire.
- Encadrés autour du calendrier : même gabarit pour Mes courses, Équipages à former, Time Attack et Avis, trois lignes au plus, puis « Tout voir » ; un encadré sans rien à montrer disparaît. Au téléphone, Time Attack et Avis viennent après le calendrier.
- Filtre « Mes courses » juste après « Tout ». Une carte avec plusieurs départs dit l'équipage et les départs encore sans équipage.
- Les inscriptions faites pour un autre pilote se gèrent sur la page de la course. Non retenu : alerte de chevauchement. Agenda du téléphone : voir « Futurs ajouts du site ».

## Raccourcis vers une inscription (2 décembre 2026)

- Raccourcis ciblés par événement, départ et équipage/inscription, compatibles avec les anciennes URL. Respecter les permissions ; ne pas créer d’inscription à l’ouverture d’un lien.
- Conserver les actions de création visibles dans le résumé du départ, ignorer les événements toggle de cartes détachées du DOM, protéger les menus et formulaires pendant l’actualisation. Pas de nouvelle requête périodique.

## Fiabilisation des équipages (2 décembre 2026)

- Création avec sélection de pilotes transactionnelle (compatibilité conservée avec les anciens clients), vérification des versions, nettoyage limité à la communauté concernée. Aperçu des inscriptions concurrentes dans l’éditeur avant confirmation.
- Déplacement d’un départ daté : réutiliser les inscriptions réellement déclarées sur la destination, conserver l’identité de l’équipage et ses canaux. Refuser les disponibilités manquantes ou explicitement indisponibles, sans modifier la source. Conserver le mécanisme historique du départ à définir.
- Éviter la construction de formulaires masqués ; ne pas assimiler un dialogue caché à une saisie en cours. Les contrôles périodiques gardent leur cadence de 60 s. Tests API et navigateur dédiés.

- Revue des six écarts visuels du run 46910413373 (captures réelles CI avant/après, desktop/mobile) : accueil = nouveau lien Mon équipage et libellé Calendrier ; fiche événement = équipage personnel déplié, création et actions de gestion, libellés ouvert/fermé ; tableau responsables = compteurs, période, regroupement, inversion des colonnes et états de préparation. Écarts intentionnels. Autoriser la régénération des références via le workflow prévu, sans modifier les seuils. Vérifier de nouveau la CI après la génération ; les captures mobiles longues contiennent la barre de navigation fixe, et certains noms longs restent tronqués. Pas de validation sur téléphone physique ni de benchmark réel.

- 04/12/2026 : catalogue commun de géométries LMU validées, servi en fichiers statiques versionnés, sans D1. Contrôle au démarrage du plugin, cache local hors ligne, aucune publication de candidat. Voir docs/PIT_CATALOGUE.md.

- 07/12/2026 : consolidation du site à coût Cloudflare constant. Aucun nouvel abonnement ni service payant sans accord explicite de Nathan ; privilégier les ressources statiques préparées au build et la réduction des appels Workers et des lectures D1, sans affaiblir les permissions ni les fonctionnalités. Mesurer les gains réels avant publication ; préserver le relais et le plugin.

- 07/12/2026 : Time Attack, World Record facultatif par défi (simulateur, mois, communauté), saisi manuellement par le gestionnaire, affiché dans l'entête et les archives. Référence informative, jamais incluse dans le classement ni dans les écarts au leader ; éditable après le premier chrono, sans changer la version sportive. Aucun service externe. À inclure dans la prochaine publication main après validation des optimisations et accord de publication.

- 07/12/2026 : si le World Record est détenu par une Tondeuz, le gestionnaire peut renseigner son pseudo facultatif. Le nom est mis en évidence dans l’en-tête du défi et conservé en archive, indépendamment du classement. Aucun nom affiché sans chrono ; ne pas attribuer automatiquement un record à un pilote.

- 12/12/2026 : le site et le plugin SimHub ont une direction artistique commune, avec la particularité de chacun : le site « le stand de nuit », le plugin « le cockpit » (écran du plugin compris). Voir DESIGN.md (« Le site et le plugin ») et docs/direction-artistique.md du plugin.

## Consolidation produit et calendrier — décembre 2026

- **15–17/12/2026 · Calendrier unifié, cartes responsives, streams et multi-communauté** — _Statut : En production (`v3.0.10`–`v3.0.12`, PR #1104 à #1127) ; ajustements d’isolation streams et visuels PC en cours de publication (`v3.0.13`, PR #1128, #1130)._
  - Modules : `front/app/week-view.ts`, `front/app/season-calendar.ts`, `front/endurance-card.ts`, `front/calendar-streams.ts`, `styles/pilot-calendar.css`, `server/event-list.ts`, `server/worker.ts`.
  - Décisions : pas de limite artificielle de places ; compteurs réels d’inscrits et d’équipages distincts du statut personnel (« Tu es sans équipage » jamais contradictoire) ; toutes les catégories visibles sans `+N` ; badges LMU compacts (`P2 WEC` / `P2 ELMS`, visuels seuls pour Hypercar/LMP3/GT3/GTE) ; pictogrammes météo explicites ; streams liés intégrés dans leur endurance avec horaires stream/course distincts et isolation inter-communautés ; séparation des courses officielles solo iRacing et des Events communautaires ; conservation 90 jours des événements/avis avec cœurs sur commentaires (`v3.0.5`) ; événements terminés non repliés automatiquement.
  - Direction : après finalisation des derniers réglages en cours, **stabiliser et geler le calendrier** hors anomalies avérées. Voir [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md).

- **17/12/2026 · Noms précis des circuits et variantes officielles** — _Statut : En production (`v3.0.11`, PR #1116). Remplace la décision antérieure de raccourcissement agressif des noms de circuits._
  - Modules : `shared/catalog.ts`, `front/app/week-view.ts`, `front/endurance-card.ts`.
  - Justification : les sigles courts (ex. « VIR ») nuisaient à l’identification immédiate du tracé. Les libellés restent explicites et distinguent chaque variante officielle du jeu (LMU et iRacing) sans modifier les identifiants techniques de synchronisation.

- **17/12/2026 · Time Attack : pas de couleurs de rôles Discord dans les classements** — _Statut : En production (piste testée puis abandonnée)._
  - Modules : `front/app/time-attack-preview.ts`, `styles/pages/time-attack.css`.
  - Décision : préserver l’alternance visuelle des fonds entre pilotes, la cohérence graphique entre simulateurs et les logos Discord centrés. Ne pas réintroduire automatiquement les couleurs de rôles Discord dans les classements.

- **17/12/2026 · Accès testeurs DEV / DEV2 sans droits d’administration** — _Statut : En production (`v3.0.11`, PR #1120)._
  - Modules : `server/access.ts`, `server/worker.ts`, `docs/DISCORD_ROLES.md`.
  - Décision : séparation du secret `DEV_TESTER_DISCORD_IDS` de `DEV_ALLOWED_DISCORD_IDS` sur `endurance-manager-dev`. Les testeurs disposent des permissions fonctionnelles sur `dev` et `dev2` sans aucun droit administrateur ni élévation en production.

- **17/12/2026 · Fiabilisation rappels 24 h / vocaux Discord et cliquet anti-régression CSS** — _Statut : En production (`v3.0.11`, PR #1121)._
  - Modules : `migrations/0121_race_bell_reminder_pilots.sql`, `server/race-bell-reminders.ts`, `server/crew-discord.ts`, `tests/design-token-guard.test.ts`.
  - Décision : suivi par pilote et horaire (`race_bell_reminders`), réservation atomique des rappels vocaux avant l’appel Discord, et plafonds anti-régression (`hex`, `rgba/hsla`, `!important`) sur l’ensemble des feuilles de `styles/` avec plafond `0` par défaut pour toute nouvelle feuille.

## Orientations enregistrées à approfondir (non livrées)

- **17/12/2026 · Pages communautaires facultatives : accueil personnalisé, partenaires et boutique (TDZ en pilote)** — _Statut : À approfondir (planifié après la fin des optimisations du site)._
  - Contexte : permettre aux communautés qui le souhaitent d’avoir un accueil personnalisé, une page partenaires et une page boutique sans développer un site indépendant par communauté.
  - Repères retenus pour le pilote TDZ : conserver les repères graphiques EM, garder la photo de la Praline au fil de la page (éventuellement réduite après présentation), présenter la communauté aux nouveaux arrivants, conserver le lien boutique selon l’approche B validée précédemment. Maquettes PC + mobile obligatoires avant réalisation.

- **21/12/2026 · Récupération automatique des endurances officielles LMU** — _Statut : En production (`v3.0.14`–`v3.0.15`)._ Nathan : deux vérifications automatiques, le mardi et le jeudi à 20 h (heure de Paris), le bouton manuel restant disponible. Corrections de l’audit : année des dates de janvier, doublons entre le calendrier lemansultimate.com et Discord, signalement des courses retirées, ordre des messages Discord (Courses Solo comprises). Voir [LMU_SYNC.md](LMU_SYNC.md).
- **17/12/2026 · Récupération automatique des endurances officielles LMU** — _Statut : remplacé par l’entrée du 21/12/2026._
  - Cadre validé : fréquence volontairement faible (1 vérification/jour max en temps normal ; le mardi, 2 vérifications envisagées à 7 h et 19 h heure de Paris), récupération incrémentale, déduplication, tolérance aux pannes et traçabilité. Sources officielles et autorisées en lecture seule uniquement (RaceControl à étudier sans présumer d’autorisation) ; **ne pas utiliser RaceOS via Steam**, pas de contournement ni de scraping agressif, aucun identifiant exposé.

- **17/12/2026 · Réduction de l’encombrement des messages Discord** — _Statut : À approfondir._
  - Objectif : réduire la taille visuelle des messages générés par EM sans perdre d’informations utiles ni augmenter les notifications. Comparer les formats (messages classiques, embeds, messages actualisés) avant tout changement de code.

## Commentaires et avis — 17 décembre 2026

- **Statut : En production (`v3.0.14`)** — PR #1136. Un espace par événement et communauté dès le premier départ daté, une note par membre et des commentaires multiples indépendants. Lecture sans vote, réponses et cœurs, badge Pilote, suppression/édition et modération. Les anciennes notes sont dédoublonnées par date de modification ; les textes sont conservés. La cloche reste distincte et ne sollicite que les pilotes non notants en fin de course. Délais historiques préservés depuis la fin. Voir [EVENT_REVIEWS.md](EVENT_REVIEWS.md).

- **18/12/2026 · Vue Mois (D1–D6, validation Nathan)** — La grille reste une synthèse illustrée à 7 colonnes : deux gabarits cohérents, deux événements visibles puis compteur exact, simulateur/durée/nombre total de départs pour une endurance. Un stream associé est signalé sans remplacer la durée ni créer un événement indépendant. Les streams (y compris les endurances streamées) sont prioritaires dans les listes du jour, devant les autres événements. Le jour sélectionné réutilise les cartes Semaine/Liste, à droite si la largeur utile le permet, sinon sous sa semaine ; catégories, horaires, liens de stream et compteurs réels restent accessibles. Regroupement partagé des départs par jour de Paris, archives et départs à horaire inconnu inclus. Aucun changement de collecte, de données ni de coût. Validation sur dev avant production.

- **18/12/2026 · Synchronisation manuelle LMU et module « Courses Solo LMU » (validation Nathan)** — _Statut : En production (`v3.0.14`–`v3.0.15`, remplace la piste d’étude du 17/12/2026)._
  - Audit RaceControl v1.5 : site dynamique derrière mur de connexion et position officielle Studio 397 (4 nov. et 3 déc. 2026) interdisant les outils authentifiés / appels automatisés non publics → **aucun appel vers `racecontrol.gg` ni aucun compte joueur**.
  - Modules : `migrations/0124_lmu_sync.sql`, `server/lmu-parsers.ts`, `server/lmu-sync.ts`, `server/api-platform.ts`, `server/api-community.ts`, `server/worker.ts`, `front/admin/lmu-supervision.ts`, `front/members-page.ts`, `front/tab-bar.ts`, `front/app/lmu-weekly-solo.ts`, `styles/pages/lmu-weekly-solo.css`, `styles/tokens.css`.
  - Décision : déclenchement manuel par gestionnaire de plateforme (**Espace gestionnaire → Calendriers**, aucun Cron) depuis 3 sources officielles autorisées (`lemansultimate.com`, URL permanente du forum `community.lemansultimate.com` avec détection automatique de la dernière saison, salon Discord officiel suivi + secours copier-coller). Seules les **endurances équipe (Special Events Team)** et le **Championnat Équipe (`TEAM CHAMPIONSHIP`)** entrent dans le calendrier Endurance (`community_id='official'`, `created_by='system:lmu'`).
  - V2 validée par Nathan : **Courses Solo LMU** devient un **module activable par chaque admin de communauté** (`Administration → Modules`, désactivé par défaut, accessible en Vision pilote dès qu’une communauté l’active) avec onglet dédié PC + barre mobile et **sans encart dans le calendrier** ; 2 onglets (**Courses de la semaine** / **Championnats · saison complète** incluant les 8 manches Solo et le Championnat Équipe lié aux fiches Endurance), cartes avec circuit en fond façon Endurance, couleurs **Bronze / Argent / Or / Platine**, 100 % en français (horaires Europe/Paris) et fiches détaillées en lecture seule au clic. Voir [LMU_SYNC.md](LMU_SYNC.md).

## Courses Solo LMU V5 (19 décembre 2026) — Validé, réalisation DEV

- Maquette finale validée par Nathan : Daily A (programme pleine largeur, deux cartes par ligne PC, une sur téléphone), fiche Daily/Hebdo A (synthèse départs et format, règlement), championnats D (cartes de saison), fiche championnat D (manche d'abord, calendrier vertical interactif).
- Conserver la charte EM, les photos et plans du catalogue, les logos officiels, la coupe rouge oblique. Les règles communes ne remontent que si toutes les courses du niveau ont la même valeur renseignée ; les cadences restent individuelles. Pas de colonne latérale ni de doublons.
- Horaires réels Hebdo et Équipe convertis en heure de Paris ; cadence seule non convertie en départs fictifs. Manches sélectionnables y compris passées, futures et Équipe ; durée et plan spécifiques à la manche, accès Endurance seulement avec l'identifiant réellement associé. Filtres et retour conservés.
- Règlement : valeurs connues uniquement, conserver les variantes de circuits, précisions météo/carburant/limites, zéro joker distinct de l'absence. L'heure de bascule hebdomadaire existante (10 h UTC) reste inchangée faute de source confirmant une autre heure. Aucun changement de récupération, de droits, de base ou de production.
- Vérification navigateur prévue sur 320/390/768/1024/1440/3440 px avec les données de test ; validation utilisateur sur DEV avant tout passage en production.
- 20/12 : retour Nathan sur DEV, onglets Daily/Hebdo et Championnats ajustés à leur contenu (sans zone vide), saison et période compactes sans cadre supplémentaire, filtres préservés ; la fiche manche affiche uniquement son quota de pneus, avec recherche exacte par durée si le quota individuel manque. Pas de quota inventé.

### 20 décembre 2026 — Solo LMU V6 et discussions privées

Navigation compacte, liens directs sur les séries et manches, quotas de pneus par manche et règlement global distinct. Les commentaires des événements sont ouverts aux membres avant le départ; les notes restent liées à un départ. Les fils du catalogue Solo et Time Attack utilisent un stockage dédié, toujours cloisonné par communauté, avec conservation 7/30/90 jours et sans création d’événement artificiel. Les anciens rappels de notes restent optionnels. Déploiement dev uniquement après validation CI.

### 21 décembre 2026 — Courses Solo : finition de la refonte Claude (#1161)

Nathan valide les propositions B à G et refuse A : garder l'identité Solo, notamment les couleurs SR, les fonds et la coupe oblique existants (aucun filet ou dégradé rouge ajouté). Harmoniser les onglets et flèches avec le calendrier, réserver des colonnes stables pour catégories/durée/cadence, équilibrer les manches en 4 colonnes PC puis 3/2 sur téléphone, améliorer les libellés, le retour et le cadre des discussions sans toucher à leur fonctionnement. Différencier la manche consultée (accent communautaire), en cours (SR), suivante et passée (photo désaturée, texte lisible). Conserver le tracé sur téléphone, afficher le mois des départs Équipe et traduire les conditions d'accès connues ; noms complets et variantes disponibles dans les fiches. Aucun changement de collecte, de données, de droits ou de production. DEV uniquement.

### 21 décembre 2026 — Correction des avis Solo

Le bloc d’avis embarqué reprend la présentation compacte des discussions d’événements (étoiles bornées, formulaire et commentaires indépendants). Pour les Daily LMU sans départ individuel daté, une note est possible dès le début de la semaine officielle, pas seulement après sa fin ; les semaines futures restent non notables. Les règles des Hebdo, manches datées et événements communautaires ne changent pas, ni le cloisonnement des avis. DEV uniquement.

### 22 décembre 2026 — Planning des streamers : consolidation (A, B, C, D, E, G, H validés par Nathan)

- **＋** : trois parties, jamais mélangées : créer pour sa communauté (types, Endurance LMU, Endurance iRacing), participer à une course du jour (LMU ou iRacing, avec leur nombre), stream libre. Les types TDZ restent en texte seul et propres aux TDZ.
- **Inscription du streamer** : elle se fait dans une fenêtre du planning (« Je streame ce départ » coché, aperçu de la carte à chaque étape), et ramène au planning sur ce jour. Jamais sur la page de la course.
- Les courses du jour d’un jeu : une carte par course avec ses départs à choisir ; d’abord celles de la communauté, puis les événements spéciaux, puis les championnats.
- **Publication** : par event ou par semaine, plusieurs dates possibles. Un event non coché ne change jamais. La date se compare au premier départ. Tout ou rien : un event modifié entre-temps arrête la publication. Un event programmé qui ne peut pas partir revient « pas publié » et la cloche dit pourquoi.
- **Streamers** : chacun sa chaîne ; rien n’est repris d’un autre (nom, lien, logo, heures). Retirer l’event d’un autre se confirme sur le bouton.
- **Courses officielles LMU** : horaires réels proposés quand ils existent (championnats, Hebdo) ; Daily sans horaire inventé, avec le vrai écart de chaque course : « starts every 12min » vaut pour tout le niveau, ses 4 courses passent à tour de rôle, donc chacune repart toutes les 48 min (vérifié sur RaceControl le 22/12). Un changement du programme après l’annonce est signalé, jamais appliqué tout seul. Le module « Courses Solo LMU » ne règle que l’onglet des pilotes : sans lui, le streamer annonce quand même un Daily, un Hebdo ou un championnat depuis le planning, et sa communauté s’y inscrit.
- **Places** : pas de limite pour un event communautaire (sauf Gridfest et lobby AC Rally) ; une limite déjà posée reste jusqu’à ce qu’on l’efface.
- Un event publié se modifie sur la même page que sa création.
- **Refusé (F)** : duplication rapide, glisser-déposer, menu d’actions rapides, déplacement rapide.

### 22 décembre 2026 — Planning vierge et mois entier (demandes de Nathan)

- **Les filtres du Calendrier**, mêmes noms, couleurs et ordre. Une seule différence : ils peuvent tous être éteints. Le mois est alors vierge et se remplit avec ce que tu ajoutes. Au départ : « Events » et « Streams ». Le choix reste sur le navigateur.
- **Un event pas publié est toujours affiché**, quel que soit le filtre. Ce qui vient d’être publié ou streamé rallume son filtre.
- **Mois entier sur un grand écran** : les jours de la semaine une seule fois en haut, colonnes égales, cartes plus basses (sans compteur de pilotes). Seul un event pas publié porte une étiquette d’état.
- **Jours passés** cachés partout, un lien les montre.

### 22 décembre 2026 — Étiquettes des courses et des streams (demandes de Nathan)

- **Course officielle** : « Officielle » disparaît des cartes et des fiches, remplacé par le mot du jeu. « Special Event » en rouge, « Championnat » en orange (championnats LMU et séries iRacing). Une seule étiquette par course.
- **Stream** : le logo de la plateforme devant les heures, partout où le Planning en parle. Sans lien connu, c’est Twitch ; le petit écran ne sert plus que pour une autre plateforme (Kick).

### 22 décembre 2026 — Synchro LMU et vue Mois (demandes de Nathan)

- **Synchro LMU** : une course déjà créée par une communauté fusionne avec l’officielle au lieu de faire doublon. Seule si c’est exactement la même (circuit, durée, départs occupés) ; sinon un signalement « Fusionner / Garder séparée », et rien ne bouge avant le choix.
- **Vue Mois** : le détail du jour ne coupe plus le mois. À côté sur un écran large, sous le mois entier sinon (remplace « sous sa semaine » du 18/12).

### 22 décembre 2026 — Page d’un event endurance, 9 choix (demandes de Nathan)

Statut : `En production` (`v3.0.15`). Remplace « équipage ouvert / fermé » du 2 décembre et la règle de novembre sur le nom complet des voitures.

- **Les pilotes** : une carte par pilote (photo et couleur Discord, sinon ses initiales), toutes ses catégories dedans, le pilote connecté en premier (« Toi »). Aucune barre d’heures dans la fiche : seules les absences s’écrivent (« Absent 15h–18h »), et une heure sans personne s’écrit en rouge. Filtre par catégorie à partir de 12 pilotes sans équipage. Les barres d’heures restent sur la page Équipages.
- **Voitures** : la marque disparaît partout où son logo est là ; sans logo, elle reste. Nom complet dans les listes de choix et au survol.
- **« Inscrit dans LMU / iRacing »** remplace Ouvert et Fermé partout, Discord compris. Le responsable le marque quand l’équipage est vraiment inscrit dans le jeu : ses pilotes le lisent sur la carte, et plus personne ne le rejoint tout seul. Rien ne s’affiche avant. Nouvelle colonne `crews.game_entered` (migration 0128) ; l’ancienne `locked` n’est plus lue, un équipage « fermé » avant redevient donc à rejoindre.
- **LMP2 : la catégorie suffit.** Tant qu’elle n’a qu’une voiture, pas de choix ni de « Peu importe », pour le pilote comme pour l’équipage (`lmp2Car`). Le choix revient seul dès qu’une deuxième voiture entre au catalogue. Les autres catégories ne changent pas.
- **Pilotes sans équipage : toujours dans leur départ**, que la course dure un ou plusieurs jours. Plus de bloc « Sans équipage » sous la journée. Une petite carte par pilote : photo, nom, puis les logos de toutes ses catégories. Ouvrir le départ montre « Cherchent un équipage » : tout sur une ligne, le nom en premier, puis ses heures d’absence, ses catégories et ses voitures en petit gris (l’important, c’est qu’il veut rouler ; « Peu importe » ne s’écrit pas). La voiture de l’équipage (logo et nom) se voit sans ouvrir le départ.
- **La couleur d’un équipage** : sur son nom, et très adoucie sur son cadre (23/12, « ça fait très coloré »). Fond et bouton « Rejoindre » neutres. Elle vient du nom : la même tous les jours de la course.
- **Choisir son départ** déplace toutes ses catégories d’un coup.
- **L’inscription** : une, plusieurs ou « Toutes » les catégories d’un coup, « Peu importe la voiture » d’office. Présent toute la course d’office, on touche ses heures d’absence. « Modifier » et « Me désinscrire » valent pour toutes ses catégories.
- **Un seul envoi** : `PUT /api/races/:id/entries` (`server/entries.ts`) enregistre tout ou rien, et prévient chaque autre pilote une seule fois. L’« Inscription par catégorie » s’en sert aussi.
- **TDZ, nom d’équipage** : « TONDEUZ AGAZON - » est écrit devant le champ, comme rappel du nom à mettre dans le jeu. Jamais enregistré, ni affiché sur le site ou Discord.

### 23 décembre 2026 — Logo de communauté sur les pilotes et les équipages (choix de Nathan)

Statut : `En production` (`v3.0.16`).

- Sur la page d’une course, il ne s’affiche que si plusieurs communautés sont visibles en même temps : c’est lui qui les distingue. Avec une seule (la page ou le filtre le dit déjà), aucun logo.
- Page « Équipages » : jamais, elle ne montre que sa communauté.

### 23 décembre 2026 — Events solo, mêmes pages partout (choix de Nathan)

Statut : `En production` (`v3.0.17`).

- **Course officielle streamée** (Daily, Hebdo, championnat) : la page d’une course LMU, circuit en fond, logo du streamer à la place du tracé. « M’inscrire » et « Absent » comme les autres events.
- **Stream** : étiquette violette à côté du départ, partout. **Pilotes** : photo et couleur Discord.
- **Plusieurs manches : une ou plusieurs** (remplace l’event complet, essayé le matin même). Toutes sont cochées d’office, le pilote décoche celle qu’il ne fait pas. Gridfest et rallye restent faits en entier.
- **Une carte par manche**, même quand il n’y en a qu’une : photo du circuit s’il en a une, format, puis les pilotes de cette manche. La date n’est que dans l’en-tête.
- **Un seul écran** pour s’inscrire, sans étapes ni récapitulatif. **Un clic** quand il n’y a qu’une manche et rien à choisir. La désinscription se confirme dans la page.
- **Création** : la soirée rallye tient sur une page (remplace les étapes gardées le 21 décembre). L’heure du stream est toujours la ligne repliée « Stream 20h–23h30 · Changer ».

### 22 décembre 2026 — Passage à TypeScript par petits lots (choix de Nathan)

- Un seul langage pour tout le code du site, tests, scripts et petits fichiers compris. Ce n'est pas une limite : un autre langage ou outil peut s'ajouter s'il est pertinent pour Endurance Manager, avec l'accord de Nathan et une raison écrite.
- Conversion dans des PR séparées vers `dev`, sans changement visible ni pour le plugin. Pas de gros bloc unique.
- Règles, exceptions et étapes : [LANGUAGES.md](LANGUAGES.md).

### 22 décembre 2026 — Quatre pistes techniques écartées (choix de Nathan)

Statut : `Validé`. Ne plus les proposer sans la mesure qui rouvre le sujet, faite sur le vrai code et non sur un essai isolé.

| Piste                           | Pourquoi non                                                                                                                           | À rouvrir si                                                         |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Rust ou WebAssembly             | Relais : 4 ms par message complet, un par seconde, avec 104 voitures. Le JavaScript corrigé (2,3 ms) bat l'essai WebAssembly (3,5 ms). | Un calcul déjà corrigé en TypeScript dépasse 50 ms et tourne souvent |
| Lit, Web Components             | Ils isolent les styles ; la charte est commune à tout le site.                                                                         | Un composant doit vivre sur un autre site                            |
| Kysely, Drizzle                 | 649 requêtes et 55 déclencheurs SQL : une migration générée peut perdre une règle en silence. Décrire les lignes lues suffit.          | Un module neuf, avec sa propre base                                  |
| Canvas, Web Workers pour le mur | La page calcule 0,8 ms par message ; la carte en Canvas était plus lourde qu'en SVG.                                                   | Une image dépasse 16 ms sur le PC de Nathan, en course               |

Mesures du 22 décembre 2026, sur un serveur cloud sans carte graphique, jamais sur le PC de Nathan ni en course.
[Rapport complet](https://claude.ai/artifact/Wo2WVfUk4Dp5AMwHuLMPBa) (accès de Nathan).

### 23 décembre 2026 — Audit UX : lisibilité de la page d'une course

Statut : `En production` (`v3.0.16`).

- « Inscrit dans LMU » / « Inscrit dans iRacing » se dit d'un équipage, « Tu es inscrit » du pilote.
- Endurance : un seul « Absent pour cette course », au-dessus des départs, plus jamais un par horaire (demande de Nathan). Une fois dite, l'absence s'écrit une fois, au-dessus des départs, avec « Retirer mon absence ».
- La barre des heures finit à la vraie fin (départ + 30 min + durée). Les créneaux enregistrés ne changent pas.
- En-tête étroit (1000 px et moins) : « Fiche mémo » et « Partager » sont dans le menu ⋯.

### 23 décembre 2026 — Créer et gérer un équipage sur une seule page (choix de Nathan)

Statut : `En production` (`v3.0.16`). Nom, catégorie, voiture et pilotes ensemble, pour la création comme pour la gestion : ni étapes ni récapitulatif.
Une ligne par pilote, une seule échelle d'heures. Fermer avec des changements non enregistrés demande une confirmation.

### 23 décembre 2026 — Page d'une course : une seule vue par horaire (choix de Nathan)

Statut : `En production` (`v3.0.17`). Remplace les horaires qu'on ouvre et referme.

- Un horaire ne s'ouvre plus : il montre toujours ses petites cartes. Toucher un équipage ou un pilote ouvre une petite
  fenêtre (en bas de l'écran au téléphone) avec ses heures d'absence, ses voitures, son commentaire et tous les boutons.
- Cartes : même largeur, un pilote par ligne avec sa photo et sa couleur Discord, pour toutes les courses, peu importe le
  monde. Le logo de la voiture et « ✓ » (inscrit dans LMU) sont à droite du nom ; en LMP2, la catégorie suffit.
  « Une ligne par équipage » et les pilotes côte à côte ont été refusés.
- Voiture : le logo seul sur la carte, son modèle au survol (équipage) ; survoler la catégorie d'un pilote sans équipage
  montre ses voitures voulues. Au téléphone, le modèle est dans la fenêtre.
- Une horloge orange à côté du nom : absent une partie de la course. « Personne 17h–18h » en orange : un trou dans l'équipage.
- « Rejoindre » est sur la carte seulement pour un pilote inscrit, sans équipage, de la même catégorie. Un non-inscrit le
  trouve dans la fenêtre.
- « + Créer un équipage » est une carte, seulement pour ceux qui peuvent en créer un (dans le « ⋯ » d'un horaire vide).
- Pilotes sans équipage : leur propre carte en pointillés, tous les noms avec le logo de leurs catégories (plus de filtre par
  catégorie), et « Demander un équipage ».
- Un départ terminé est replié ; sa flèche montre ses équipages.
- Les jours ont la même largeur (un jour terminé reste plus étroit). Téléphone : « M'inscrire » et « ⋯ » à côté de l'heure.
- « 5 équipages · 24 pilotes », ou « Personne », à côté de l'heure (dessous si la place manque).

## Site en français seulement (23 décembre 2026)

- Nathan : plus de version anglaise. Un pilote étranger utilise la traduction de son navigateur. Statut : `Fusionné` avec la PR qui ajoute cette ligne.
- Les pages gardent `lang="fr"` (le navigateur propose alors la traduction). Les noms de pilotes, d'équipages, de courses et de communautés portent `translate="no"` : les mettre aussi dans tout nouvel affichage d'un nom.
- La traduction du navigateur remplace les textes de la page : ne jamais relire un texte affiché pour décider quelque chose. Contrôle : `tests/compat/browser-translation.spec.ts`.
- Les fenêtres de confirmation du navigateur (`confirm`, `alert`) ne sont pas traduites par lui.

## Apparence par communauté (23 décembre 2026)

Statut : `En production` (`v3.0.19`). Choix de Nathan sur la page « Apparence et personnalisation : le point ».

- La couleur choisie remplit les boutons telle quelle ; les textes prennent seuls une teinte lisible (contraste de 4,5). Les
  couleurs d'état (présent, absent), de catégorie et de simulateur ne changent jamais.
- Sans image envoyée : une bande faite par le site (logo, nom, couleur). L'adresse principale garde la bannière du site.
- Avec une image : la même partie sur tous les ordinateurs (1 280 px de large, les côtés remplis par l'image floutée),
  choisie par l'admin. La hauteur de la bande ne change pas.
- Page des visiteurs : logo, nom, une phrase de 100 caractères et les liens ; jamais une course. Sans phrase, le texte du site.
- Trois liens au plus, en https, en touchant le logo du menu. Refusé : les mettre en bas de page.
- Un logo pour tous les events solo d'une communauté (pas un par event) ; TDZ et Gridfest gardent les leurs.
- Aperçu de l'administration : le vrai calendrier dans un cadre. Seules les pages `/lmu/` et `/iracing/` avec `?apercu=`
  peuvent être encadrées, et seulement par le site lui-même.
- Bot : les cartes sans simulateur et l'affiche du jour sans stream prennent la couleur ; une affiche déjà postée reste.
- Écartés : police, arrondis, fond, thème clair, CSS libre, ordre et mots du menu par communauté.

## Lien partagé sur Discord (24 décembre 2026)

Statut : `En production` (`v3.0.19`). Choix de Nathan sur la page « Le lien collé dans Discord : le point ».

- Adresse d'une course : `/c/spa-9f1c3b`, le circuit puis le début de son identifiant. Seul le code trouve la course ; il
  s'allonge si deux courses se ressemblent. Les anciens liens (`/lmu/#event=…`) marchent toujours, sans date de fin.
- Aperçu d'une course : communauté, nom, date, départs, simulateur, catégories et la bande du circuit. Visible par toute
  personne qui a le lien : jamais un pilote, un équipage, un nombre d'inscrits ou un mot de passe. Circuit surprise : le logo.
  Course pas publiée ou d'une autre communauté : l'aperçu de la communauté.
- Lien du site : nom, phrase d'accueil, couleur et bannière envoyée ; sans bannière, le logo.
- Une page à partager a sa propre adresse, car Discord ne voit rien après un `#` : `/` (accueil), `/time-attack`, `/solo`,
  `/events/`. L'ajouter dans `isAppAddress`, le routeur et `run_worker_first` de `wrangler.prod.jsonc`.
- Écartés : une affiche dessinée à chaque lien (doublon de l'affiche du jour), le code seul.
- Sur X seulement, une image plus haute du circuit (`twitter:image`, 29/12/2026) : X coupait les côtés de la bande. Discord
  garde la bande.

## Un seul en-tête pour toutes les pages de course (30 décembre 2026)

Statut : `Fusionné` dans dev (PR #1340). Choix de Nathan (30/12/2026) : « Photo du circuit teintée ». Écarté : la couleur seule.

- Endurance, Hebdo, events OPEN, SAFE et Training, rallye, stream : simulateur et type en haut à gauche, « ⋯ » dans le coin,
  puis date, départ, stream, titre. À droite, le tracé (endurance) ou le logo (event). Même disposition sur ordinateur.
- Event : la photo du circuit dans la couleur du simulateur, comme sur sa carte du calendrier. Sans photo : la couleur seule.
- Le circuit d'une seule manche n'est que sur sa carte, juste dessous. La date n'est que dans l'en-tête.
- Réglages d'une endurance : le nom écrit devant la valeur (« Pneus · 20 »), l'infobulle ne se voit pas au téléphone.
- « Partager » est dans « ⋯ » à 1000 px et moins sur toutes les pages. Gridfest garde son en-tête.

## Partager une course en image (29 décembre 2026)

Statut : `En test`. Choix de Nathan sur la page « Partager une course ».

- « Partager » remplace « Copier le lien » : l'image, puis les boutons. Téléphone : la feuille de partage de l'appareil.
  Ordinateur : copier ou télécharger. « Copier le lien » reste dans la fenêtre.
- **La carte du calendrier en grand** (Nathan, 30/12/2026, à la place de la carte façon RaceControl et des styles « Bandes » et
  « Mosaïque ») : bannière de la communauté, date, puis la carte. Un seul style pour toutes les communautés. Dessinée dans le
  navigateur, rien sur le serveur.
- **Photo du circuit teintée** dans la couleur du simulateur, coupée en biais ; sans circuit, l'affiche de nuit Time Attack du
  simulateur. Écartés : le dégradé de couleur, les fonds neutres, la couleur pleine, la livrée de voiture.
- **Heures** : le stream avec son début et sa fin (violet, logo de la plateforme), la course avec son départ seul (drapeau),
  jamais sa fin. Aucun mot à côté des logos. Un départ d'endurance streamé par un pilote compte, sans son nom.
- **Réglages de la course** sous les heures, seulement ceux remplis : essais, qualifs, course, grille (places ou voitures),
  météo, carburant, pneus, limites, volant partagé ; plusieurs manches : une ligne par circuit, avec la durée de
  la course seule. Les heures restent petites,
  stream et départ sur une ligne.
- **Sur le site**, le circuit teinté n'est que derrière le logo des events TDZ du calendrier (`eventBackdrop`,
  `front/endurance-card.ts`) ; rien d'autre ne change sur les cartes (Nathan, 30/12/2026).
- Mêmes informations que l'aperçu du lien : jamais un pilote, un équipage, un nombre d'inscrits ou un mot de passe.
- Un event solo qui a un logo (TDZ, Gridfest, logo de la communauté) montre ce logo à la place du tracé.
- Mentions obligatoires en bas : OpenStreetMap pour le tracé, l'auteur pour une photo libre (`shared/photo-credits.ts`).
- **Partager la semaine** (bouton sous le calendrier Semaine) : les courses affichées, filtres compris, sans celles des autres
  communautés. Style **Paddock EM** (Nathan, 30/12/2026) : cartouche de synthèse, bordures fines `#2b3538`, barre verticale
  simulateur, coupes obliques parallèles et pied structuré. **Catégories seules** (logos LMU/iRacing déjà chargés), **sans la
  durée de la course** (masquées si la carte est trop compacte à 8 courses). **Regroupement par jour** : les courses consécutives
  d'un même jour de Paris partagent un seul rail date avec leur nombre dès 2 courses. Sur chaque carte, le logo du stream et le
  drapeau restent devant leurs heures, rien en tête de colonne. Huit au plus, puis « + 2 autres courses sur le site ».
- **Refusé le 30/12/2026** (à reproposer seulement si ça redevient utile) : harmoniser le cadre de l'image d'une course (Nathan
  souhaite garder le cadre actuel de `share-card.ts` aligné sur `dev`), copier un texte prêt à poster avec l'image.
- **Formats Story 9:16 et OBS 16:9** (Nathan, 30/12/2026, dans la fenêtre « Partager la semaine ») : sélecteur `Publication 4:5`,
  `Story 9:16` (`Story Paddock`, `1080 × 1920`, marges de sécurité Instagram/TikTok, **sans compteur d'épreuves en haut**), et
  `OBS 16:9` (`Panneau latéral transparent`, vrai PNG `1920 × 1080` avec canal alpha transparent, panneau sombre translucide à
  droite, sans compteur d'épreuves). Catégories seules et regroupement par jour conservés. Aucun changement sur l'image d'une course.
- Modules : `front/app/share-window.ts`, `share-card.ts`, `share-week.ts`, `share-week-formats.ts`, `share-infos.ts` (réglages),
  `share-paint.ts` (dessin commun), `front/app/info-icons.ts` (pictos), `shared/circuit-outlines.ts`, `scripts/lmu-share-images.py`.

## Audit et consolidation (24 décembre 2026)

Statut : `En production` (`v3.0.19`).

- **Correctifs pré-`v3.0.19` (`1A`)** : `data-game` filtré sur `shown` et préservation d'`ETag` hors bots/pages d'aperçu dans `server/link-preview.ts` ; fermeture propre des modales (`popstate` + `hashchange` + `AbortController`) ; cache Edge Cloudflare (`caches.default`) pour les bannières et logos stockés en D1.
- **Pause fonctionnelle courte après `v3.0.19` (`2A`)** : laisser les pilotes et admins éprouver les versions `v3.0.14`–`v3.0.19` et relever les mesures réelles Cloudflare D1 Insights / Workers Observability avant d'ouvrir les pages communautaires TDZ.
- **Dialogues dans la page (`4A`)** : remplacement des 21 popups natives `confirm()` / `alert()` / `prompt()` par les modales maison (`front/confirm-dialog.ts`), cohérentes visuellement et traduisibles par le navigateur.
- **Hygiène technique (`5A`)** : cliquet anti-régression TypeScript (`tests/ts-any-guard.test.ts`), retrait du vieux mode Pages dans `scripts/build.ts`, `security.txt` en français seul, nettoyage de `run_worker_first` dans `wrangler.prod.jsonc` et mise à jour documentaire.
- **PR plugin SimHub (`6`)** : fermeture de `#1033` (version `0.4.15` dépassée) ; conservation de `#1052` (draft modèle énergétique commun).
- **Observabilité Cloudflare (`3`)** : validé et déployé avec `v3.0.19` (`traces` à 10 % sur `wrangler.{dev,prod}.jsonc` ; logs et traces à 100 % avec `redact_query_string: true` sur `wrangler.relay-{dev,prod}.jsonc`).

## Futurs ajouts du site (24 décembre 2026, choix de Nathan)

Règle commune : aucune nouvelle page, aucun geste de plus pour un pilote, rien d'allumé sans que le pilote ou l'admin le demande.

- **Première course** : sur un event, une ligne au-dessus des pilotes nomme ceux qui n'ont encore roulé aucune course dans la communauté, vue par tous jusqu'au départ. Sur une endurance, seuls les responsables le voient, avec l'étiquette « 1re course » de la page Équipages. Inscrit à plusieurs courses : seule la plus proche compte. Modules : `server/first-race.ts`, `firstRaceLine` (`front/app/solo.ts`), `front/app/crews-page.ts`. Statut : `En test`.
- **Synchro de l'agenda** : « Synchroniser mon agenda » dans le menu du compte, pas dans la fenêtre d'une course. Une vraie synchro à sens unique, par une adresse propre au pilote ; seulement ses courses, son équipage et sa voiture, jamais le nom d'un autre pilote. iPhone et Mac : agenda Apple ; ordinateur : Google Agenda ; « Copier le lien » partout, pour ajouter Google une fois depuis un ordinateur (28 décembre). « Supprimer la synchro » vide l'agenda à sa lecture suivante. Modules : `server/agenda.ts`, `front/agenda.ts`, migration 0134. Statut : `En test` ; vrai agenda à essayer après la mise en production (dev est privé, Google n'y lit rien).
- **Chercher un pilote** : bouton dans la page Équipages, seulement quand l'équipage a des heures sans personne. Le responsable relit le message, puis le bot l'envoie, sans ping. Réglage « Recherche de pilotes » dans Administration › Discord : fil de la course (d'office, le bot l'ouvre même avant la semaine de la course), un salon (un message et son fil), ou ne pas publier. Une recherche par équipage ; le message suit l'équipage, passe au vert quand tout est couvert et disparaît si l'équipage est supprimé ou au départ. Modules : `server/crew-calls.ts`, `front/app/crew-call.ts`, migration 0135. Statut : `En test` ; vrai salon à essayer après la mise en production (rien n'est envoyé depuis dev).
- **Notifications hors du site** : en bas de la cloche, « Me prévenir aussi » sur Discord (message privé du bot) et sur ce téléphone ou cet ordinateur. Éteintes au départ, mêmes messages que la cloche sauf les inscriptions des autres pilotes, envoyés dans la minute ; un message déjà lu sur le site n'est pas renvoyé. Allumer envoie un premier message : un refus de Discord ou du navigateur se voit tout de suite. iPhone : seulement depuis l'icône de l'écran d'accueil, la ligne l'explique. Se déconnecter éteint l'appareil. La clé d'envoi est créée par le site lui-même et gardée dans D1 (rien à coller dans Cloudflare) ; elle ne sert qu'à écrire aux appareils inscrits. Une copie de la base sur dev n'écrit à personne. Modules : `server/alerts.ts`, `server/web-push.ts`, `front/alerts.ts`, `shared/notification-text.ts`, `sw.ts`, migration 0136. Statut : `En test` ; vrai téléphone et vrai message Discord à essayer après la mise en production.
- **Cloche** (Nathan, 24 décembre) : les 5 dernières notifications, puis 5 de plus à chaque « Afficher plus ». Au téléphone comme sur ordinateur, un petit panneau sous la cloche, qui s'arrête au-dessus de la barre du bas et se ferme en touchant à côté. Essayée puis refusée : la feuille en bas de l'écran.
- **Contenu de la cloche** (Nathan, 24 décembre, après comptage : 78 % des notifications disaient « X s'est inscrit ») : une ligne par course pour les inscriptions, « Alex, Sami et 9 autres se sont inscrits », qui remonte et redevient non lue à chaque nouveau pilote ; deux lignes par notification, l'heure à droite ; textes courts, « 21h » comme sur le calendrier ; « À faire » tant qu'une demande d'équipage, un horaire ou un avis attend une réponse. Les inscriptions des autres ne partent ni sur Discord ni sur le téléphone. Écarté : ne plus rien dire des inscriptions aux events solo.
- **Refusés** : « Toujours partant » (inscription d'office aux events réguliers), podium en trois touches, classement du mois, vote du circuit, pari sur le vainqueur, bilan du mois pour l'admin.

## Page d'un event endurance : finition (24 décembre 2026)

Statut : `En développement` (branche `ux/event-endurance-suite` vers `dev`). Choix de Nathan sur l'audit « Page d'un event endurance : le point ».

- **Voitures dans « Créer / Gérer un équipage » (mobile uniquement)** : sous 760 px, seules « À définir », la voiture choisie et les voitures voulues par les pilotes cochés s'affichent d'abord, suivies d'un bouton « + N autres voitures » pour déplier le reste. Sur ordinateur, toutes les voitures restent visibles comme avant.
- **Fenêtre d'un pilote sans équipage** : ajout de « Supprimer l'inscription » (ou « Me désinscrire » pour le pilote lui-même) avec la confirmation dans la page, réservé aux inscriptions modifiables.
- **Note de la communauté avant le départ** : tant que la course n'est pas partie et qu'aucune note n'existe, le cadre vide « Note de la communauté · Pas encore de note » est masqué au profit d'une Discussion pleine largeur qui précise « Les notes s'ouvrent au départ de la course. ».
- **Menu `⋯` de la course** : alignement uniforme à gauche, sans mélange de bordures et soulignements, avec séparateur discret avant « Supprimer l'événement ».
- **Préparation d'un équipage** : trois coches compactes en haut de la fenêtre d'un équipage avant le départ (`Voiture`, `Couverture`, `Inscrit dans LMU / iRacing`).
- **Refusés pour l'instant** : lien « Organiser → » vers Équipages dans « Sans équipage », bouton « Suivre sur le muret » sur la carte d'équipage le jour J.
- Modules : `crew-builder.ts`, `crew-builder.css`, `front/app/start-window.ts`, `styles/components/race-start.css`, `front/app/event-review.ts`, `styles/ux-departure-planning.css`, `styles/pages/race-planning-extensions.css`.

## Page d'une course et inscription endurance (24 décembre 2026)

Statut : `En développement` (PR #1264 vers `dev`). Choix de Nathan sur les pages « Page d'une
course d'endurance, vue par un pilote » et « Inscription endurance et espaces entre pilotes ».

- **« Toi » en premier** dans « Sans équipage », avec son étiquette : la règle du 22 décembre s'était perdue le 23. Les events
  solo ne changent pas.
- **Inscription en deux écrans** : catégories et voitures, puis les heures. Le récapitulatif du 21 décembre est retiré, il
  répétait les deux écrans. « Continuer » reste. Sous les heures : le stream (pour ceux qui y ont droit), les autres horaires,
  puis « Coéquipiers souhaités, commentaire » replié tant qu'il est vide. Ce qui manque se dit sous le titre de l'étape.
- **Écran « Tes heures »** : tout part de la gauche, un seul écart entre les blocs, plus de bouton tout en majuscules. Le
  Gridfest et les events solo gardent leur inscription.
- **Horloge d'absence** : juste après le nom et les logos dans « Sans équipage », où deux pilotes partagent une ligne. Elle reste
  à droite dans les équipages, un pilote par ligne.
- **Écart au téléphone** : 28 px d'un pilote au suivant dans « Sans équipage » (32 avant), 24 dans les équipages, inchangé.
- **« À placer » au téléphone** : les logos suivent le nom, sur une ligne quand il y a la place.
- **Refusé pour l'instant**, à reproposer seulement si ça redevient utile (un refus n'est pas définitif, Nathan) : agrandir la
  zone à toucher d'un pilote sans équipage, dire ses heures en trois touches sur une longue course, montrer les heures où il
  manque du monde, retrouver ses anciens coéquipiers d'une touche, s'inscrire en une phrase.
- Modules : `front/app/planning.ts`, `front/app/registration.ts`, `front/app/actions.ts`, `styles/components/race-start.css`,
  `styles/components/entry-form.css`, `styles/pages/crew-organisers.css`.

## Lancement du site plus rapide (25 décembre 2026)

- **Validé** (Nathan) : un membre déjà connu n’attend plus Discord pour ouvrir le site ; un rôle retiré compte à la réponse
  suivante. Les modifications attendent toujours les rôles du moment. Les données partent dès l’ouverture et l’accueil se
  dessine une seule fois.
- Modules : `server/access.ts`, `front/game-context.ts`, `front/app/launch-reads.ts`, `front/app/core.ts`.

## Une seule appli pour toutes ses communautés (25 décembre 2026)

- **Constat** (Nathan) : dans l’appli installée, Time Attack s’ouvrait dans un petit navigateur : le téléphone sort de l’appli
  dès que l’adresse change. Il fallait aussi changer de communauté pour retrouver ses modules.
- **Dans l’appli** : une autre communauté s’ouvre sur place, chaque requête la nomme (`X-EM-Community`). Seuls comptent les
  droits du pilote dans celle-ci. Dans un navigateur, chaque communauté garde son adresse.
- **Menu** : remplacé le jour même, voir « Les modules, communauté par communauté ». Planning et Équipages proposent le choix de
  la communauté quand il en a plusieurs.
- Modules : `front/app-site.ts`, `front/community-switch.ts`, `front/main-navigation.ts`, `server/community.ts`.

## Les modules, communauté par communauté (25 décembre 2026)

- **Une page, sa communauté** (Nathan, remplace le menu commun de la vision pilote du 15 décembre) : le menu ne montre que les
  modules et les droits de la communauté ouverte. Le calendrier, lui, garde les courses de toutes ses communautés.
- **Course officielle** : la communauté est demandée d’abord, sur toutes les adresses, « Inscription par catégorie » comprise ; la
  suite suit les réglages de celle choisie. « Toujours avec celle-ci » (jamais coché d’avance) évite la question ensuite, et la
  communauté reste modifiable dans l’inscription.
- **iRacing éteint** : cette communauté n’est plus proposée sur une course officielle iRacing, le serveur refuse aussi. Les
  inscriptions déjà faites restent et se modifient.
- **Menu du compte** : un admin y trouve une ligne « Administration » par communauté qu’il administre, avec son nom.
  Le gestionnaire ne l’a pas : tout est dans son espace.
- **Espace gestionnaire** : un onglet par communauté, sur la ligne des autres onglets. Il montre l’administration comme ses
  administrateurs la voient (`gestionnaire.html?commu=tdz`, chaque requête nomme la communauté). Un onglet « Modules » de plus,
  sans rien remplacer : une ligne par module, une case par communauté, enregistrée tout de suite avec « Annuler ». Rien de
  Discord dans ce tableau.
- **« Voir comme »** : depuis l’onglet d’une communauté, le gestionnaire ouvre le vrai site avec les droits d’un pilote, d’un
  responsable ou d’un admin (ceux que la plupart ont vraiment), jamais avec le compte d’une personne. Une barre jaune le
  rappelle sur chaque page, change de rôle et ramène à l’onglet. Le serveur refuse tout enregistrement tant qu’elle est là
  (en-tête `X-EM-View`). Écarté : l’aperçu réduit dans l’onglet.
- **« Les communautés »** : la liste de ce que chacune ouvre, sans réglage.
- **Notification du téléphone** : elle ouvre sa course dans l’appli, même d’une autre communauté (`sw.ts`, `?dans=tdz`).
- **Nouvelle communauté** : elle démarre avec les modules de ses simulateurs, rien sur Discord.
- **Refusés** : cacher des modules pour soi, dire à l’admin qui voit encore un module éteint, proposer un module déjà suivi
  ailleurs, prêter un module une semaine.
- Modules : `front/main-navigation.ts`, `front/app/core.ts`, `front/app/category-entry.ts`, `front/community-intro.ts`,
  `front/account-menu.ts`, `front/manager/tabs.ts`, `front/manager/modules.ts`, `front/members-page.ts`, `front/view-as.ts`,
  `server/access.ts` (`roleAccess`), `server/api-shared.ts`, `server/api-platform.ts`, migration 0137.

### 26 décembre 2026 : Site complet : performances, bugs et ergonomie

Statut : `Livré sur dev`, D1 à D8 repris dans la v3.0.27 (PR `#1307`) (lots D1 à D9 livrés un par un en PR dédiées vers `dev` ; D10 à D13 refusés cette fois).

- **Corriger la perte de voiture sur un équipage iRacing** (D1, PR `#1290` fusionnée sur `dev`).
- **Remonter les barres d'action masquées au téléphone** (D2, PR `#1291` fusionnée sur `dev`).
- **Fermer les fuites entre communautés côté serveur** (D3, PR `#1292` fusionnée sur `dev`).
- **Fiabiliser les fenêtres, la PWA et les retours d'action** (D4, PR `#1293` fusionnée sur `dev`).
- **Réduire les lectures D1 redondantes et protéger les quotas** (D5, PR `#1294` fusionnée sur `dev`).
- **Alléger le chargement, la veille et le mur des stands** (D6, PR `#1295` fusionnée sur `dev`).
- **Corriger les contrastes, le clavier et la traduction** (D7, PR `#1296` fusionnée sur `dev`).
- **Corriger quatre petits bugs serveur (fusion, avis, Solo)** (D8, PR `#1297` fusionnée sur `dev`).
- **Resserrer les garde-fous CSS et actualiser la documentation** (D9, PR dédiée sur `dev`).
- **Refusé pour l'instant, à reproposer si ça redevient utile** :
  - Signaler les équipages à finir dans Équipages à former (D10).
  - Afficher un mémo Départ imminent dans Mes courses (D11).
  - Créer une carte souvenir en fin d'endurance (D12).
  - Ouvrir un Paddock du soir quand des équipages roulent (D13).

### 28 décembre 2026 : Audit complet du site

Statut : `En cours` (une PR par choix vers `dev`). Page de choix : 6 pris, 7 refusés.

- **Corrections du 26 décembre en ligne** : D1 à D8 repris depuis `main` (v3.0.27, PR `#1307`), sans l'accueil TDZ ni l'agenda.
- **Daytona 24 et Bathurst 12** : le nombre d'heures à la fin du nom est compris, une distance (« Bathurst 1000 ») jamais. Une
  course spéciale écartée faute de durée apparaît dans « À vérifier » deux mois avant. « Dates à confirmer » dit « dès le 22 janv. ».
- **Agenda** : seulement l'abonnement Apple et Google, sans compte Google à relier. La connexion Google directe du 26 décembre
  (PR `#1300` et `#1301`, ticket `#1298`) est abandonnée et son code retiré ; elle n'a jamais été en production. Ses tables, vides,
  restent dans la base de dev : les numéros 0139 et 0140 sont pris, la prochaine migration est 0141.
- **Inscription** : le choix de la communauté n'est plus une « Étape 1 » ; les étapes se comptent à partir des catégories.
- **« À vérifier »** : le message « ResizeObserver loop » des navigateurs, sans effet, n'est plus signalé.
- **Refusé pour l'instant, à reproposer si ça redevient utile** : regrouper les séries iRacing sans inscrit, interrupteur pour
  l'accueil TDZ, répondre seul aux demandes d'équipage oubliées, annoncer les nouveautés sur Discord, parrain de première course,
  prévenir le prochain relais, duel entre deux communautés.

### 30 décembre 2026 : Courses sans horaire à leur date

Statut : `En cours` (PR vers `dev`). Demande de Nathan : ne pas voir chaque semaine une course iRacing prévue en mai.

- **Course dont le jour est connu, pas l'heure** : sur son jour (Semaine, Liste, Mois, Planning), avec « à définir » à la place de l'heure.
  Remplace « dès le 22 janv. » sous « Dates à confirmer ».
- **« Dates à confirmer »** : une course officielle LMU dont seule la semaine est connue, sous cette semaine ou ce mois ; une course
  sans aucune date, sous la semaine ou le mois en cours.

### 30 décembre 2026 : Cadres du calendrier semaine, commentaires et survol des cartes Event TDZ

Statut : `En cours` (PR `#1343` vers `dev`).

- **Cadre continu carte + bandeau commentaires** : la carte de course et son bandeau `Discuter / Discussion` partagent désormais
  une seule bordure extérieure continue (`--em-radius-md`), un seul trait horizontal de séparation et zéro encoche ; sur une course
  terminée, seule la carte reste désaturée.
- **Hauteur des cadres de jour** : sur la vue Semaine de l'accueil (`.home-week .week-grid`), chaque colonne s'ajuste sur son propre
  contenu (`align-items: start`, `min-height: 0`, jours sans course à `215px` pour s'aligner sur une carte simple), sans toucher à `/planning`.
- **Survol PC des cartes Event TDZ** : au survol souris (`@media (hover: hover) and (pointer: fine)`), chaque carte Event TDZ
  (hors streams) agrandit son circuit en fond plein cadre comme les endurances, **en conservant la teinte couleur de chaque simulateur**
  (LMU, iRacing, AC Rally, AMS2, ACE, AC, ACC, stream via les jetons `--em-kind-*` et `background-blend-mode: color`). Sans circuit reconnu,
  le repli utilise désormais des recadrages propres de la piste seule (`images/event-track/*.webp`), sans jamais afficher le logo ni le
  texte « Time Attack » en fond (au repos comme au survol).
- **Barre de filtres pleine largeur et `Partager la semaine`** : sur ordinateur, `Partager la semaine` se place tout à gauche de la
  ligne des filtres (directement sous `Semaine`), et la barre de filtres s'étend sur la largeur disponible au-dessus du panneau
  latéral afin de garder **Filtres** sur une seule ligne. Sur téléphone, l'ordre reste inchangé (`Partager la semaine` sous la semaine).

### 31 décembre 2026 : Audit technique (`v3.0.36`) et modèle énergétique commun (`v3.0.37`)

Statut : `Validé` par Nathan (`#1350`–`#1359`, remplacement de `#1052`).

- **Audit technique (`v3.0.36`, `#1358`)** : livrés en production D1 (bornes de taille avant D1), D2 (index `registrations_community_user`), D3 (étalement du Cron + `waitUntil`), D4 (ETag `304` cloche, `request_usage`, délai max `fetch`, `token_hash` agenda doux, placement/workers_dev prod), D5 option b (`ts-any-guard` réparé, `esc()` mutualisé dans `shared/html.ts`, retrait de l'ancien mur `mur-des-stands.html` avec `301 → /mur.html`), D6 (archives à la demande et lecture multi-communautés groupée), D11 (alerte salon Discord `SYNC_ALERT_CHANNEL_ID` après 2 échecs consécutifs, jamais sur `dev` ; **notification cloche retirée** sur demande de Nathan via `#1357`).
- **Modèle énergétique commun (`v3.0.37`, remplace `#1052`)** : portage TypeScript strict de `cleanEnergyModel` dans `shared/live.ts` (version 1, préservation de `0` et `null`, compatibilité delta `v2` et aucun nouvel import pour le relais) et intégration dans `front/pit-wall.ts` (`energyOf`, `litresPer`, `tank`, `Ravitaillement`). Rétrocompatibilité totale avec les trames du plugin public `0.5.5` tant que `MakeEnergyModel` reste derrière `#if EM_DEV` dans `endurance-manager-plugin`.
- **Reporté** : D10 (bouton pour déconnecter tous les appareils) reste à représenter plus tard.
- **Accueil TDZ** : conservé uniquement sur `dev` (non inclus dans `v3.0.36` ni `v3.0.37`).



## Équipages : validation des corrections D1 à D7 (1er janvier 2027)

Après comparaisons avant/après sur PC et téléphone, Nathan valide les sept corrections suivantes, uniquement sur DEV :

- **D1** : heure visible pour un départ unique daté, jamais si l'heure reste à définir ou est masquée.
- **D2** : distinguer demandes à traiter, équipages effectivement remplis et absence d'inscrits.
- **D3** : désactiver la confirmation d'inscription pendant une modification de composition, de voiture ou de départ ; réconcilier la version et les statuts serveur des équipages touchés avant de rendre la commande accessible. Un renommage ne déclenche pas de revérification.
- **D4** : le même retour d'action avec Annuler dans l'atelier et la fenêtre course. Restaurer l'état précédent sur reçu signé, limité au responsable, à la version et à la composition ; ne pas émettre de nouvelle notification à l'annulation.
- **D5** : création par transfert en une seule transaction D1 contrôlée par version ; une erreur ne laisse pas d'équipage vide. Conserver la création vide volontaire et la possibilité d'annuler.
- **D6** : montrer les invités qui ne sont plus disponibles. Confirmer explicitement la composition restante, puis vérifier sa disponibilité et la demande au moment de la création.
- **D7** : couverture horaire indépendante de la voiture, qui conserve son propre sélecteur.

**Refusés lors de cette validation** : D8 (raccourci Nouvel équipage, cartes compactes), D9 (note pilote après placement), D10 (compteur d'inscriptions restantes). Conserver la présentation et l'ordre existants. I1 (lien exact), I2 (briefing à partager), I3 (motif de revérification) restent écartés. Ne pas publier sur MAIN sans accord explicite.

### 2 janvier 2027 : Point complet sur les PR de dev et la DA

Statut : `En cours` (PR `#1371` fusionnée sur `dev`, PR Lot 1 `#1380` et Lot 2 `fix/audit-equipages-doc` vers `dev` uniquement ; aucune publication sur `main` ni modification de l'accueil TDZ).

- **D1 · Sortir le badge À revérifier de la colonne droite** (Lot 1, PR `#1380`).
- **D2 · Déplacer le lien du nom LMU sous la bannière** (Lot 1, PR `#1380`).
- **D3 · Harmoniser la fenêtre d'alertes avec la charte** (Lot 1, PR `#1380`).
- **D4 · Passer le bouton Créer en cyan dans la confirmation D6** (Lot 2).
- **D5 · Cadrer les cartes de demande et agrandir Annuler sur mobile** (Lot 2).
- **D6 · Protéger le bouton d'inscription sur la page course** (Lot 2).
- **D7 · Mettre à jour la documentation et fusionner Dependabot** (PR `#1371` fusionnée sur `dev`, docs actualisées dans le Lot 2).
- **Idée retenue à approfondir** : **D9 · Permettre d'épingler une carte TDZ au clic souris** (non codée tant que l'accueil TDZ attend l'accord de La Praline ; deux variantes à comparer).
- **Refusé pour l'instant, à reproposer si ça redevient utile** :
  - **D8 · Afficher le compte de noms LMU dans le menu**.
