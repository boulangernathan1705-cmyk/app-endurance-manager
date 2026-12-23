-- « Rôles et membres » : les rôles Discord qui ont les mêmes droits sont rangés dans un même accès, qui a un nom.
-- rights : ses droits, en texte JSON, toujours dans le même ordre (server/accesses.ts). Les droits de chaque rôle
-- restent dans community_role_permissions, seule source pour entrer sur le site.
CREATE TABLE community_accesses (
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  rights TEXT NOT NULL CHECK (json_valid(rights)),
  name TEXT NOT NULL,
  PRIMARY KEY (community_id, rights)
);
-- Le rôle tel que le bot l'a vu la dernière fois : un rôle renommé, supprimé ou devenu administrateur est signalé.
ALTER TABLE community_role_permissions ADD COLUMN role_name TEXT;
ALTER TABLE community_role_permissions ADD COLUMN role_admin INTEGER;
ALTER TABLE community_role_permissions ADD COLUMN change TEXT CHECK (change IS NULL OR json_valid(change));
