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

## Suivi du second commit

- Les six échecs du premier check CI concernaient les ressources absentes (photos, vignette, emoji). Un registre d'exceptions temporaire et explicite empêche les liens d'image inexistants, et les tests maintiennent les exigences pour les autres circuits et voitures. Les cartes utilisent le fond générique LMU ; la fiche mémo affiche le badge Garage 56 tant que la vignette originale n'est pas disponible.
- Badge Discord original (PNG local), catégorie et ordre de présentation pris en charge ; aucun changement de permissions ni d'API Discord.
- Aliases de noms publics de tracés dans la fiche mémo : GP/Short/RC, sans rattachement ambigu de « Watkins Glen » au GP. Les noms réellement remontés par le plugin restent à confirmer par les résultats locaux. Test de parcours API ajouté (course, inscription, équipage, solo, séparation iRacing).
- Sources d'images candidates : [article officiel avec captures](https://lemansultimate.com/le-mans-ultimate-announces-final-us-track-dlc-together-with-new-racecontrol-gg/) (Watkins Glen et Indianapolis) et [communiqué du 8 décembre](https://ir.motorsportgames.com/news-releases/news-release-details/le-mans-ultimate-version-15-update-debuts-fully-house). Les droits de republication ne sont pas confirmés ; ne pas assimiler mise à disposition publique à une licence de réutilisation.
