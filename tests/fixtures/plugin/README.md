# Messages du plugin SimHub, enregistrés

Ce que les versions publiées du plugin envoient vraiment au site. `tests/plugin-messages.test.ts` les relit : si une
modification du site ne comprend plus une version encore installée chez les pilotes, ce test échoue.

- `0.4.7-paul-ricard-oreca` : la version des pilotes au 22/12/2026, 25 minutes, un arrêt.
- `0.4.15-le-mans-9x8` : 55 minutes, un arrêt.

`*.jsonl.gz` : une ligne par message vers le mur, `{at, message}`. `*.sessions.json.gz` : la séance entière envoyée à la
fin. Ce sont les séances de test du plugin (sans nom ni identifiant), rejouées au tag de la version.

Le jour de l'enregistrement, les deux versions envoyaient les mêmes messages pour ces séances. Au-delà d'une minute, la
trace fine de la voiture (`tm`) est retirée pour garder des fichiers légers. Les messages rapides (`f: 1`) n'y sont pas.

**Ne jamais refaire ces fichiers pour faire passer le test.** Nouvelle version à ajouter : dans le dépôt
`endurance-manager-plugin`, au tag voulu, `REPLAY_OUT=<dossier> EM_SITE=<dossier du site> dotnet run --project tests/Replay -c Release`,
puis compresser `<séance>.plugin.jsonl` et `<séance>.sessions.json` ici et ajouter la ligne dans le test.
