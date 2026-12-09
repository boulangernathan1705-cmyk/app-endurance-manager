# LMU 1.5 — catalogue du site (8 décembre 2026)

Sources : [notes de version](https://guide.lemansultimate.com/hc/en-gb/articles/18693238312079-Update-V1-5-release-notes-8th-December), [annonce DLC](https://lemansultimate.com/le-mans-ultimate-announces-final-us-track-dlc-together-with-new-racecontrol-gg/), fichiers du jeu (UI.zip, résultats XML) lus sur le PC de Nathan le 9 décembre 2026.

## Circuits

- `indianapolis` Indianapolis Motor Speedway (Road Course), `watkins-glen` Watkins Glen International (Grand Prix), `watkins-glen-short` Watkins Glen International (Short). IDs LMU distincts des IDs iRacing.
- Cartes : tracés 2024 de Stl66dmk (CC BY-SA 4.0, `circuit-credits.html`). Watkins Glen garde deux tracés distincts.
- Photos : captures officielles LMU, recadrées sans filigrane (`images/endurance/SOURCES.md`). LMU Assister est en pause et n'a pas ces circuits. Les deux Watkins Glen partagent la photo.

## Camaro

- Dans le jeu : CarType `Chevrolet Camaro ZL1`, classe `Innovative` (abrégé `IC`, couleur `#555555`, pas de logo : badge texte). C'est le Garage 56 du Mans 2023 (Hendrick Motorsport #24).
- Sur le site : catégorie `Innovative`, voiture `Chevrolet Camaro ZL1`, badge « IC » gris dans le style des autres catégories, emoji Discord `em_innovative`. Jamais rangée en GT3 ou GTE.
- Vignette : `images/memo-cars/camaro-zl1.webp`, fichier d'origine `start/images/cars/FrontThumbnail/24_23_HEND60106505_frontAngle.webp` (livrée Le Mans), comme les autres voitures (`images/memo-cars/sources.json`). Réimport : `scripts/import-lmu-v15-artwork.py`.

## Audit du catalogue (9 décembre 2026)

Les 34 voitures et 18 circuits de lemansultimate.com sont tous au catalogue (les noms « Evo » sont des alias des modèles existants, `LEGACY_CAR_ALIASES`). Le site garde un circuit par lieu : les variantes de tracé du jeu (Bahrain Outer, Sebring School, etc.) ne sont pas séparées, seul Watkins Glen Short l'est, comme demandé.

Périmètre : site uniquement. Rien de changé au plugin SimHub, au mur des stands, au dash, ni à leurs calculs.
