# Charte Endurance Manager

La page `/charte` montre la référence visuelle. La charte s’applique à chaque communauté et à chaque simulateur.

Le plugin SimHub partage la base de cette charte avec sa propre particularité (« le cockpit ») : voir `DESIGN.md`
(« Le site et le plugin ») et `docs/direction-artistique.md` du dépôt `endurance-manager-plugin`. Une couleur commune
qui change ici se reporte dans `tools/charte/palette.txt` du plugin.

| Périmètre | Source de référence |
| --- | --- |
| Couleurs, espaces, arrondis, tailles de texte | `styles/tokens.css` |
| Styles du document et primitives globales | `styles/foundation.css` |
| Composition du CSS commun | `styles.css`, liens des pages HTML, `scripts/build.ts` |
| Personnalisation d’une communauté | `server/community-look.ts`, `styles/brand-theme.css`, variable `--community-accent` |
| Compatibilité des dispositions historiques | `styles/ux-refresh.css`, dans l’ordre de ses imports |

## Faire évoluer la cascade

- Une feuille de composant possède ses règles de taille, d’état et de responsive. Les compositions propres à un écran
  restent dans la feuille de la page. Utiliser les variables de la charte pour les valeurs communes.
- Pour alléger une surcharge historique, identifier d’abord le sélecteur qui l’emporte dans chaque état utile. Déplacer
  les règles en conservant leur ordre. Simplifier dans une étape distincte, avec une comparaison avant/après.
- La charte doit préserver l’accent de la communauté, le libellé et la couleur du type d’événement, les variantes de
  navigation, les états de focus et les cartes compactes, même lorsqu’une carte est seule.
- Le passage mobile se fait à 760 px. Contrôler 760 et 761 px, en plus des exemples habituels sur téléphone, PC
  et ultrawide. Comparer des thèmes différents, les accès pilote et organisateur, les listes vides ou chargées,
  les textes longs et les formulaires ouverts.
- Les comparaisons se font dans le même moteur, avec les mêmes données. Les commandes et références sont dans
  [DEPLOYMENT.md](../DEPLOYMENT.md). Un refactoring à rendu constant conserve les références visuelles de la CI.

## Consolidation des composants — décembre 2026

- Les dimensions sémantiques des boutons, filtres, puces et cartes sont maintenant définies dans `styles/tokens.css` ; les filtres de la semaine gardent leur rayon en pilule. Les hauteurs de 38 px (action compacte) et 40 px (action tactile) sont des références, pas une modification globale des anciens contrôles.
- Premier lot à rendu constant : menu Ajouter, rayon des boutons danger, cartes et puces de la semaine. Ne pas modifier le rendu, l'ordre de la cascade ni les exceptions communautaires pour réduire les compteurs CSS.
- Le test `design-token-guard.test.ts` plafonne désormais les valeurs couleur brutes et les surcharges `!important` sur l'ensemble des feuilles de `styles/` (hors `tokens.css`), avec un plafond strict à `0` pour toute nouvelle feuille. Abaisser les plafonds au fil des nettoyages vérifiés ; les tests visuels et comparaisons de styles restent indispensables.

## Habillage des Events TDZ

La Semaine, la Liste et l’en-tête de la fiche TDZ utilisent les accents des simulateurs sur le liseré et le fond diagonal. La Liste et la fiche reprennent les mêmes teintes LMU et iRacing que les Endurances. Le logo de l’admin reste entier dans le panneau dédié et garde ses proportions. Les pastilles indiquent le format et l’accès. Le Mois conserve sa légende par type. Gridfest et les streams gardent leurs visuels dédiés.
En Semaine et en Liste, le panneau photo des Endurances et le panneau des logos TDZ occupent toute la hauteur de la carte, avec un minimum de 104 px et une découpe de 10 px. Le contenu détermine la hauteur et la photo conserve son cadrage sans déformation. Les logos restent entiers. Les horaires, catégories et inscriptions sont à droite du visuel ; la Semaine conserve ses colonnes et la Liste une organisation par jour. La fiche détaillée et le calendrier Mois conservent leur présentation propre. La Liste affiche le circuit ou le nombre de manches, les horaires et les inscriptions. Les réglages des manches figurent sur la fiche.

Sur téléphone, les cartes Endurances et Events TDZ ouvrent leur fiche au premier appui. Le fond teinté des cartes TDZ est visible au repos. Sur ordinateur, le panorama des Endurances apparaît au survol à la souris.

Sur la fiche TDZ mobile, l’en-tête regroupe les pastilles, la date en ligne, le titre, le circuit et le départ autour du logo. Les réglages de la course apparaissent dans un bloc pleine largeur sous l’en-tête. Les cartes d’accueil et les autres formats de fiche suivent leurs dispositions propres.

## Time Attack (1er décembre 2026)

Les défis actifs et archivés regroupent le combo et son classement dans un cadre commun. Le bandeau conserve le logo TDZ et la signature Driver Academy ; la première image facultative est agrandissable au clic. Les cartes côte à côte alignent leurs bandeaux, boutons et classements sur PC ; sur téléphone elles sont empilées. La couleur du simulateur et le trait oblique sont conservés. L’onglet Gestion est réservé aux rôles existants. Les chronos restent saisis manuellement ; aucun changement de contrat API. Les variantes et conditions restent dans les champs existants.

### Bannières par simulateur (2 décembre 2026)

AMS2 et AC Rally utilisent les illustrations TDZ statiques en WebP, au format 3:1 non recadré (orange et violet). Elles sont affichées automatiquement dans les défis actifs et archivés, indépendamment des captures du combo. Les captures restent toutes disponibles dans la galerie ; le logo personnalisé n'est pas répété si le bandeau l'identifie déjà. Les autres simulateurs conservent leur visuel habituel, les cartes restent alignées sur ordinateur et empilées sur téléphone, avec une seule signature TDZ pour les défis du même mois. Le raccourci calendrier, la gestion et l'API restent inchangés.

Depuis le 23 décembre 2026, chaque simulateur nommé a son affiche (`images/time-attack/<sim>-time-attack.webp`, 1200 × 400, 120 Ko au plus) : LMU rouge et AC EVO vert fournis par Nathan ; iRacing bleu, Assetto Corsa jaune et ACC turquoise générés d'après les siennes. Le logo reste dans les 53 % de gauche, le combo se pose à droite. « Autre » n'a pas d'affiche : son nom s'écrit à la place. Seuls les simulateurs du mois ont un onglet.

### Création, gestion et classements (23 décembre 2026)

- **Créer** : une seule page. L'affiche se remplit pendant la saisie ; l'essentiel (simulateur, mois, circuit, voiture, DLC) est visible, le reste s'ouvre avec un bouton « + » (tracé, catégories, record, consignes, photos, et le texte Discord si les annonces sont actives). LMU et iRacing proposent leurs circuits et voitures. Le logo personnalisé n'existe plus : la colonne `logo` reste en base, sans être lue.
- **Gérer** : un défi par ligne sous son mois, actions dans « ⋯ » (Modifier, Corriger un chrono, Refaire en…, Supprimer sans chrono).
- **Catégories** (LMU) : un défi peut avoir un classement par catégorie, avec un meilleur chrono par pilote et par catégorie. Pas de record mondial dans ce cas. Verrouillé dès le premier chrono, comme le combo.
- **Récapitulatif** : les dix premiers et la ligne du pilote ; le classement complet est sur la page du simulateur et dans les archives.
- **Calendrier** : un encadré, une ligne par défi (circuit, simulateur, voiture, place du pilote). Toucher une ligne ouvre une petite fenêtre : affiche, podium (ou le meilleur de chaque catégorie), chrono du pilote, « Voir le classement » et « Saisir un chrono ». Sur téléphone, il est au-dessus des courses.

### Direction photo motorsport (3 décembre 2026)

Une capture promotionnelle issue de chaque simulateur, fixe, indépendante du combo, enregistrée localement (WebP 1200 × 400). Le cadrage 16:9 de la capture est conservé dans la partie droite (712 × 400), sur la gauche un panneau anthracite et la typographie HTML « TIME ATTACK / Driver Academy ». Accents cuivre AMS2 (#c78c57), violet désaturé AC Rally (#a68ebd), limités au liseré, au badge, au compte à rebours et aux interactions. Pas de néon ni d'illustration générative. Aucun accès aux sites sources lors de l'affichage. Conserver la galerie et les données de chaque combo. Sources promotionnelles (droits des éditeurs ; utilisation à confirmer avant production) :
- AMS2, Reiza Studios / Steam : https://cdn.akamai.steamstatic.com/steam/apps/1066890/ss_6d5b93efb2a3afde3bcaf87fa9d879a1e00633be.1920x1080.jpg?t=1638569628
- AC Rally, Supernova Games Studios / 505 Games / Kunos, galerie officielle : https://assettocorsa.gg/wp-content/uploads/ACR-EA-GENERAL-PR-86-1920x1080.jpg

#### Finition panoramique et lecture compacte

Les mêmes captures promotionnelles sont recadrées en 1200 × 400 plein cadre, sans génération ni montage d'éléments. Le titre reste en HTML sur un dégradé sombre côté droit : les voitures des deux captures se trouvent à gauche. Accents orange cuivre (#cf8a4b) et violet (#9565c4) un peu plus présents sur le bouton et le liseré, sans halo. Le nom complet du simulateur figure dans le bandeau, sans répétition du badge. La date complète et l'échéance sont réunies dans une ligne compacte (sauf si le résumé du mois les affiche déjà sur PC). Le tracé ou la spéciale suit le nom du circuit/rallye, puis la voiture. Les anciens combos AC Rally dont le titre contient explicitement « / Spécial(e) [de] … » sont séparés uniquement à l'affichage quand aucun tracé dédié n'existe ; aucun changement D1 ni de chronos. Les champs renseignés ont priorité, les autres titres restent intacts. Les sources et réserves de droits mentionnées ci-dessus restent applicables.

### Classements communautaires et navigation (3 décembre 2026)

La refonte ergonomique demandée remplace l’alignement forcé des cartes et les signatures répétées ci-dessus : identité TDZ unique, onglets soulignés, mois et échéance communs sur tous les écrans. Chaque défi conserve son bandeau photographique existant et affiche les informations du combo, le classement intégral, puis la saisie du chrono. Les cartes ont une hauteur indépendante ; la grille s’adapte à la place disponible. Les raccourcis sticky sont des liens de défilement sans filtrage, avec le nombre réel de pilotes par défi et un retour en haut. Leur décalage suit la hauteur de la navigation du site.

Les avatars réutilisent uniquement les données de profil disponibles et le cookie Discord du pilote connecté ; les initiales remplacent une image absente ou inaccessible. L’API Time Attack actuelle ne transmet pas les avatars des autres pilotes et la table `users` ne les stocke pas : aucun appel Discord, champ D1 ni chargement de profil supplémentaire n’est introduit. Un helper commun conserve aussi le comportement du menu de compte. Les classements restent sans pagination, accordéon ou défilement interne ; l’accès rapide à la saisie apparaît à partir de dix pilotes. Le tri, les écarts, les permissions, la saisie, la galerie et les annonces conservent leurs contrats.

Validation ciblée : `tests/compat/time-attack-ergonomics.spec.ts` couvre les listes vides, un à trois défis, zéro à cinquante pilotes, textes longs, avatars et initiales, ligne personnelle, raccourcis, saisie/amélioration et archives, de 320 à 1440 px. Les parcours existants couvrent la gestion et les images ; les tests API couvrent notamment les permissions et le changement de mois.

### Libellés des badges LMU

Dans les cartes Semaine/Liste, les catégories Hypercar, LMP3, GT3 et GTE sont identifiées par leur visuel seul. Les catégories LMP2 gardent le marquage P2 suivi de ELMS ou WEC ; Innovative conserve IC et son nom. Les logos ont une hauteur commune de 20 px (18 px dans les cartes les plus étroites), conservent leurs proportions et restent visibles même lorsque les colonnes PC se resserrent. Les autres cartes et résumés d'inscription reprennent les mêmes libellés, et les compteurs d'inscrits sont conservés. Les noms complets restent dans les données, filtres, formulaires, textes alternatifs et infobulles. Les visuels LMU existants sont conservés sans nouvelle recoloration ni substitution ; la provenance fichier par fichier n'a pas été confirmée.

Les cartes Semaine/Liste privilégient des appellations compactes mais explicites pour les circuits LMU/iRacing : aucun sigle cryptique comme « VIR », les éléments distinctifs sont conservés (Virginia International, Watkins Glen GP/Short, Indianapolis Road). Pour LMU, chaque tracé officiellement distinct possède sa propre entrée et son propre libellé : variantes de Bahreïn, COTA National, Fuji Classic, Imola/Portimão/Spa ELMS, Le Mans Mulsanne, Monza Curva Grande, Paul Ricard, Sebring School, Silverstone et Spa Endurance. Les noms suivent la terminologie officielle du jeu plutôt que des appellations supposées comme « Spa GP ». Les sponsors ou formulations administratives peuvent être retirés lorsque le circuit reste identifiable. Le nom complet reste dans l’infobulle et dans la fiche ; les circuits saisis librement ne sont adaptés que lorsqu’ils correspondent exactement à un nom connu. Sur PC, le visuel occupe au plus un tiers de la carte (max. 132 px), la durée garde sa place en haut à droite, et les catégories conservent leurs marques compactes sans masquer de classe. Les pictogrammes météo sont placés près des horaires de course, avec le libellé précis des conditions (sec n’implique pas ciel dégagé) et aucune icône si la météo n’est pas renseignée. Les hauteurs restent naturelles.

### Cartes calendrier responsives — 17 décembre 2026

Le composant partagé Semaine/Liste conserve les photos en diagonale, logos de classes LMU et badges communautaires. Sur une carte de plus de 680 px, l'identité et les catégories, les horaires et les inscriptions occupent trois colonnes sous l'en-tête commun. En dessous, les zones se suivent en hauteur naturelle ; aucune hauteur n'est alignée par JavaScript. Les événements affichent le nombre de participants confirmés, sans jauge, capacité ni places restantes ; le nombre de pilotes et d'équipages d'une endurance est un total distinct du statut personnel (« Tu es sans équipage » uniquement si aucun départ de la carte ne comporte un équipage pour ce pilote). Les règles de ce composant sont consolidées dans `styles/pilot-calendar.css`. La lecture seule du calendrier ne modifie ni les données ni les règles d'inscription existantes.

Les références visuelles Semaine/Liste sont régénérées sur la branche de travail lors d'une évolution volontaire de la disposition. Les assertions de hauteur tiennent compte de l'arrondi au pixel entier du DOM (tolérance maximale de 0,5 px), sans assouplir les contrôles de débordement.

Les variantes peuvent partager la photographie du circuit, indépendamment de leur identifiant. Un plan de piste n’est partagé que si le parcours est identique ; à défaut de plan vérifié pour une géométrie distincte, le visuel neutre est utilisé. Les références visuelles des cartes sont mises à jour pour les nouveaux libellés sans réduire les exigences de lisibilité.

### Vue Semaine PC — 17 décembre 2026

Sur ordinateur, les colonnes de la semaine grandissent en hauteur naturelle (sans plafond `452 px` ni barre de défilement interne), les 7 jours restent sur une ligne jusqu’à 960 px et les jours vides occupent un poids réduit (`0,3fr`, `min-width: 76 px`) dès qu’un jour est occupé. Les en-têtes des 7 jours restent alignés (compteur discret dès deux courses, libellé « Aujourd’hui » masqué visuellement sous 155 px de colonne tout en conservant la mise en avant cyan). Le bouton de retour à la semaine courante se place à gauche des flèches pour ne pas les décaler ; une semaine vide ou filtrée affiche un bandeau avec action rapide. Dans les cartes Semaine PC, l’horaire de départ passe en 14 px gras (`13 px` sous 255 px), le visuel garde un plancher de 52 px, les cartes TDZ/Stream conservent leur filet diagonal coloré et le survol panorama assure le contraste de toutes les métadonnées. Sous 1815 px, les encadrés de `.home-side` s’égalisent en hauteur ; au-delà de 1815 px, ils passent en colonne latérale de 260 px. Tous suivent le même gabarit `.side-box` (23 décembre 2026) : titre et lien « Tout voir » en tête, lignes de 48 px, trois au plus (`SIDE_LINES`), aucun encadré vide.

### Vue Liste PC enrichie — 17 décembre 2026

La vue Liste se distingue de la Semaine sur ordinateur (`> 680 px`) comme briefing détaillé de la semaine, sans requête API supplémentaire ni changement sur téléphone :
- Colonne de date `sticky` à gauche avec formatage français (`1er` du mois), compteur de courses, compte à rebours du jour courant et atténuation des jours passés ; bandeau d’état vide cohérent avec la Semaine (« Effacer les filtres » ou « Voir la semaine suivante → »).
- Encadrés pilote (`.home-side` : « Ta prochaine course » ou « Mes courses », Time Attack, « Équipages à former », après-course) conservés en vue Liste, en colonne latérale de 260 px dès `1320 px` (ou en ligne équilibrée en dessous) et largeur plafonnée (`1180 px` sans panneau latéral).
- Cartes Liste PC (`> 680 px`) structurées par de discrets séparateurs verticaux, colonne de droite alignée sous la durée, et enrichies des données déjà chargées : nombre d’inscrits par catégorie, inscrits par créneau lorsqu’il y a plusieurs départs, état des équipages (`ouverts` / `pilotes seuls`), voiture dans la puce personnelle, badge de type (`Spéciale`, `Championnat`, `Privée`), libellé/séquence météo, réglages clés d’endurance (limites, pneus, grille, partage du volant) et format des sessions ou circuits des manches sur les Events solo (remplace la mention antérieure réservant ces réglages à la seule fiche sur PC ; le téléphone reste compact).
- Les anciennes règles CSS `.tdz-agenda button.race-card` / `.agenda-endurance` sont retirées de `styles/pages/weekly-calendar.css` (plafond `!important` ramené à `0` dans `design-token-guard.test.ts`).

### Vue Mois PC et téléphone — 17 décembre 2026

La vue Mois partage désormais le même seuil responsive (`760 / 761 px`) et la même structure d’en-tête que Semaine et Liste (sélecteur de vue, onglets de la saison, bouton Ajouter sur la première ligne ; barre de filtres en dessous) tout en conservant intégralement le découpage par saison configurable (1 à 12 mois).
- Repères temporels : l’année du mois affiché figure dans la barre de période (`2026` sur PC, `Déc. 2026` sur téléphone) et un raccourci « Ce mois-ci » apparaît dès que l’on quitte le mois courant (lien sur PC, appui sur le libellé du mois sur téléphone).
- Cases PC : les badges communauté/Officielle utilisent le format compact (`16 px`), la coche d’inscription `✓` s’intègre dans la ligne méta (sans chevauchement) et couvre aussi les courses passées en filtrant par jour ; une endurance multi-départs dont un seul départ est streamé conserve sa couleur simulateur et sa durée avec un repère `📺` (le détail du stream reste affiché dans `.cal-side`).
- Cases téléphone : jusqu’à 2 lignes compactes en police condensée timing (`--em-font-condensed`) + `+N`, horaire de début seul (sans plage tronquée), coche `✓` en flux sans collision et légende compacte visible sous la grille (avec le lien « Saison » des organisateurs intégré à droite). Le panneau `.cal-side` réutilise les vrais logos Gridfest/Stream et défile proprement au-dessus de `.tab-bar` dès que la largeur passe sous `1100 px`.


### Vue Mois — consolidation du 18 décembre 2026
La grille conserve deux gabarits (photo/logo illustré si un événement, compact pour deux), deux événements puis compteur exact. Une endurance conserve toujours sa couleur simulateur et sa durée, avec son nombre total de départs et un repère stream. Le détail du jour réutilise le composant Semaine/Liste ; il se place dans une colonne latérale dès 1200 px de largeur utile, sinon sous le mois entier, jamais entre deux semaines (Nathan, 22 décembre). Afficher en priorité les streams et endurances streamées, sans les dupliquer. Sur téléphone, préserver les durées, heures, compteurs, repères et zones tactiles avant les titres (noms complets dans le détail). Les dates à confirmer restent à part. Les regroupements et les associations stream/départ sont partagés entre les vues.

### Comparaison temporaire Mois V4 — dev uniquement (18 décembre 2026)
Un bouton de comparaison « Mois V4 » apparaît sous les filtres du Mois sur dev/dev2 (et localhost pour les tests), sans ajouter un quatrième onglet à la barre compacte, sans modifier la vue initiale ni persister le choix expérimental. Même événements, ordre streams, photos et cartes complètes. Cases PC : titre, circuit connu, catégories, durée distincte du nombre de départs, effectifs et repère stream. Téléphone : photo/logo, titre lisible, durée/heure et nombre de départs, repère catégorie ; le détail reste complet. Le panneau reste latéral sur grand écran, mais suit le mois entier sous le seuil de largeur utile. L'expérience est à valider avant toute décision de production.
