# Endurance Manager

Application web de gestion de courses d’endurance simracing : événements, inscriptions pilotes, disponibilités heure par heure, préférences de voitures, équipages et rôles d’organisation.

## Accès et droits

Chaque communauté a son propre site (`<communauté>.endurance-manager.app`), réservé aux membres de son serveur Discord. Il n’y a pas d’inscription sans compte : on se connecte avec Discord, et les droits viennent des rôles Discord du membre, réglés par les administrateurs de la communauté dans l’administration du site.

| Droit | Ce qu’il permet |
| --- | --- |
| Accès Endurance Manager | Entrer sur le site de la communauté (sans lui, rien n’est visible) |
| Endurances | S’inscrire aux endurances, créer ou rejoindre un équipage |
| Events OPEN / Events SAFE | S’inscrire aux événements solo de chaque type |
| Équipages | Gérer tous les équipages et leurs pilotes |
| Fiches combo | Voir les fiches combo LMU et le mur des stands |
| Administrer | Tous les droits, plus les réglages, les rôles, les modules et Discord |

Les permissions sont toujours vérifiées côté serveur. Un pseudo seul ne donne aucun droit. Les gestionnaires de la plateforme (`ADMIN_DISCORD_IDS`) ont tous les droits partout.

## Architecture actuelle

- Frontend statique en JavaScript ES modules, sans bundler ; `npm run build:workers` rassemble les CSS dans `public/app.css` (commun) et `public/page-*.css` (pages à part).
- API et pages sur Cloudflare Workers (`server/worker-with-migrations.mjs`), fichiers statiques servis par Workers Static Assets.
- Une base Cloudflare D1 par environnement : `endurance-manager-prod`, `endurance-manager-dev`, et `fmt-endurance` en local.
- Authentification Discord (OAuth, portée `identify`) ; bot Discord pour les fils, vocaux, récaps et annonces.
- Mur des stands en direct par un relais sur un second compte Cloudflare (voir `DEPLOYMENT.md`).
- Catalogue catégories, voitures et circuits partagé entre le front et le serveur.

Les horaires sont interprétés en heure de Paris. Les inscriptions se verrouillent au départ. Un pilote peut proposer plusieurs catégories sur le même départ ; lorsqu’il est affecté à un équipage, la catégorie de cet équipage devient celle retenue.

## Annonces de stream

Les organisateurs autorisés à créer un événement ont l’onglet **Planning** (`server/planning.mjs`), partagé par ceux de la communauté : le mois exact, « ＋ » sur chaque jour (créer pour sa communauté, participer à une course du jour LMU ou iRacing, stream libre), et des events pas publiés, visibles des seuls admins. « Publier » ne touche que les events cochés, tout de suite ou à l’heure choisie, toujours avant leur premier départ. Chaque streamer garde sa chaîne (nom, liens, logo, heures habituelles : table `streamer_profiles`) et un event peut être préparé pour un autre streamer, qui en devient le créateur une fois en ligne. Une course LMU Solo (Daily, Hebdo, championnat) s’annonce même sans le module « Courses Solo LMU », qui n’ouvre que l’onglet des pilotes ; seules les participations annoncées entrent dans le calendrier. Le nom du streamer, le simulateur/jeu/activité et la description sont libres et facultatifs. Une course peut préciser son heure de départ indépendamment du début du stream. Les anciens streams LMU et iRacing conservent leurs horaires et leur recherche d’équipage.

Le streamer peut importer, remplacer ou retirer un logo PNG, JPEG ou WebP de 5 Mo maximum. Le navigateur le redimensionne sans recadrage et le compresse ; le serveur vérifie le format et la taille avant de le conserver dans les détails de l’événement. Les initiales remplacent un logo absent ; les anciens streams sans nom gardent leur micro. La carte native du calendrier sert aussi d’aperçu dans le formulaire.

## Développement et contrôles

```bash
npm install
npm test
npm run check
```

`npm run check` exécute la vérification TypeScript, les tests, le build Workers et l’audit strict du dépôt.

Le code CSS reste modulaire dans le dépôt, mais `npm run build:workers` rassemble les feuilles dans `public/app.css`, partagé par toutes les pages, plus un petit `public/page-<nom>.css` pour les pages dont les styles ne servent nulle part ailleurs (fiches combo, mur des stands, aide, charte, diagnostics) : `PAGE_ONLY` dans `scripts/build.mjs`. Une feuille n’y entre que si les styles calculés des autres pages ne changent pas. Les fonctions non essentielles au premier écran, comme l’aide, sont chargées à la demande.

## Déploiement

Cloudflare (Workers Builds) déploie tout seul : la branche `dev` sur https://dev.endurance-manager.app (`wrangler.dev.jsonc`), la branche `main` sur https://endurance-manager.app (`wrangler.prod.jsonc`). Chaque build applique d’abord les migrations D1 de sa propre base.

`wrangler.jsonc` est la configuration **locale** (`wrangler dev`). Aucune commande du dépôt ne déploie la production. À la main, seul le dev se déploie, avec sa configuration explicite :

```bash
npm run deploy:dev
```

Les variables Discord sont configurées dans Cloudflare. `DISCORD_CLIENT_SECRET` doit rester un secret Cloudflare et ne doit jamais être ajouté au dépôt.

Voir `DEPLOYMENT.md` pour le déploiement Cloudflare et les règles de maintenance.
