# Guide de développement

Les règles communes aux agents sont dans [AGENTS.md](AGENTS.md).

Site Endurance Manager (endurances LMU et iRacing, communautés Discord). Réponses à Nathan en français, courtes.
Devise : « La simplicité, c'est la sophistication suprême » : interface la plus simple, textes courts.

À lire selon le besoin, sans les recopier ici : `README.md` (droits, architecture), `DEPLOYMENT.md`
(environnements, charte, tests visuels, règles de maintenance), `docs/` (un fichier par module Discord).

## Où chercher

| Sujet                                                                          | Fichiers                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API, routes `/api/*`                                                           | `server/worker.ts` (session, courses, inscriptions), `server/entries.ts` (inscription d'un pilote en endurance, tout en un envoi), `server/api-crews.ts` (équipages, demandes), `server/api-community.ts` (réglages, Discord), `server/api-platform.ts` ; aides communes `server/api-shared.ts`. Chercher la route avec Grep, lire seulement la section                                                                             |
| Entrée Worker, en-têtes, migrations                                            | `server/worker-with-migrations.ts`                                                                                                                                                                                                                                                                                                                                                                                                  |
| Accès, rôles, communautés                                                      | `server/access.ts`, `server/community.ts`, `server/core.ts`                                                                                                                                                                                                                                                                                                                                                                         |
| Discord : affiche du jour, calendrier, fils, vocaux                            | `server/discord-*.ts`, `server/recap-discord.ts`, `server/crew-discord.ts`                                                                                                                                                                                                                                                                                                                                                          |
| Pages endurance/events (front)                                                 | `front/app/*.ts` (point d'entrée `app.ts`), vues `*-view.ts`, formulaires `*-form.ts` ; cartes d'un horaire `planning.ts`, leur fenêtre `start-window.ts` ; « Mes courses » en haut du calendrier `my-races.ts`                                                                                                                                                                                                                     |
| Page Planning (créer, « Pas publié », publier)                                 | `front/app/plan-page.ts` (mois), `plan-sheets.ts` (fenêtres), `plan-event-form.ts` (event, publié ou non), `plan-solo-form.ts`, `plan-official.ts` (programme LMU du jour, changements), `plan-streamer.ts` (« Ma chaîne »), `plan-entry.ts` (inscription du streamer, par-dessus le planning), `plan-preview.ts` (carte en haut des formulaires), `plan-data.ts` ; `server/planning.ts`, création commune `server/event-create.ts` |
| Administration (Rôles et membres, Discord, Modules, Apparence, Bienvenue)      | `front/members-page.ts` et `front/admin/` ; accès (rôles rangés par droits, vérifiés par le bot) `server/accesses.ts` ; aides des deux espaces `front/space-ui.ts`, styles `styles/spaces.css`                                                                                                                                                                                                                                      |
| Apparence d'une communauté (couleur, bannière, phrase, liens, logo des events) | `front/admin/look.ts` (réglages et aperçu, `front/look-preview.ts`), `front/community-look.ts` et `server/community-look.ts` (posée sur les pages), `shared/accent.ts` (teinte lisible), `shared/community-band.ts` (bannière sans image)                                                                                                                                                                                           |
| Lien partagé (Discord) : adresse courte et aperçu                              | `shared/race-link.ts` (`/c/spa-9f1c3b`), `server/link-preview.ts` (balises, pages sans `#`), `front/app/router.ts` (adresses) ; bandes iRacing : `scripts/iracing-preview-bands.py`                                                                                                                                                                                                                                                 |
| Espace gestionnaire (À vérifier, Communautés, Calendriers)                     | `gestionnaire.html`, `front/manager-page.ts` et `front/manager/` ; `server/platform-todo.ts` (liste et chiffre du menu), `server/api-platform.ts` ; styles `styles/spaces.css`                                                                                                                                                                                                                                                      |
| Données partagées front/serveur                                                | `shared/` (catalogue voitures/circuits, durées, stream)                                                                                                                                                                                                                                                                                                                                                                             |
| Styles                                                                         | `styles/tokens.css` (valeurs de la charte), `styles/*.css` ; `ux-refresh.css` est la grosse couche finale : y retirer plutôt qu'y ajouter ; vérifier un changement avec `scripts/css-compare.ts` (styles calculés avant/après)                                                                                                                                                                                                      |
| Cloche (notifications du site)                                                 | `server/notifications.ts`, `front/notifications.ts`                                                                                                                                                                                                                                                                                                                                                                                 |
| Page Équipages des responsables                                                | `front/app/crews-page.ts` (dessin, heures), `front/app/crews-board.ts` (glisser, enregistrement, « Annuler ») ; assistant d'équipage `crew-builder.ts`                                                                                                                                                                                                                                                                              |
| Première course d'un pilote (ligne d'un event, étiquette des responsables)     | `server/first-race.ts`, `firstRaceLine` dans `front/app/solo.ts`, `front/app/crews-page.ts`                                                                                                                                                                                                                                                                                                                                         |
| Plugin SimHub                                                                  | Dépôt à part `endurance-manager-plugin` (seule source du code, jamais une copie locale) ; ici seulement `connectors/simhub-plugin/` (DLL, `plugin.json` et installeur servis pour la mise à jour, voir son `README.md`) et le côté serveur (`server/combos.ts`, `server/live.ts`, `shared/live.ts`)                                                                                                                                 |
| Base D1                                                                        | `migrations/NNNN_nom.sql` (numéro suivant le dernier)                                                                                                                                                                                                                                                                                                                                                                               |
| Build                                                                          | `scripts/bundle.ts` (JavaScript de chaque page), `scripts/build.ts` (toute nouvelle page `.html` s'y ajoute, et dans `run_worker_first` de `wrangler.prod.jsonc`)                                                                                                                                                                                                                                                                   |
| Vérification TypeScript                                                        | `docs/LANGUAGES.md`, `tsconfig.json` (navigateur), `server/tsconfig.json` (serveur et relais), `types/`, `scripts/typescript.ts` (construction), `scripts/tsconfig.json` (outils), `scripts/typecheck.ts` (contrôle strict, aucun signalement)                                                                                                                                                                                      |
| Tests                                                                          | `tests/<sujet>.test.ts` (même nom que le module), navigateur `tests/compat/`, visuels `tests/visual/`                                                                                                                                                                                                                                                                                                                               |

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

- Un test : `node --test tests/<sujet>.test.ts`
- Mise en forme : `npm run format` (Prettier), jamais à la main
- Avant chaque push : `npm run check` (mise en forme + TypeScript + tests + build Workers + audit strict ; c'est le contrôle `check` de la CI)
- Tests navigateur et visuels : tournent dans la CI (`browser-compatibility`) ; refaire les références visuelles
  seulement sur GitHub (voir `DEPLOYMENT.md`).

## Règles de travail

- `CHANGELOG.md` s’écrit à la publication, dans une section `## vX.Y — date`, et alimente la page Nouveautés. Seulement ce qui se
  voit : vraie nouveauté, changement d’habitude, bug gênant ; 3 lignes au plus par version, une phrase courte chacune. Rien de
  visible : pas de section. Réservé aux admins : `### 🛠️ Pour les admins`, en dernier. Une seule communauté :
  `- **TDZ** · **Sujet** : …`. Le mois fini, ses versions deviennent un seul résumé `## Mois année` (décision de Nathan, 23/12/2026).
- Un correctif urgent autorisé en production passe par une branche `hotfix/*` depuis `main`, puis `main` est resynchronisée vers `dev`.
- Nouveau style : variables `var(--em-…)` de `styles/tokens.css`, pas de valeur brute.
- Bannière : une bande fine sur toutes les pages, ordinateur et téléphone (`styles/banner-media.css`).
- Un oubli dans un formulaire à étapes se dit sous le titre de l'étape, pas dans une fenêtre.
- Un changement visible sur l'accueil, la charte ou le tableau des équipages demande `[références visuelles]`
  dans un message de commit (voir `DEPLOYMENT.md`).

## Tester en local (sans toucher au dev)

`npm ci`, `LOCAL_HTTP=1 npm run build:workers`, `npx wrangler d1 migrations apply DB --local`,
`npm run seed:local`, puis `LOCAL_HTTP=1 npx wrangler dev --port 8787 --var APP_ORIGIN:http://localhost:8787
--var ADMIN_DISCORD_IDS:100000000000000001`. Sessions de démonstration : cookie `__Host-em_session` = 64 × `a`
(Max, admin) ou 64 × `b` (Leo, pilote), posé avec `document.cookie` depuis une page du site.
