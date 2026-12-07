-- Optional editorial reference, never a ranked lap. Existing challenges remain unchanged.
ALTER TABLE time_attack_challenges ADD COLUMN world_record_ms INTEGER CHECK (world_record_ms IS NULL OR (world_record_ms BETWEEN 1 AND 5999999 AND typeof(world_record_ms)='integer'));
-- Optional manual attribution to a TDZ pilot; not a membership or lap-table relation.
ALTER TABLE time_attack_challenges ADD COLUMN world_record_tdz_driver TEXT NOT NULL DEFAULT '' CHECK (length(world_record_tdz_driver)<=80 AND (world_record_ms IS NOT NULL OR world_record_tdz_driver=''));
