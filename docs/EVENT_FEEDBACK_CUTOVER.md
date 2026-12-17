# Refonte Commentaires et avis — préparation du basculement (17/12/2026)

Cette branche prépare la migration non destructive ; **ne pas fusionner seule**. Le module actif et la politique de confidentialité restent inchangés tant que le serveur, le front et la purge ne sont pas basculés ensemble.

## Périmètre validé
- Un espace par événement et communauté, dès le premier départ daté même sans inscrit, sans attendre le Cron.
- Une note de 0,5 à 5 par membre, indépendante des commentaires. Plus de séparation course/stream ni de filtres associés.
- Commentaires multiples, réponses, cœurs, modification/suppression par l'auteur et modération admin ; lecture sans vote préalable.
- Badge Pilote sur commentaires/réponses pour les inscrits de la communauté (hors absents/indisponibles).
- Les événements en cours avec commentaires apparaissent dans le calendrier et #avis ; rappel en fin de course pour les pilotes inscrits non notants.
- Mettre à jour EVENT_REVIEWS.md, DECISIONS.md, privacy.html et les tests API/PC/mobile au basculement.

## Choix techniques proposés (à vérifier avant fusion)
La migration 0122 est additive : notes, messages et cœurs sont indépendants. Les anciennes tables restent intactes.
Si un membre avait deux notes pour le même événement et la même communauté, la plus récente compte ; à égalité, la note course compte. Les deux originaux et leurs commentaires restent conservés dans les anciennes tables ; les commentaires sont copiés avec des identifiants distincts et les réponses/cœurs sont conservés. Une ancienne publication anonyme ne devient pas publique.
Les échéances historiques (7 jours pour la note, 30 jours pour les réponses, 90 jours pour la conservation) restent calculées depuis la fin, pour ne pas fermer les discussions en avance sur les longues courses. La cloche reste séparée de l'ouverture des commentaires.

## Basculement restant
- API unique, autorisation membre et visibilité événement, lecture/écriture et contrôle des échéances ; aucune écriture directe dans les anciennes tables après basculement.
- Traiter le retrait explicite et la purge des deux copies et des anciens avis anonymes ; ne pas ressusciter des données déjà purgées, ne pas conserver de copies personnelles au-delà de la politique de conservation. Conserver les agrégats archivés non nominatifs.
- Intégrer note unique dans cloche, calendrier et #avis (sans double compteur), statut pilote vivant, gestion des événements officiels par communauté, absence de polling.
- Front PC/mobile : formulaire de note seul, formulaire de commentaire indépendant, édition et réponses, suppression des anciens filtres et libellés, DA actuelle.
- Tests API, migration sur base de test, rétention, permissions inter-communautés, scénarios avec aucun inscrit, notifications et Playwright.
