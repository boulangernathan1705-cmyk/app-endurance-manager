-- Vision pilote : la communauté principale du pilote (sa bannière sur toutes les adresses), choisie dans le menu du
-- compte. Vide = la communauté de l'adresse ouverte.
ALTER TABLE users ADD COLUMN home_community_id TEXT;
