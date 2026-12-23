# Langages du projet

Règle de Nathan (22 décembre 2026) : **un seul langage pour tout le code du site, TypeScript, même pour les petits fichiers peu utilisés.** Ce n'est pas une limite : un autre langage, une bibliothèque ou un outil est bienvenu s'il apporte un vrai plus à Endurance Manager. La raison est alors écrite ici. But : un code sûr, facile à lire, à optimiser et à modifier, pour Nathan comme pour toutes les IA.

## Cible

| Partie | Langage | Raison |
| --- | --- | --- |
| Serveur, pages, `shared/`, relais, petits fichiers (`sw.ts`, `help.ts`, `front/compat.ts`…) | TypeScript | Langage commun |
| Tests, tests navigateur, scripts de construction | TypeScript | Langage commun |
| Pages et styles | HTML et CSS | Imposés par le navigateur |
| Base de données (`migrations/`) | SQL | Imposé par D1 |
| Contrôles GitHub, configuration | YAML, JSON | Imposés par GitHub et Cloudflare |
| Retouche d'images, lancée à la main (`scripts/*.py`) | Python | Bibliothèque d'images Pillow ; jamais utilisé par le site |
| Installeur du plugin (`installer.cmd`) | Script Windows | Doit s'ouvrir d'un double-clic, sans rien installer |

Dépôts voisins, hors de cette conversion :

- `endurance-manager-plugin` : C#, imposé par SimHub.
- `lmu-setup` : Python, application Windows séparée.

Le navigateur ne lit que le JavaScript : il est fabriqué par `npm run build:workers` et ne s'écrit jamais à la main.

## Ajouter un langage ou un outil

C'est possible à tout moment si c'est pertinent pour Endurance Manager : une fonction impossible autrement, un gain mesuré, ou un code nettement plus simple. Une IA peut le proposer d'elle-même.

1. Dire à Nathan, en français simple, ce que ça apporte, ce que ça coûte et ce qu'il faudra entretenir.
2. Après son accord, l'ajouter au tableau avec sa raison.

## Règles

- Une donnée partagée (course, équipage, inscription) est décrite une seule fois, dans `shared/types.ts`, puis réutilisée partout. Les messages du mur sont décrits dans `shared/live.ts`.
- Écrire du TypeScript simple : pas de `any` pour faire taire une erreur, pas de type compliqué quand un type court suffit.
- Un nouveau fichier de code s'écrit en `.ts`, tests et scripts compris.
- Dans le code, importer le vrai fichier (`./duration.ts`). Dans une page HTML, l'adresse publique reste en `.mjs` (`.js` pour `app`, `crew-builder`, `help`, `sw`, `compat` et `game-context`) : `scripts/typescript.ts` retire les types et adapte les imports.
- Le navigateur (`tsconfig.json`), le serveur (`server/tsconfig.json`) et les outils (`scripts/tsconfig.json`) sont contrôlés à part. Ce que Cloudflare fournit vient du paquet officiel `@cloudflare/workers-types` ; un nouveau réglage Cloudflare s'ajoute à `Env` dans `server/types.ts` (un test le vérifie), un nouveau droit à `PERMISSIONS` dans `server/access.ts`.
- Le code du site, du relais et des scripts passe le contrôle strict. Les tests (`tests/tsconfig.json`) ont un contrôle plus souple : ils fabriquent de fausses données, où `any` est accepté. Les types s'écrivent avec `import type`, sans `enum` ni syntaxe qui produit du code.
- `npm run typecheck` doit passer : aucun signalement.
- La mise en forme est automatique : `npm run format` avant de pousser (Prettier, réglé dans `.prettierrc.json`), la CI refuse un fichier non mis en forme. Ne pas mettre en forme à la main.
- Un test qui lit le texte du code passe par `tests/source.ts` (`hasCode`, `lacksCode`) : il compare le code, pas les espaces ni les retours à la ligne.

## Conversion (décembre 2026)

Faite par petits lots vers `dev`, sans changement visible. Terminée.

1. Vérification automatique à chaque PR (#1185) : fait.
2. Construction capable de lire TypeScript : fait (#1186). Données communes décrites dans `shared/types.ts` : course, départ, inscription, équipage. Messages du mur : `shared/live.ts`, qui les vérifie et en déduit les types.
3. Mise en forme automatique : fait. Le code envoyé aux pilotes est allégé à part, page par page.
4. `shared/`, relais et serveur : fait.
5. Pages du site et petits fichiers : fait. Ce que les pages reçoivent est décrit dans `front/types.ts`.
6. Scripts de construction et tests : fait.
7. Contrôle strict obligatoire : fait. Plus aucun fichier `.mjs` ou `.js` écrit à la main : un test le vérifie.
