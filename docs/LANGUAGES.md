# Langages du projet

Règle de Nathan (22 décembre 2026) : **un seul langage pour tout le code du site, TypeScript, même pour les petits fichiers peu utilisés.** Un autre langage n'est accepté que si un outil l'impose ou s'il est clairement meilleur pour ce travail, et la raison est écrite ici. But : un code sûr, facile à lire, à optimiser et à modifier, pour Nathan comme pour toutes les IA.

## Cible

| Partie | Langage | Raison |
| --- | --- | --- |
| Serveur, pages, `shared/`, relais, petits fichiers (`sw.js`, `help.js`, `front/compat.js`…) | TypeScript | Langage commun |
| Tests, tests navigateur, scripts de construction | TypeScript | Langage commun |
| Pages et styles | HTML et CSS | Imposés par le navigateur |
| Base de données (`migrations/`) | SQL | Imposé par D1 |
| Contrôles GitHub, configuration | YAML, JSON | Imposés par GitHub et Cloudflare |
| Retouche d'images, lancée à la main (`scripts/*.py`) | Python | Bibliothèque d'images Pillow ; jamais utilisé par le site |
| Installeur du plugin (`installer.cmd`) | Script Windows | Doit s'ouvrir d'un double-clic, sans rien installer |

Dépôts voisins, hors de cette conversion :

- `endurance-manager-plugin` : C#, imposé par SimHub.
- `lmu-setup` : Python, application Windows séparée.

Le navigateur ne lit que le JavaScript : il est fabriqué par `npm run build:workers` et ne s'écrit jamais à la main une fois la conversion finie.

## Règles

- Ne pas ajouter de nouveau langage, de framework ou d'étape de construction sans l'accord de Nathan.
- Une donnée partagée (course, équipage, inscription, message du mur) est décrite une seule fois, puis réutilisée partout.
- Écrire du TypeScript simple : pas de `any` pour faire taire une erreur, pas de type compliqué quand un type court suffit.
- Pendant la conversion, un fichier `.mjs` se modifie normalement. Ne pas mélanger, dans une même PR, conversion et changement de comportement.
- Les nouveaux fichiers s'écrivent en TypeScript dès que l'étape 2 est fusionnée ; avant, la construction ne sait pas encore les traiter.
- `npm run typecheck` doit passer. Ne jamais augmenter `scripts/typecheck-baseline.json`.

## Conversion en cours

Par petits lots vers `dev`, sans changement visible, chaque lot pouvant être annulé seul.

1. Vérification automatique à chaque PR (#1185).
2. Construction capable de lire TypeScript, puis description des données communes.
3. Mise en forme automatique et code envoyé aux pilotes compressé. Seulement quand Planning et Courses Solo sont en prod, sans autre PR ouverte.
4. `shared/`, relais et serveur.
5. Pages du site et petits fichiers.
6. Tests et scripts.
7. Contrôle strict obligatoire, plus aucun fichier `.mjs` ou `.js` écrit à la main.

Mettre cette liste à jour dans chaque PR de conversion.
