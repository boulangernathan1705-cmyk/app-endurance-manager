-- Catalogue des stands (plugin 0.5.5) : la révision que le plugin d'un pilote utilise, dite à chaque vérification
-- de liaison (GET /api/combos/plugin/status?pit=N). La page Collecte de l'administrateur compte ainsi les pilotes
-- qui ont reçu chaque circuit.
ALTER TABLE combo_links ADD COLUMN pit_revision INTEGER;
