# Guide de développement

Les règles communes aux agents sont dans [AGENTS.md](AGENTS.md).

Site Endurance Manager (endurances LMU et iRacing, communautés Discord). Réponses à Nathan en français, courtes.
Devise : « La simplicité, c'est la sophistication suprême » : interface la plus simple, textes courts.

À lire selon le besoin, sans les recopier ici : `README.md` (droits, architecture), `DEPLOYMENT.md`
(environnements, charte, tests visuels, règles de maintenance), `docs/` (un fichier par module Discord).

## Où chercher

| Sujet | Fichiers |
| --- | --- |
| API, routes `/api/*` | `server/worker.mjs` (session, courses, inscriptions), `server/api-crews.mjs` (équipages, demandes), `server/api-community.mjs` (réglages, Discord), `server/api-platform.mjs` ; aides communes `server/api-shared.mjs`. Chercher la route avec Grep, lire seulement la section |
| Entrée Worker, en-têtes, migrations | `server/worker-with-migrations.mjs` |
| Accès, rôles, communautés | `server/access.mjs`, `server/community.mjs`, `server/core.mjs` |
| Discord : affiche du jour, calendrier, fils, vocaux | `server/discord-*.mjs`, `server/recap-discord.mjs`, `server/crew-discord.mjs` |
| Pages endurance/events (front) | `front/app/*.mjs` (point d'entrée `app.js`), vues `*-view.mjs`, formulaires `*-form.mjs` |
| Page Planning (créer, « Pas publié », publier) | `front/app/plan-page.mjs` (mois), `plan-sheets.mjs` (fenêtres), `plan-event-form.mjs` (event, publié ou non), `plan-solo-form.mjs`, `plan-official.mjs` (programme LMU du jour, changements), `plan-streamer.mjs` (« Ma chaîne »), `plan-entry.mjs` (inscription du streamer, par-dessus le planning), `plan-preview.mjs` (carte en haut des formulaires), `plan-data.mjs` ; `server/planning.mjs`, création commune `server/event-create.mjs` |
| Administration | `front/members-page.mjs` |
| Données partagées front/serveur | `shared/` (catalogue voitures/circuits, durées, stream) |
| Styles | `styles/tokens.css` (valeurs de la charte), `styles/*.css` ; `ux-refresh.css` est la grosse couche finale : y retirer plutôt qu'y ajouter ; vérifier un changement avec `scripts/css-compare.mjs` (styles calculés avant/après) |
| Cloche (notifications du site) | `server/notifications.mjs`, `front/notifications.mjs` |
| Page Équipages des responsables | `front/app/crews-page.mjs` ; assistant d'équipage `crew-builder.js` |
| Plugin SimHub | Dépôt à part `endurance-manager-plugin` (seule source du code, jamais une copie locale) ; ici seulement `connectors/simhub-plugin/` (DLL, `plugin.json` et installeur servis pour la mise à jour, voir son `README.md`) et le côté serveur (`server/combos.mjs`, `server/live.mjs`, `shared/live.mjs`) |
| Base D1 | `migrations/NNNN_nom.sql` (numéro suivant le dernier) |
| Build | `scripts/build.mjs` (toute nouvelle page `.html` s'y ajoute, et dans `run_worker_first` de `wrangler.prod.jsonc`) |
| Vérification TypeScript | `docs/LANGUAGES.md`, `tsconfig.json`, `types/`, `scripts/typescript.mjs` (construction), `scripts/typecheck.mjs` (signalements connus dans `typecheck-baseline.json` : ils ne font que baisser) |
| Tests | `tests/<sujet>.test.mjs` (même nom que le module), navigateur `tests/compat/`, visuels `tests/visual/` |

À ne pas lire en entier : `CHANGELOG.md` (lire seulement la dernière version), `public/` (généré),
`images/`, `tests/visual/__screenshots__/`, `docs/archive/`, `package-lock.json`.

## Skills de design (`.claude/skills/`)

- `impeccable` (Apache 2.0, copie de pbakaus/impeccable 4.12.1) : `/impeccable audit|critique|polish|…` pour revoir ou
  améliorer une interface. Ses agents sont dans `.claude/agents/impeccable-*`. Le hook automatique n'est pas activé.
- `fluid-functionalism` (MIT, copie de mickadesign/fluid-functionalism) : prévu pour React + shadcn. Le site n'a pas
  React : n'en garder que les règles de mouvement (`references/custom-motion.md`), traduites en CSS et `var(--em-…)`.
- Ce sont des copies : ne pas les modifier, les remplacer par la nouvelle version pour mettre à jour.
- `PRODUCT.md` (racine) : contexte produit lu par impeccable (`/impeccable init` pour le mettre à jour).
- `DESIGN.md` (+ `.impeccable/design.json`) décrit la charte pour impeccable ; `styles/tokens.css` reste la référence.

## Commandes

- Un test : `node --test tests/<sujet>.test.mjs`
- Avant chaque push : `npm run check` (TypeScript + tests + build Workers + audit strict ; c'est le contrôle `check` de la CI)
- Tests navigateur et visuels : tournent dans la CI (`browser-compatibility`) ; refaire les références visuelles
  seulement sur GitHub (voir `DEPLOYMENT.md`).

## Règles de travail

- `CHANGELOG.md` s’écrit à la publication, dans une section `## vX.Y — date`. Il alimente la page Nouveautés.
- Un correctif urgent autorisé en production passe par une branche `hotfix/*` depuis `main`, puis `main` est resynchronisée vers `dev`.
- Nouveau style : variables `var(--em-…)` de `styles/tokens.css`, pas de valeur brute.
- Bannière : une bande fine sur toutes les pages, ordinateur et téléphone (`styles/banner-media.css`).
- Un oubli dans un formulaire à étapes se dit sous le titre de l'étape, pas dans une fenêtre.
- Un changement visible sur l'accueil, la charte ou le tableau des équipages demande `[références visuelles]`
  dans un message de commit (voir `DEPLOYMENT.md`).

## Tester en local (sans toucher au dev)

`npm ci`, `LOCAL_HTTP=1 npm run build:workers`, `npx wrangler@4.138.0 d1 migrations apply DB --local`,
`npm run seed:local`, puis `LOCAL_HTTP=1 npx wrangler@4.138.0 dev --port 8787 --var APP_ORIGIN:http://localhost:8787
--var ADMIN_DISCORD_IDS:100000000000000001`. Sessions de démonstration : cookie `__Host-em_session` = 64 × `a`
(Max, admin) ou 64 × `b` (Leo, pilote), posé avec `document.cookie` depuis une page du site.
