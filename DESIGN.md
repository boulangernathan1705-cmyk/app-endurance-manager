---
name: ENDURANCE MANAGER
description: Organiser les endurances et les events LMU et iRacing d'une communauté Discord.
colors:
  night-bg: "#07090a"
  panel: "#111315"
  panel-raised: "#171a1d"
  steel-border: "#292d31"
  text: "#eef3f2"
  text-strong: "#ffffff"
  muted: "#9aa6aa"
  faint: "#5f6a6e"
  community-cyan: "#52d3d8"
  pit-green: "#3ecf8e"
  caution-amber: "#e7b653"
  flag-red: "#e4483d"
  flag-red-text: "#ff8b82"
  kind-lmu: "#e5484d"
  kind-iracing: "#4f74d8"
  kind-event: "#f3b33d"
  kind-open: "#52d3d8"
  kind-safe: "#e9bb5f"
  kind-bouloules: "#ef8197"
  kind-gridfest: "#f47c57"
  kind-stream: "#a970ff"
  kind-acrally: "#c45ad6"
  kind-ams2: "#f0892a"
  record: "#e9c46a"
typography:
  headline:
    fontFamily: "Arial, Helvetica, sans-serif"
    fontSize: "30px"
    fontWeight: 700
  title:
    fontFamily: "Arial, Helvetica, sans-serif"
    fontSize: "19px"
    fontWeight: 700
  card-title:
    fontFamily: "Arial, Helvetica, sans-serif"
    fontSize: "17px"
    fontWeight: 850
    lineHeight: 1.15
  body:
    fontFamily: "Arial, Helvetica, sans-serif"
    fontSize: "14.5px"
    fontWeight: 400
  small:
    fontFamily: "Arial, Helvetica, sans-serif"
    fontSize: "13px"
    fontWeight: 800
  label:
    fontFamily: "Arial, Helvetica, sans-serif"
    fontSize: "11.5px"
    fontWeight: 800
    letterSpacing: "0.12em"
  telemetry:
    fontFamily: "JetBrains Mono, ui-monospace, Consolas, monospace"
    fontSize: "13px"
    fontWeight: 400
rounded:
  button: "4px"
  sm: "9px"
  md: "12px"
  lg: "14px"
  pill: "999px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "24px"
components:
  button-primary:
    backgroundColor: "{colors.community-cyan}"
    textColor: "{colors.night-bg}"
    rounded: "{rounded.button}"
    padding: "8px 13px"
    height: "38px"
  button-secondary:
    backgroundColor: "{colors.panel-raised}"
    textColor: "{colors.text}"
    rounded: "{rounded.button}"
    padding: "8px 13px"
    height: "38px"
  button-danger:
    backgroundColor: "#3f1b1a"
    textColor: "#ffd8d2"
    rounded: "{rounded.button}"
    padding: "8px 13px"
    height: "38px"
  button-next-race:
    backgroundColor: "{colors.caution-amber}"
    textColor: "#111111"
    rounded: "{rounded.sm}"
    padding: "8px"
    height: "38px"
  filter-chip:
    backgroundColor: "{colors.panel-raised}"
    textColor: "{colors.text}"
    typography: "{typography.small}"
    rounded: "{rounded.pill}"
    padding: "7px 13px"
    height: "36px"
  filter-chip-active:
    backgroundColor: "#1f5f64"
    textColor: "#eaffff"
    rounded: "{rounded.pill}"
  status-chip:
    textColor: "{colors.pit-green}"
    rounded: "7px"
    padding: "2px 7px"
  race-card:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.text}"
    rounded: "10px"
  day-column:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.md}"
  next-race-panel:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.lg}"
    padding: "12px"
---

# Design System: ENDURANCE MANAGER

Ce fichier décrit ce que le code montre aujourd'hui. Les valeurs de référence restent dans `styles/tokens.css`
(variables `--em-…`) et la page `/charte.html` ; si les deux divergent, `tokens.css` gagne et ce fichier se met à jour.

## Overview

**Creative North Star: "Le stand de nuit"**

Le site ressemble au muret des stands pendant une course de nuit : un fond presque noir, des panneaux sombres posés
dessus, et peu de couleurs qui ont toutes un sens. Le cyan dit « c'est ta communauté, c'est cliquable » ; le vert,
l'ambre et le rouge disent l'état, comme des feux ; chaque type de course garde sa propre couleur partout (semaine,
accueil, cartes, Discord). Rien n'est décoratif sauf un fond de lignes de circuit très atténué.

La densité est celle d'un outil : beaucoup d'informations par écran, mais lues d'un coup d'œil. Les textes sont
courts, les titres en gras très appuyé (800 à 900), les horaires en gros. L'information du jour passe d'abord. Le
pilote est servi avant l'organisateur.

L'interface est la même pour toutes les communautés ; seules la couleur d'accent et la bannière changent. Gridfest est
la seule exception autorisée à la charte.

### Le site et le plugin

Direction commune, avec la particularité de chacun (Nathan, 12/12/2026). Commun : thème sombre, une couleur = un sens,
une couleur fixe par type de course, données brutes sans conseil, textes courts, même nom et même logo, grille de 4 px.
Le site garde « le stand de nuit » (ce fichier) ; le plugin SimHub a sa particularité, « le cockpit » (palette du mur
des stands, code performance, Chakra Petch et JetBrains Mono). Les couleurs communes partent de `styles/tokens.css` ;
le plugin les copie et les contrôle. Référence : `docs/direction-artistique.md` du dépôt `endurance-manager-plugin`.
Chartes lisibles dans Claude : Site https://claude.ai/artifact/5RsWTH6o2GyTR8rwVRHzpM · Plugin
https://claude.ai/artifact/4tr5odXTWD9byq6AVNpGzg

**Key Characteristics:**
- Thème sombre unique, pas de mode clair.
- Une couleur = un sens (communauté, état, type de course), jamais décorative.
- Typographie système (Arial), poids très gras pour les noms et les heures.
- Cartes alignées en grille, coins doucement arrondis, bordure fine.
- Bannière de communauté en bande fine sur toutes les pages.

## Colors

Une nuit froide et neutre, éclairée par l'accent de la communauté et des couleurs d'état franches.

### Primary
- **Cyan de communauté** (`community-cyan`, `--em-accent`) : couleur de la communauté sur son sous-domaine
  (`--community-accent`), cyan par défaut. Bouton principal « M'inscrire », filtre actif, jour courant, focus clavier,
  liens d'action. C'est la seule couleur « marque » de l'interface.

### Secondary
- **Ambre de prudence** (`caution-amber`, `--em-warn`) : attention (« 2 places restantes », « En attente ») et
  encadré « Ta prochaine course » avec son bouton « Voir la course ».

### Tertiary
- **Vert des stands** (`pit-green`, `--em-ok`) : confirmé, inscrit, « En place ».
- **Rouge drapeau** (`flag-red`, `--em-danger`) : « Me désinscrire », erreurs, « Sans équipage ». Sur fond sombre,
  le texte rouge utilise `flag-red-text` (`--em-danger-text`) pour rester lisible.

### Neutral
- **Fond de nuit** (`night-bg`, `--em-bg`) : fond de page.
- **Panneau** (`panel`, `--em-panel`) et **panneau relevé** (`panel-raised`, `--em-panel-2`) : cartes, colonnes,
  fenêtres ; le second pour un niveau au-dessus.
- **Bordure acier** (`steel-border`, `--em-border`) : bordures 1px et séparateurs.
- **Texte** (`text`), **texte fort** (`text-strong`, noms de course et heures), **discret** (`muted`, méta, libellés),
  **effacé** (`faint`, passé, désactivé).

### Couleurs de type de course
`kind-lmu` rouge, `kind-iracing` bleu, `kind-event` or, `kind-open` cyan, `kind-safe` sable, `kind-bouloules` rose,
`kind-gridfest` orange, `kind-stream` violet (`--em-kind-*`). Elles marquent le point des filtres, la teinte du
dégradé d'une carte et les puces de type.
Time Attack : `kind-acrally` violet et `kind-ams2` orange marquent chaque simulateur (onglet, tour, barres d'écart) ;
`record` (or) est réservé au World Record. Les chronos s'écrivent en Barlow Condensed (`--em-font-condensed`).

### Named Rules
**La règle du feu.** Vert, ambre et rouge ne servent qu'à dire un état. Jamais pour décorer, jamais pour un titre.

**La règle de la couleur fixe.** Un type de course a une seule couleur, la même sur le site, l'affiche du jour et le
calendrier Discord. On ne crée pas de nouvelle couleur de type sans l'ajouter à `tokens.css` et à `/charte`.

**La règle de l'accent emprunté.** Le cyan est la couleur de la communauté, pas celle du site : tout ce qui est
« accent » passe par `var(--em-accent)` pour suivre la couleur de chaque club.

## Typography

**Display Font:** Arial (avec Helvetica, sans-serif)
**Body Font:** Arial (avec Helvetica, sans-serif)
**Label/Mono Font:** JetBrains Mono, seulement sur le mur des stands (avec Chakra Petch pour ses titres)

**Character:** Une police système neutre, rendue expressive par le poids : noms et horaires en 850-900, le reste en
regard. Elle charge instantanément et ne coûte aucune requête.

### Hierarchy
- **Headline** (700, 30px) : titre de page.
- **Title** (700, 19px, `--em-text-xl`) : titre de section.
- **Card title** (850, 17-18px, `--em-text-lg`) : nom de course dans un encadré, nom de la prochaine course.
- **Body** (400, 14.5px, `--em-text-md`) : texte courant.
- **Small** (800, 13px, `--em-text-sm`) : boutons de filtre, petits textes d'action.
- **Label** (800, 11-11.5px, `--em-text-xs`, capitales, espacement ~0.12em) : « TA PROCHAINE COURSE »,
  « AUJOURD'HUI », type de course (« LMU · OPEN »), puces d'état.

### Named Rules
**La règle de l'heure en gras.** Une heure de départ se lit avant le reste : poids 850+, taille au moins celle du nom.

**La règle des cinq tailles.** On reste sur `--em-text-xs` à `--em-text-xl` ; une nouvelle taille brute est une
dérive.

## Layout

Pages centrées, largeur max autour de 1100-1180px, marges latérales `--em-space-4` (16px). Sur ordinateur, la page
tient dans la fenêtre : bannière fine de 140px (`--em-banner-height-thin`, ratio 4/1). Sur téléphone, bannière de 64px.

L'accueil est une grille « la semaine » (une colonne par jour, cartes empilées) avec l'encadré « Ta prochaine course »
à droite. Les listes sont des cartes alignées sur la même grille ; les actions d'une carte sont alignées en colonne.

Espacement sur une échelle de 4px : 4, 8, 12, 16, 24 (`--em-space-1` à `--em-space-5`). Écarts entre cartes 8-12px.

Point de bascule téléphone : **760px** (écrit en dur dans les media queries, une variable n'y est pas lisible). En
dessous : une colonne, filtres qui défilent, actions en pleine largeur. Le site doit tenir de 375px à l'ultra-large.

## Elevation & Depth

Surtout plat, en couches de ton : fond de nuit, panneau, panneau relevé, chacun séparé par une bordure 1px. Les ombres
restent rares et servent à deux choses : un léger halo coloré sous les boutons pleins, et une ombre portée profonde
sous ce qui flotte (menus, fenêtres).

### Shadow Vocabulary
- **Reflet de bouton** (`box-shadow: inset 0 1px rgba(255,255,255,.26), 0 5px 16px rgba(42,170,179,.12)`) : bouton
  principal, donne un relief discret.
- **Liseré d'état** (`box-shadow: inset 3px 0 0 <couleur>` ou `inset 0 3px 0 <couleur>`) : bord coloré d'une ligne
  d'état ou du jour courant, à la place d'une bordure épaisse.
- **Flottant** (`box-shadow: 0 18px 42px rgba(0,0,0,.42)`) : menu du compte, cloche, fenêtres.

### Named Rules
**La règle du plat par défaut.** Une carte au repos n'a pas d'ombre. La profondeur vient du ton et de la bordure.

## Shapes

Coins doucement arrondis : 9px (`--em-radius-sm`) pour les petits éléments, 12px (`--em-radius-md`) pour les colonnes
et cartes, 14px (`--em-radius-lg`) pour les encadrés. Les boutons d'action restent presque carrés (4px), les filtres
de la semaine sont des pilules (999px).

Signature : les visuels compacts de course sont coupés en biais sur leur bord droit (coupe de 10px,
`--em-compact-race-shape`), comme un numéro de course. Hauteur fixe de 104px pour ces visuels.

## Components

### Buttons
Francs et compacts, faits pour un clic.
- **Shape:** presque carré (4px), hauteur minimum 38px.
- **Primary (« M'inscrire »):** dégradé cyan de communauté, texte presque noir, poids 900, reflet de bouton.
- **Secondary (« Absent »):** panneau relevé, bordure acier teintée, texte clair, poids 800.
- **Danger (« Me désinscrire »):** fond rouge sombre, bordure rouge, texte rose pâle. Toujours rouge.
- **Lien d'action (« Gérer »):** texte souligné, sans fond, 13.5px.
- **Focus:** contour 2px `var(--em-accent)`, décalé de 2px.

### Chips
- **Filtres:** pilules sombres avec un point de la couleur du type ; actif = fond cyan sombre et bordure cyan.
- **Puces d'état:** 11px, poids 800, fond de la couleur d'état à ~16-18% et texte de la même teinte éclaircie
  (« ✓ Apex Racing », « 2 places restantes », « Sans équipage »).

### Cards / Containers
- **Corner Style:** 10-12px.
- **Background:** panneau, avec un dégradé en biais (160°) teinté par la couleur du type de course.
- **Shadow Strategy:** aucune au repos (voir Elevation).
- **Border:** 1px acier ; jour courant = bordure cyan et liseré cyan en haut.
- **Internal Padding:** 8-12px.

### Navigation
Barre du haut avec les simus en toutes lettres (LMU, iRacing), menu du compte et cloche à droite. Sur téléphone, menu
compact. Avec le module events actif, l'accueil est la page events.

### Ta prochaine course
Encadré ambre (bordure ambre à 50%, dégradé ambre très léger), libellé en capitales, nom en 18px poids 850, lignes
clé/valeur séparées par un filet, bouton ambre pleine largeur « Voir la course → ».

### Lignes d'état
Ligne sombre avec liseré coloré à gauche (vert, ambre, rouge), titre en gras, méta discrète, état aligné à droite.

## Do's and Don'ts

### Do:
- **Do** utiliser les variables `var(--em-…)` de `styles/tokens.css` pour toute couleur, taille, rayon ou espace.
- **Do** garder une couleur par type de course, identique sur le site et dans Discord.
- **Do** passer l'accent par `var(--em-accent)` pour suivre la couleur de chaque communauté.
- **Do** aligner les cartes sur la même grille et les actions dans la même colonne.
- **Do** vérifier un changement de style avec `scripts/css-compare.mjs` et les tests visuels.
- **Do** utiliser les vitesses `--em-motion-*` pour les transitions et respecter la réduction des animations.

### Don't:
- **Don't** ajouter une valeur brute (couleur, taille) dans un nouveau style.
- **Don't** utiliser vert, ambre ou rouge pour décorer.
- **Don't** ajouter une couche de style à `ux-refresh.css` : y retirer plutôt qu'y ajouter.
- **Don't** s'écarter de la charte, sauf pour Gridfest.
- **Don't** mettre une ombre sur une carte au repos.
- **Don't** citer une communauté précise dans un texte ou un exemple générique.

### Écarts connus (à résorber, pas à copier)
- Le texte du `body` hérite d'un crème (`#f3ead8`, ancien thème) alors que `--em-text` est un blanc froid
  (`#eef3f2`) : les composants doivent utiliser `--em-text`.
- Les rayons des boutons (4px), filtres (6px), puces (7px) et cartes (10px) ont des variables dédiées `--em-radius-button`, `--em-radius-filter`, `--em-radius-status`, `--em-radius-card`. Leur adoption dans les anciens composants est progressive ; les filtres de la semaine restent des pilules. `--em-control-height` et `--em-control-height-touch` représentent les hauteurs existantes de 38 et 40 px ; les contrôles historiques sont harmonisés séparément.
