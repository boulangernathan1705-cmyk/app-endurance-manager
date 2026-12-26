# Google Agenda — OAuth en réserve (DEV uniquement)

**Décision Nathan du 26/12/2026 :** privilégier l’abonnement ICS, sans configuration Google Cloud. Le menu « Synchroniser mon agenda » utilise uniquement le lien privé révocable existant, compatible Apple/Google. L’OAuth ci-dessous est conservé en réserve, désactivé, et ne doit pas être activé sans nouvelle décision. Google peut actualiser le flux avec un délai de plusieurs heures.

Décision de Nathan, 26 décembre 2026, ticket [#1298](https://github.com/boulangernathan1705-cmyk/app-endurance-manager/issues/1298).
L'intégration nouvelle est Google uniquement ; l'ancien abonnement iCalendar (`/api/me/agenda`) n'est ni supprimé ni modifié.
Le **lot 1** (OAuth PKCE, state haché, chiffrement AES-GCM, révocation) est fusionné sur `dev` (`#1300`).
Le **lot 2** ajoute la création de l'agenda secondaire « Endurance Manager » (couleur rouge `#d50000` en best-effort), la projection stricte des inscriptions confirmées, la réconciliation idempotente sans doublons, la file persistante D1 (`outbox`) avec backoff, la gestion `reconnect_required` et l'interface complète (état, dernière synchro, courses en attente, synchro manuelle, déconnexion conserver/retirer).

## Déploiement et restrictions

- Partir de `dev` ; aucune mise en production ni activation des autres communautés (`TDZ`, `SPM`, etc.).
- Le Worker `endurance-manager-dev` héberge les communautés test (`Dev` et `dev2`). Le premier pilote FMT utilise uniquement le site canonique `https://dev.endurance-manager.app`, l'ID D1 de la communauté test (`GOOGLE_AGENDA_COMMUNITY_ID`) et la liste explicite `GOOGLE_AGENDA_TESTER_IDS`. Être gestionnaire ou testeur privé DEV ne suffit pas. La production et `dev2` sont refusés.
- Une helper `communityGoogleAgendaReady()` prépare l'activation future par communauté (`modules.googleAgenda === true`) sans ouvrir d'accès supplémentaire aujourd'hui.
- Autorisation minimale `https://www.googleapis.com/auth/calendar.app.created` : aucun accès aux autres agendas de l'utilisateur.
- Les identifiants Google et la clé sont des secrets Worker (`endurance-manager-dev` exclusivement). Aucun secret dans GitHub, les logs, une conversation ou dans l'interface de dev.
- Migrations additives : `0139_google_agenda_oauth.sql` et `0140_google_agenda_sync.sql`. Elles n'écrasent ni `agenda_links` ni les tables d'inscriptions.

## Configuration Google Cloud (propriétaire)

1. Créer ou réutiliser le projet dédié **Endurance Manager Agenda DEV** (`endurance-manager-agenda-dev`). Offre gratuite Standard uniquement.
2. Activer **Google Calendar API** et configurer **Google Auth Platform** (branding, audience External / Testing). Ajouter uniquement le compte Google du propriétaire et les comptes des pilotes FMT volontaires. En mode Testing, les refresh tokens peuvent expirer au bout de 7 jours ; l'application détecte `invalid_grant` et propose un bouton « Reconnecter Google Agenda » sans créer de doublon.
3. Créer un client OAuth de type **Application Web** ; URI de redirection autorisée exacte :
   `https://dev.endurance-manager.app/api/me/google-agenda/callback`
   Pas de callback prod ni dev2.
4. Dans Cloudflare, **uniquement** le Worker `endurance-manager-dev` :
   - `GOOGLE_AGENDA_CLIENT_ID` : ID du client OAuth DEV.
   - `GOOGLE_AGENDA_CLIENT_SECRET` : secret du client OAuth DEV.
   - `GOOGLE_AGENDA_KEY` : 32 octets aléatoires encodés en 64 caractères hexadécimaux minuscules (secret Worker, ne pas faire tourner sans migration).
   - `GOOGLE_AGENDA_COMMUNITY_ID` : `e0a1c0de-0000-4000-8000-000000000001` (communauté `Dev`).
   - `GOOGLE_AGENDA_TESTER_IDS` : IDs Discord des volontaires FMT approuvés (ex. `1401604680454373570` pour démarrer par Nathan).
   - `GOOGLE_AGENDA_ENABLED` : `off` tant que `CLIENT_ID` et `CLIENT_SECRET` ne sont pas saisis, puis `on`.

## Comportement de synchronisation (lot 2)

- **Inclus** : inscriptions confirmées de la communauté autorisée (personnelles, équipage, courses solo et communautaires), avec le départ effectivement choisi (priorité au départ de l'équipage), circuit, jeu, catégorie, équipage/voiture et lien vers la fiche Endurance Manager. Jamais de nom d'un autre pilote.
- **Exclus** : inscriptions `unavailable` (absent), courses annulées (`cancelled`), toutes les courses non inscrites, autres communautés.
- **En attente dans EM (sans bloquer Google)** : courses avec horaire TBD / `schedule_pending` / `postponed`, ou endurances avec plusieurs départs non-équipage encore ambigus.
- **Robustesse** : identifiants stables (`extendedProperties.private.emSourceKey`), réconciliation avant création initiale/reconnexion, backoff exponentiel sur `429`/`5xx`, aucune suppression massive sur erreur source, préservation stricte des événements manuels, déconnexion avec choix explicite (conserver ou retirer les événements gérés).

Sources : [Scopes Calendar](https://developers.google.com/workspace/calendar/api/auth), [OAuth web server](https://developers.google.com/identity/protocols/oauth2/web-server), [Quotas Calendar](https://developers.google.com/workspace/calendar/api/guides/quotas).
