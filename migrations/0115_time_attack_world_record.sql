-- Optional editorial reference, never a ranked lap. Existing challenges remain unchanged.
ALTER TABLE time_attack_challenges ADD COLUMN world_record_ms INTEGER CHECK (world_record_ms IS NULL OR (world_record_ms BETWEEN 1 AND 5999999 AND typeof(world_record_ms)='integer'));
