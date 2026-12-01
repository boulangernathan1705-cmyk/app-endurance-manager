# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Le pilote passe en premier : en cas de conflit, son parcours gagne sur celui des organisateurs.

- **Pilotes** de communautés simracing francophones (FMT, TDZ, Les Moissonneuses, SPM…). Ils arrivent souvent depuis
  Discord, sur téléphone ou PC, pour s'inscrire à une course, dire leurs heures de disponibilité et voir leur équipage.
- **Responsables** (droit Équipages) : composent les équipages, traitent les demandes d'équipage.
- **Organisateurs** (droits Endurances, Events OPEN/SAFE) : créent les endurances, events et streams.
- **Administrateurs de communauté** (droit Administrer) : rôles Discord, modules, apparence, réglage Discord.

## Product Purpose

Organiser les courses d'endurance et les events sur Le Mans Ultimate (LMU) et iRacing : calendrier, inscriptions,
disponibilités heure par heure, voitures préférées, équipages et annonces Discord. Réussite : un pilote s'inscrit en un
clic, un responsable monte ses équipages sans tableur, et Discord est tenu à jour sans travail à la main.

## Positioning

Un site par communauté (`<communauté>.endurance-manager.app`), réservé aux membres de son serveur Discord, avec les
droits tirés de leurs rôles Discord. Le site et le bot vont ensemble : affiche du jour, calendrier, fils de course,
vocaux d'équipage. Ce lien avec Discord est ce qu'un tableur ou un bot seul ne fait pas.

## Operating Context

- Connexion Discord uniquement (OAuth `identify`) ; pilotes affichés sous leur pseudo du serveur Discord.
- Heures en heure de Paris ; fin de course = départ + 30 min + durée ; inscriptions verrouillées au départ.
- Courses triées LMU d'abord ; une course officielle ne montre que les inscrits des communautés où l'on a l'Accès.
- Discord : fils et vocaux ouverts le lundi de la semaine de course, affiche du jour à 7h30, calendrier le lundi.
- Outils pilotes facultatifs : fiches combo LMU, mur des stands en direct (plugin SimHub), réservés à certaines
  communautés.

## Capabilities and Constraints

- JavaScript ES modules sans framework ni bundler, Cloudflare Workers + D1. Pas de React.
- Charte fixe : jetons `var(--em-…)` dans `styles/tokens.css`, page `/charte`, tests visuels ; seul Gridfest peut
  s'en écarter.
- Aucun JavaScript tiers dans les pages ; Content Security Policy stricte.
- Bannière et sous-domaine propres à chaque communauté (bande fine sur toutes les pages).
- Budget Cloudflare gratuit (100k requêtes/jour) : rester léger.
- Vocabulaire : endurance, event (OPEN, SAFE, SOLO), équipage, manche, stream, Accès, M'inscrire / Absent / Me
  désinscrire.
- Non décidé : financement (prévu v3.1) ; ne pas écrire « gratuit » sur le site avant ce choix.

## Brand Commitments

- Nom : ENDURANCE MANAGER. Langue : français seulement, tutoiement.
- Devise de travail (jamais affichée) : « La simplicité, c'est la sophistication suprême ». Textes courts, cartes
  alignées, rien d'inutile.
- Un texte générique ne cite jamais une communauté précise en exemple.
- Un oubli dans un formulaire à étapes se dit sous le titre de l'étape, pas dans une fenêtre.

## Evidence on Hand

- Photos LMU (LMU Assister) et BoxThisLap : utilisables tant qu'elles ne sont pas transformées (pas d'IA).
- Temps de référence d'Ohne Speed (à créditer), PDF BoP LMU, crédits des circuits (`circuit-credits.html`).
- Aucun témoignage, chiffre d'usage ou partenaire publié : ne pas en inventer.

## Product Principles

1. Un clic pour l'action principale (s'inscrire, se dire absent).
2. Le moins de texte et de chiffres possible ; l'information du jour d'abord.
3. Discord et le site disent la même chose, une seule fois (jamais deux annonces de la même course).
4. Les droits se voient : sans Accès, rien n'est visible ; chacun ne voit que ce qui le concerne.
5. Une interface commune à toutes les communautés, chacune reconnaissable par sa bannière.

## Accessibility & Inclusion

Utilisé autant au téléphone qu'au PC (largeur 375 px à écran ultra-large). Respecter la réduction des animations
(`--em-motion-*`). Aucune norme formelle imposée.
