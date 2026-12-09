# LMU 1.5 — catalogue du site (8 décembre 2026)

Sources officielles : [notes de version](https://guide.lemansultimate.com/hc/en-gb/articles/18693238312079-Update-V1-5-release-notes-8th-December), [annonce DLC](https://lemansultimate.com/le-mans-ultimate-announces-final-us-track-dlc-together-with-new-racecontrol-gg/), [communiqué Motorsport Games](https://ir.motorsportgames.com/news-releases/news-release-details/le-mans-ultimate-version-15-update-debuts-fully-house).

- Indianapolis Motor Speedway (Road Course), Watkins Glen International (Grand Prix), Watkins Glen International (Short) : trois IDs LMU distincts, sans modifier les IDs iRacing.
- Chevrolet Camaro ZL1 (Garage 56) dans une catégorie propre Garage 56. Nom de catégorie du site et badge typographique original violet provisoires ; confirmer le libellé et la couleur en jeu avant validation. Pas de valeur de télémétrie inventée.
- Cartes 2024 de Stl66dmk sous CC BY-SA 4.0, créditées dans circuit-credits.html.

## À terminer avant fusion / production

- [ ] Récupérer avec autorisation les captures LMU des deux circuits et les intégrer dans images/endurance/lmu et lmu-pano, selon les conventions WebP existantes. Vérifier le cadrage desktop/mobile. Watkins Glen peut partager une photo entre ses tracés, pas sa carte. Mettre à jour LMU_ARTWORK et les trois familles de règles dans styles/pages/endurance-cards.css, ainsi que SOURCES.md. Aucun hotlink ni photo iRacing en substitution. En attendant, le fallback LMU générique reste actif.
- [ ] Récupérer le FrontThumbnail de la Camaro dans Bin/UI.zip de l'installation LMU, vérifier CarType/VehFile et les droits de republication avant d'ajouter la vignette à images/memo-cars et ses mappings dans shared/memo-links.mjs et sources.json. Ne pas inventer le chemin.
- [ ] Vérifier catégorie Garage 56 en création d'endurance, solo, inscriptions, équipages, calendrier, Time Attack, Discord et fiche mémo ; vérifier les éventuelles listes codées en dur, contraintes D1, libellés natifs et compatibilité historique. Tester aussi les cartes distinctes et les filtres de circuit. Ne pas fusionner tant que les tests et les ressources visuelles ne sont pas validés.
- [ ] Exécuter les tests Node et les tests navigateur du dépôt ; vérifier CI.

Périmètre : site uniquement, aucun changement de plugin, pit catalogue, télémétrie, RaceOS, ni API privées.
