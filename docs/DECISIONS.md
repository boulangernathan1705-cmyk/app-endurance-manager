# Décisions et invariants produit

Répertoire concis des choix validés ; les règles détaillées restent dans leurs documents d'origine. Ajouter les nouvelles décisions réellement validées avec date, contexte et conséquences ; indiquer lorsqu'une décision en remplace une autre.

## Organisation (26 novembre 2026)

- Plusieurs IA peuvent aider le même projet, au choix de Nathan. Une documentation commune sur GitHub, sans dialogue automatique entre IA ni outil d'orchestration.
- Nathan exprime les besoins en français, échange par itérations, valide les choix et teste le résultat ; l'agent assume la réalisation technique. Maquettes ou propositions avant un changement important, en particulier graphique.
- Site : validation sur dev avant publication ; accord explicite pour la production. Le plugin suit son propre processus de release. Voir [AI_WORKFLOW.md](AI_WORKFLOW.md) et [DEPLOYMENT.md](../DEPLOYMENT.md).

## Invariants existants (références)

- Communautés distinctes : permissions vérifiées côté serveur, rôles Discord et séparation des données. Les modules optionnels restent soumis aux réglages et droits de la communauté ; une fiche mémo désactivée ne doit pas apparaître aux pilotes. Voir [README](../README.md) et [DISCORD_ROLES.md](DISCORD_ROLES.md).
- LMU et iRacing : préserver les spécificités de chaque simulateur, les inscriptions et les équipages existants. Voir [MULTI_GAME.md](MULTI_GAME.md) et [IRACING_SYNC.md](IRACING_SYNC.md).
- Interface : simplicité, textes courts, cohérence avec la charte ; conserver l'identité de la communauté et distinguer les simulateurs et les types d'événements. Vérifier mobile et ordinateur. Voir [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md).
- Site, plugin et relais : préserver leurs contrats partagés ; le relais est isolé sur un autre compte Cloudflare et le plugin a son propre dépôt. Voir [ARCHITECTURE.md](ARCHITECTURE.md) et [DEPLOYMENT.md](../DEPLOYMENT.md).

Ne pas inventer de comportement à partir de ce résumé : pour les détails d'un module, consulter sa documentation et le code actuel.

- 04/12/2026 : catalogue commun de géométries LMU validées, servi en fichiers statiques versionnés, sans D1. Contrôle au démarrage du plugin, cache local hors ligne, aucune publication de candidat. Voir docs/PIT_CATALOGUE.md.

- 07/12/2026 : consolidation du site à coût Cloudflare constant. Aucun nouvel abonnement ni service payant sans accord explicite de Nathan ; privilégier les ressources statiques préparées au build et la réduction des appels Workers et des lectures D1, sans affaiblir les permissions ni les fonctionnalités. Mesurer les gains réels avant publication ; préserver le relais et le plugin.

- 07/12/2026 : Time Attack, World Record facultatif par défi (simulateur, mois, communauté), saisi manuellement par le gestionnaire, affiché dans l'entête et les archives. Référence informative, jamais incluse dans le classement ni dans les écarts au leader ; éditable après le premier chrono, sans changer la version sportive. Aucun service externe. À inclure dans la prochaine publication main après validation des optimisations et accord de publication.

- 07/12/2026 : si le World Record est détenu par une Tondeuz, le gestionnaire peut renseigner son pseudo facultatif. Le nom est mis en évidence dans l’en-tête du défi et conservé en archive, indépendamment du classement. Aucun nom affiché sans chrono ; ne pas attribuer automatiquement un record à un pilote.
