# Google Agenda — bêta FMT (DEV uniquement)

Décision de Nathan, 26 décembre 2026, ticket [#1298](https://github.com/boulangernathan1705-cmyk/app-endurance-manager/issues/1298). 
L'intégration nouvelle est Google uniquement ; l'ancien abonnement iCalendar (/api/me/agenda) n'est ni supprimé ni modifié.
Le premier lot teste **l'autorisation seulement**. Aucun agenda n'est créé, aucune course n'est lue ni écrite chez Google dans ce lot.
La synchronisation réelle des courses (création, mise à jour et suppression, rapprochement idempotent et reprise) fera l'objet du lot suivant.

## Déploiement et restrictions

- Partir de dev ; aucune mise en production ni activation des autres communautés.
- Le Worker dev héberge les communautés test (Dev) et dev2 (Dev 2), pas une communauté de production FMT. Le premier pilote FMT utilise le site canonique https://dev.endurance-manager.app, la communauté de test sélectionnée par son ID D1 et une liste distincte de Discord IDs des volontaires approuvés par Nathan. Être gestionnaire ou testeur privé DEV ne suffit pas. Le code de ce lot refuse la production et dev2.
- Autorisation minimale `https://www.googleapis.com/auth/calendar.app.created`. Le premier lot demande le consentement, reçoit et conserve uniquement un jeton de renouvellement chiffré AES-GCM ; le jeton d'accès n'est pas conservé. State aléatoire, haché et utilisé au plus une fois, durée 10 minutes ; lié au pilote, à la communauté et à la session DEV, PKCE S256.
- Sur la fenêtre « Synchroniser mon agenda » : section « Google Agenda · Test FMT ». Les autres utilisateurs gardent l'interface ICS antérieure. Retour OAuth explicite (pas d'événement envoyé), déconnexion/révocation. Pas de modification des inscriptions ni des données existantes. Si la connexion est désactivée par l'administrateur avant la déconnexion, le pilote peut révoquer dans son compte Google (myaccount.google.com/connections).
- Les identifiants Google et la clé sont des secrets Worker. Aucun secret dans GitHub, les logs, une conversation ou dans l'interface de dev. La révocation retire le jeton stocké ; une tentative de révocation échouée peut être répétée.
- La migration 0139 crée deux tables autonomes. Elles n'écrasent pas agenda_links ni les tables d'inscriptions. Les états expirés sont remplacés au prochain essai du même pilote. Un nettoyage global pourra être raccordé au lot suivant.

## Configuration Google Cloud (propriétaire)

1. Créer un projet dédié **Endurance Manager Agenda DEV**. Pas de facturation ni de changement de projet Esprit Canin.
2. Activer Google Calendar API et configurer Google Auth Platform (branding, audience External / Testing, données d'accès). Ajouter au départ uniquement le compte Google du propriétaire et les comptes de pilotes FMT ayant accepté le test. Le mode Testing peut expirer les refresh tokens Calendar après sept jours ; on ne promet pas une connexion permanente pendant la bêta.
3. Créer un client OAuth de type Application Web ; URI de redirection autorisée exacte :
   `https://dev.endurance-manager.app/api/me/google-agenda/callback`
   Pas de callback prod ni dev2. Pas besoin d'origines JavaScript pour le flux serveur.
4. Dans Cloudflare, **uniquement** le Worker `endurance-manager-dev` : configurer les valeurs suivantes comme secrets Worker via l'interface ou la procédure sécurisée Wrangler. Les variables de contrôle peuvent aussi être des variables Worker ; les laisser désactivées tant que la liste d'invités n'est pas validée.
   - GOOGLE_AGENDA_CLIENT_ID : ID du client OAuth DEV.
   - GOOGLE_AGENDA_CLIENT_SECRET : secret du client OAuth DEV.
   - GOOGLE_AGENDA_KEY : 32 octets aléatoires encodés en 64 caractères hexadécimaux minuscules, générés et gardés en lieu sûr. Ne pas faire tourner cette clé sans une migration des jetons.
   - GOOGLE_AGENDA_COMMUNITY_ID : ID exact de la communauté DEV autorisée (sur le domaine canonique : Dev / test).
   - GOOGLE_AGENDA_TESTER_IDS : IDs Discord des volontaires FMT déjà autorisés sur DEV, séparés par des virgules. Liste indépendante et sans accès admin supplémentaire.
   - GOOGLE_AGENDA_ENABLED : on, uniquement après la configuration complète.
5. Premier essai : ouvrir le menu du compte sur DEV ; cliquer sur Connecter Google Agenda, autoriser chez Google, vérifier la page de retour. Rouvrir le menu et contrôler « Autorisation Google enregistrée ». Tester la révocation. Contrôler que le compte Google n'a pas reçu de nouvel agenda et que le calendrier ICS n'a pas été modifié.
6. Si un pilote ne voit pas le bouton : vérifier compte Discord DEV et liste distincte de testeurs FMT, communauté et hôte canoniques, puis vérifier la configuration. Ne pas contourner les permissions de DEV. Avant toute ouverture publique, vérifier les obligations Google de publication/validation des autorisations, actualiser la confidentialité et obtenir l'accord Nathan.

## Lot suivant (pas encore implémenté)

Créer un agenda secondaire Google propre à EM à la demande du pilote, projection stricte des inscriptions FMT, pas de départ ambigu ou d'absence, préserver les durées et horaires de server/agenda.ts. Identifiants stables, file D1, export borné des changements, réconciliation sans effacer des événements personnels. Test Google simulé puis réel sur des données de test ; aucune connexion au compte personnel d'un autre pilote. Pas de Cron en DEV ni de modification Discord. Une autorisation inscrite ici n'est pas encore une synchronisation.

Sources : [Scopes Calendar](https://developers.google.com/workspace/calendar/api/auth), [OAuth web server](https://developers.google.com/identity/protocols/oauth2/web-server), [Quotas Calendar](https://developers.google.com/workspace/calendar/api/guides/quotas).
