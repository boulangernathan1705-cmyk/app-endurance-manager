# Rôles Discord → autorisations Endurance Manager

Les rôles se rangent dans des **accès** : **Administration → Rôles et membres**. Un accès est un nom (« Pilote », « Responsable »…) et ses autorisations ; tous les rôles qui permettent la même chose sont dans le même accès. Glisser un rôle dans un accès (ou le toucher) est enregistré aussitôt, avec « Annuler ». Les autorisations de tous les rôles du membre se cumulent.

Les droits restent enregistrés rôle par rôle (`community_role_permissions`, seule source de `server/access.ts`) ; `community_accesses` ne garde que les noms donnés aux accès (`server/accesses.ts`). Une autorisation d’un module éteint reste sur le rôle sans être montrée.

| Autorisation | Effet |
| --- | --- |
| Accès Endurance Manager | Entrer dans l’espace de la communauté et consulter ses courses |
| Endurances | S’inscrire aux endurances et rejoindre un équipage |
| Événements OPEN | S’inscrire aux événements OPEN |
| Événements SAFE | S’inscrire aux événements SAFE et OPEN |
| Équipages | Créer et gérer les équipages, confirmer ou retirer leur inscription dans le jeu. La propriété seule ne permet pas de confirmer ou de retirer ce statut. |
| Administrer | Administrer la communauté, ses réglages, ses courses et ses inscriptions |

## Réserver l’espace à certains rôles

1. Laisser `@everyone` dans « Sans accès ».
2. Glisser les rôles autorisés dans un accès, par exemple « Pilote ».
3. Attribuer ces rôles aux membres sur Discord.

L’accès est fermé par défaut pour les membres ordinaires : ni l’appartenance au Discord, ni une autorisation d’inscription ou d’équipage ne suffisent. Au moins un rôle, `@everyone` compris, doit accorder l’accès. Les administrateurs du site, le propriétaire du Discord, ses rôles « Administrateur » et les gestionnaires de la plateforme conservent leur accès pour configurer la communauté.

Sans accès, le compte peut se connecter avec Discord mais voit « Accès réservé ». Les données et actions de la communauté sont protégées côté serveur, même par un lien direct à l’API. Une communauté non autorisée ne figure pas dans « Mes communautés » et ses équipages et inscriptions ne sont pas exposés dans les courses officielles depuis une autre communauté. La vitrine publique de la plateforme reste accessible.

## Synchronisation

Le bot lit les rôles uniquement sur le Discord lié à la communauté. Lors d’une visite, les rôles sont revérifiés après dix minutes, après la réponse quand le membre a déjà « Accès » : la page n’attend pas Discord et un rôle changé compte à la réponse suivante (une modification, elle, attend toujours) ; la tâche planifiée vérifie aussi les membres quotidiennement. **Relire tous les rôles sur Discord** (« Tous les membres »), ou « Relire ses rôles » dans la fiche d’un membre, permet une vérification immédiate. Une modification sur le site s’applique dès la prochaine requête, sans nouvelle connexion.

Toutes les heures, le bot compare aussi les rôles rangés dans un accès avec Discord. Un rôle renommé, supprimé ou devenu administrateur est signalé une fois dans la cloche des admins, et reste en haut de l’administration jusqu’à « C’est vu ». Les droits ne changent jamais tout seuls.

Retirer l’accès ne supprime pas les inscriptions ni les équipages existants. Des rôles que le site n’a pas pu vérifier depuis 7 jours n’ouvrent plus rien, calendrier commun et cloche compris. Un ancien administrateur garde sa propre inscription, pas celles qu’il avait faites pour d’autres. En cas d’indisponibilité de Discord, les rôles déjà connus sont conservés ; un membre jamais vérifié ne peut pas entrer.

## Mise en service

Le bot doit être présent sur le Discord de la communauté, son identifiant enregistré et son jeton configuré comme secret Cloudflare `DISCORD_BOT_TOKEN`. L’activation de cette autorisation demande de ranger au moins un rôle dans un accès avant que les pilotes puissent revenir.

## DEV / DEV2 privés (4 décembre 2026)

Les deux environnements déployés restent privés. Les deux gestionnaires explicitement inscrits dans le secret Cloudflare `DEV_ALLOWED_DISCORD_IDS` (deux identifiants Discord distincts) conservent leurs droits. Le secret facultatif `DEV_TESTER_DISCORD_IDS` (identifiants Discord séparés par des virgules) autorise des testeurs sur DEV et DEV2 : accès, endurances, OPEN, SAFE, équipages, fiches combo et Time Attack, sans administration ni droits qui en découlent. Les rôles Discord, y compris les administrateurs, ne peuvent pas ouvrir cet accès ou l'élever. Le contrôle a lieu avant la création d'une session OAuth et sur chaque requête (pages, fichiers, API). Les clés SimHub utilisent le même contrôle. Une configuration des gestionnaires absente ou invalide ferme l'accès ; une liste de testeurs invalide n'autorise aucun testeur. Aucun changement de droits en production ou sur le développement local.
