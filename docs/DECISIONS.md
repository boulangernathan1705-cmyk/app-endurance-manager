# Décisions et invariants produit

Répertoire concis des choix validés ; les règles détaillées restent dans leurs documents d'origine. Ajouter les nouvelles décisions réellement validées avec date, contexte et conséquences ; indiquer lorsqu'une décision en remplace une autre.

## Organisation (26 novembre 2026)

- Plusieurs IA peuvent aider le même projet, au choix de Nathan. Une documentation commune sur GitHub, sans dialogue automatique entre IA ni outil d'orchestration.
- Nathan exprime les besoins en français, échange par itérations, valide les choix et teste le résultat ; l'agent assume la réalisation technique. Maquettes ou propositions avant un changement important, en particulier graphique.
- Site : validation sur dev avant publication ; accord explicite pour la production. Le plugin suit son propre processus de release. Voir [AI_WORKFLOW.md](AI_WORKFLOW.md) et [DEPLOYMENT.md](../DEPLOYMENT.md).

## Invariants existants (références)

- Communautés distinctes : permissions vérifiées côté serveur, rôles Discord et séparation des données. Les modules optionnels restent soumis aux réglages et droits de la communauté ; une fiche mémo désactivée ne doit pas apparaître aux pilotes. Voir [README](../README.md) et [DISCORD_ROLES.md](DISCORD_ROLES.md).
- LMU et iRacing : préserver les spécificités de chaque simulateur, les inscriptions et les équipages existants. Voir [MULTI_GAME.md](MULTI_GAME.md) et [IRACING_SYNC.md](IRACING_SYNC.md).
- Interface : simplicité, textes courts, cohérence avec la charte ; conserver l'identité de la communauté et distinguer les simulateurs et les types d'événements. Vérifier mobile et ordinateur. Voir [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md).
- Site, plugin et relais : préserver leurs contrats partagés ; le relais est isolé sur un autre compte Cloudflare et le plugin a son propre dépôt. Voir [ARCHITECTURE.md](ARCHITECTURE.md) et [DEPLOYMENT.md](../DEPLOYMENT.md).

Ne pas inventer de comportement à partir de ce résumé : pour les détails d'un module, consulter sa documentation et le code actuel.

## Équipages – fiche événement (2 décembre 2026)
- Création depuis le départ, y compris sans pilote ; gestion et suppression accessibles au responsable depuis la fiche. Préserver la présentation existante PC/mobile.
- Inscription classique : rejoindre un équipage ouvert. Inscription par catégorie (plusieurs départs futurs) : composition réservée aux responsables, contrôlée côté API. Le pilote peut quitter son équipage sans perdre son inscription. Un équipage fermé reste modifiable par son responsable.
- Suite validée à implémenter : transfert atomique d'un pilote, déplacement d'un équipage vers un autre départ avec contrôle des disponibilités, affectations rapides et confirmation des inscriptions concurrentes retirées. Refonte de la page responsables et des raccourcis dans des lots séparés.

## Équipages – tableau des responsables (2 décembre 2026)
- Regrouper les départs par événement uniquement sur la page Équipages ; période 14/30/60 jours ou toutes, 30 par défaut, mémorisée. Indicateurs cliquables (pilotes à affecter, demandes, équipages à compléter, prêts), préparation distincte du verrouillage. Prêt = fermé, voiture choisie, couverture intégrale.
- Pilotes à gauche, équipages à droite (empilés dans cet ordre sur mobile) ; garder les disponibilités, préférences et demandes. Création vide ou présélection compatible, glisser-déposer facultatif sur PC via le même parcours que le sélecteur. Comparatif par catégorie, fermé par défaut, pour plusieurs départs datés, lecture seule et données déjà chargées. Distinguer indisponible et non renseigné ; heures cumulées ne garantissent pas la couverture. Transfert/affectation sur équipage fermé dépend du lot API fiche événement (#989).

## Mes inscriptions et raccourcis (2 décembre 2026)
- Aucun filtre ni compteur ajouté ; toutes les courses et Events, chronologie avec les courses en cours d’abord. Résumé personnel visible, horaires détaillés dépliables ; autres équipages uniquement dans la fiche événement. Inscriptions gérées pour autrui dans une section repliée.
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
