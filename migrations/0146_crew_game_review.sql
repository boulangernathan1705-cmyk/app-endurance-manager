-- Keep game_entered binary for Discord and existing clients. A changed roster
-- must be checked again, even on a transfer or a cascading registration delete.
ALTER TABLE crews ADD COLUMN game_review INTEGER NOT NULL DEFAULT 0 CHECK (game_review IN (0,1));

CREATE TRIGGER crew_review_join AFTER INSERT ON crew_members BEGIN
  UPDATE crews SET game_entered=0,game_review=1 WHERE id=NEW.crew_id AND game_entered=1;
END;
CREATE TRIGGER crew_review_leave AFTER DELETE ON crew_members BEGIN
  UPDATE crews SET game_entered=0,game_review=1 WHERE id=OLD.crew_id AND game_entered=1;
END;
CREATE TRIGGER crew_review_transfer AFTER UPDATE OF crew_id ON crew_members
WHEN OLD.crew_id IS NOT NEW.crew_id BEGIN
  UPDATE crews SET game_entered=0,game_review=1 WHERE id IN (OLD.crew_id,NEW.crew_id) AND game_entered=1;
END;
CREATE TRIGGER crew_review_details AFTER UPDATE OF car,category,departure_id ON crews
WHEN OLD.game_entered=1 AND (NEW.car IS NOT OLD.car OR NEW.category IS NOT OLD.category OR NEW.departure_id IS NOT OLD.departure_id) BEGIN
  UPDATE crews SET game_entered=0,game_review=1 WHERE id=NEW.id;
END;
