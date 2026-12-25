-- Course officielle : la communauté avec laquelle le pilote s'inscrit toujours, s'il l'a demandé (« Toujours avec celle-ci »).
-- Vide = le site lui demande à chaque fois.
ALTER TABLE users ADD COLUMN entry_community_id TEXT;
