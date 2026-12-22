-- « Inscrit dans LMU » (Nathan 2026-12-22): the crew's manager says the crew is really entered in the game.
-- It replaces open/closed. The old `locked` value stays in the table, unread: a crew closed before is not
-- necessarily entered in the game.
ALTER TABLE crews ADD COLUMN game_entered INTEGER NOT NULL DEFAULT 0 CHECK (game_entered IN (0,1));
