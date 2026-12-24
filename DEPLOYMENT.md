# Déploiement Endurance Manager

## Environnements

- `dev` -> `https://dev.endurance-manager.app` (et `dev2.endurance-manager.app`, 2e communauté de test)
- `main` -> `https://endurance-manager.app`

Les deux environnements utilisent des Workers et des bases D1 distincts.

## Règle de travail

1. Toute modification fonctionnelle est développée sur `dev` ou sur une branche temporaire fusionnée dans `dev`.
2. La version DEV est testée sur `dev.endurance-manager.app`.
3. La production est publiée uniquement avec une Pull Request `dev -> main`.
4. Les contrôles GitHub doivent être verts avant fusion.
5. Après fusion, Cloudflare déploie `main` vers `endurance-manager.app`.
6. Le workflow Browser compatibility contrôle ensuite le domaine correspondant à la branche.

## Charte et tests visuels

La [charte et les règles de cascade](docs/DESIGN_SYSTEM.md) décrivent les fichiers de référence et les états à vérifier.

Le style du site a des valeurs de référence (couleurs, tailles, arrondis, espacements) dans `styles/tokens.css`.
Les nouveaux styles utilisent ces variables (`var(--em-…)`), jamais une valeur brute. La page `/charte` montre les
composants avec ces valeurs.
La cascade finale est assemblée par `styles/ux-refresh.css` dans l'ordre de ses imports. Pour une retouche,
modifier la règle dans la feuille du composant et vérifier le rendu avant/après. Les feuilles sont toujours
assemblées dans `app.css` au build, sans requêtes CSS supplémentaires.
La bannière a la même taille sur toutes les pages : une bande fine, sur ordinateur (`--em-banner-height-thin`)
comme sur téléphone (`--em-banner-height-phone`) ; seul le mur des stands garde sa bande extra-fine.
La couleur d'une communauté remplit les boutons avec `--em-accent-fill` et `--em-on-accent`, et écrit les textes avec
`--em-accent` (éclaircie si besoin, `shared/accent.ts`) ; ce qui est choisi prend `--em-chosen`. Jamais de turquoise en dur.

Les tests visuels (`tests/visual`, `npm run visual:test`) comparent la charte, l'accueil et le tableau des équipages
à leurs captures de référence (`tests/visual/__screenshots__`), sur ordinateur et téléphone. Ils tournent dans le
contrôle « browser-compatibility » : une mise en page qui bouge sans le vouloir le fait échouer, et le rapport
joint au contrôle montre l'avant, l'après et la différence.

Quand le changement est voulu, refaire les captures de référence sur GitHub (pas en local : le rendu diffère d'une
machine à l'autre) :
1. mettre `[références visuelles]` dans le message d'un commit de la branche de travail (ou Actions ›
   « Références visuelles » › Run workflow sur la branche) ;
2. le workflow refait les captures et les ajoute à la branche (commit « Références visuelles mises à jour ») ;
3. pousser ensuite un commit sur la branche pour relancer les contrôles de la PR (un commit du bot ne les relance pas).

Si une CI de la PR a déjà produit des écarts sur un changement visuel intentionnel, on peut éviter ce double aller-retour :
examiner chaque triplet `-expected.png` / `-actual.png` / `-diff.png` de son rapport GitHub, vérifier que les captures
`expected` correspondent exactement aux références de la branche et que le rapport couvre le SHA de la modification.
Reprendre, sans les réencoder, uniquement les fichiers `actual` des écarts voulus dans `tests/visual/__screenshots__`.
Ne jamais accepter un écart inexpliqué ni modifier les seuils pour faire passer la CI. Conserver les références des
scénarios qui n'ont pas changé ; vérifier de nouveau tous les contrôles après le commit.

Pour un échec d'installation de navigateur causé par la synchronisation d'un miroir Ubuntu, la CI réessaie uniquement
la préparation du navigateur (au maximum trois tentatives, avec attente progressive). Les scénarios et les comparaisons
visuelles ne sont ni ignorés ni assouplis.

### Comparaison locale de la cascade

Le script `scripts/css-compare.ts` utilise la base de démonstration locale (voir `CLAUDE.md`).
Capturer le même scénario et la même base avant et après. Par exemple, dupliquer la commande avec
`APRES.json` et un autre répertoire de captures après avoir reconstruit et redémarré le Worker local.

```sh
CSS_COMPARE_BROWSER=chromium CSS_COMPARE_VIEWPORTS=320x844,390x844,760x900,761x900,1366x900,3440x1440 \
CSS_COMPARE_SCREENSHOTS=/tmp/em-css-avant node scripts/css-compare.ts snap AVANT.json
node scripts/css-compare.ts diff AVANT.json APRES.json
```

On peut aussi utiliser `firefox` ou `webkit` après installation du navigateur Playwright correspondant.
Comparer chaque moteur à lui-même, avec les mêmes options. Les captures locales et les fichiers JSON
restent hors du dépôt. Un parcours manquant ou un écart de style ou de dimensions fait échouer le diff.

## Configurations Cloudflare

### DEV

Configuration : `wrangler.dev.jsonc` (Worker `endurance-manager-dev`, base D1 `endurance-manager-dev`).

Cloudflare Workers Builds déploie ce Worker à chaque push sur la branche **dev** :
- Branch control : `dev` (si le site de test ne bouge plus, vérifier ce réglage en premier : il est resté sur l'ancienne branche `communautes` du 30/09 au 04/10) ;
- Build command : `npm run build:workers` ;
- Deploy command : `npx wrangler d1 migrations apply DB --remote --config wrangler.dev.jsonc && npx wrangler deploy --config wrangler.dev.jsonc`.

Chaque build apparaît sur le commit dans GitHub sous le nom « Workers Builds: endurance-manager-dev ».

### PROD

Configuration : `wrangler.prod.jsonc`

La base D1 PROD est `endurance-manager-prod` et `APP_ORIGIN=https://endurance-manager.app`.

## Relais du mur des stands

Le direct du mur des stands (plugin SimHub du pilote au volant, pages des coéquipiers) passe par un relais déployé à part :
`relay/worker.ts`. Il ne garde que les salons (`LiveRoom`, `server/live.ts`) et n'ouvre la porte qu'avec un laissez-passer
de quelques minutes signé par le site (`shared/relay-pass.ts`).

| Relais | Fichier | Worker | Adresse | Branche |
| --- | --- | --- | --- | --- |
| Prod | `wrangler.relay-prod.jsonc` | `endurance-manager-relais` | `relais.endurance-manager.app` | `main` |
| Dev | `wrangler.relay-dev.jsonc` | `endurance-manager-relais-dev` | `relais-dev.endurance-manager.app` | `dev` |

**Un déploiement peut couper les connexions en cours.** Chaque relais ne se reconstruit donc que si un de ses fichiers
change. Dans Cloudflare : Worker → Settings → Build → Build watch paths, « Include paths » :

```
relay/*, server/live.ts, server/fail.ts, shared/live.ts, shared/relay-pass.ts
```

`tests/relay-pass.test.ts` refuse un import du relais absent de cette liste : la mettre à jour ici, puis dans Cloudflare.
Le fichier `wrangler.relay-*.jsonc` du relais s'y ajoute. Cloudflare ignore ce filtre pour un envoi de 20 commits ou plus.

Installer un relais (Workers Builds, dépôt du site) :
1. Créer le Worker du tableau : build vide, déploiement `npx wrangler deploy --config <fichier du tableau>`, builds d'aperçu
   désactivés. La branche n'est pas demandée : le premier build part de `main`.
2. Dans ses réglages, choisir la branche du tableau. Laisser `*` jusqu'au premier déploiement réussi, puis poser le filtre
   ci-dessus, **une étiquette par chemin** (collés ensemble, ils n'en font qu'un et rien ne se reconstruit).
3. Poser la variable secrète `RELAY_SECRET` (32 caractères au moins), la même sur le relais et sur son site.
Ne pas fusionner la PR que Cloudflare propose pour changer `name` dans `wrangler.jsonc` : elle vise le mauvais fichier.

Le site donne l'adresse `RELAY_URL` (variable de son `wrangler.*.jsonc`) : ne la poser qu'une fois le relais en ligne.
Sans `RELAY_URL` ou sans `RELAY_SECRET`, le plugin et les pages se connectent au site : c'est le retour en arrière si un
relais a un souci. Le plugin n'accepte que `*.endurance-manager.app` et l'ancien relais, retiré (`src/LiveShare.cs`).
Le site de test garde des salons à part (`dev:<communauté>`).

## Configurations Wrangler

| Utilisation | Fichier | Worker | Origine | Base D1 |
| --- | --- | --- | --- | --- |
| Local | `wrangler.jsonc` | `endurance-manager-local` | `http://localhost:8787` | `fmt-endurance` |
| Dev | `wrangler.dev.jsonc` | `endurance-manager-dev` | `https://dev.endurance-manager.app` | `endurance-manager-dev` |
| Prod | `wrangler.prod.jsonc` | `endurance-manager-prod` | `https://endurance-manager.app` | `endurance-manager-prod` |
| Relais | `wrangler.relay-*.jsonc` | voir « Relais du mur des stands » | | aucune |

`wrangler.jsonc` est la configuration **locale** : elle ne doit jamais servir à déployer. Aucune commande du dépôt ne déploie la production ; à la main, seul `npm run deploy:dev` existe, et il nomme `wrangler.dev.jsonc` pour les migrations comme pour le Worker.

La prod liste ses pages dans `run_worker_first` (une adresse inconnue reçoit `404.html` sans réveiller le Worker) ; le dev fait tout passer par le Worker. Un test vérifie que chaque page `.html` du dépôt est bien listée en prod.

Le cookie de session de la prod vaut pour tout le domaine (`Domain=.endurance-manager.app`) et le navigateur l’envoie aussi au dev : le Worker de dev le retire de chaque requête.

## Règles de maintenance

- Outils à version fixée : Wrangler et les autres dans `package.json` (`npx wrangler` prend donc celui du dépôt, dans la CI comme dans Cloudflare), actions GitHub par leur empreinte. Dependabot propose les mises à jour vers `dev`, une fois par mois.
- Ne pas ajouter une nouvelle feuille ou un nouveau module seulement pour corriger une couche précédente : corriger la source active. `styles/ux-refresh.css` reste la dernière couche du build.
- Réutiliser les données déjà affichées avant d’ajouter un nouvel appel `/api/events`.
- Charger à la demande ce qui n’est pas sur le parcours principal (l’aide par exemple).
- Ne pas ajouter de migration destructive ; ne jamais recréer une base D1.
- Conserver la validation serveur, les droits, les cookies sécurisés, la limitation de débit et les versions optimistes (409).
- Images : la bannière principale reste sous 300 Ko ; un logo s’enregistre à la taille où il est affiché.

## Données

Ne jamais copier automatiquement la base DEV vers PROD. Les migrations de schéma sont partagées dans `migrations/`, mais les données utilisateur restent propres à chaque environnement.
