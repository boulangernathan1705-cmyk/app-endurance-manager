-- A conditional GET of the organisers' race list must see edits and removals.
CREATE TRIGGER event_list_lmu_name AFTER UPDATE OF lmu_name ON users
WHEN OLD.lmu_name IS NOT NEW.lmu_name BEGIN
  UPDATE event_list_revision SET revision=revision+1 WHERE id=1;
END;
