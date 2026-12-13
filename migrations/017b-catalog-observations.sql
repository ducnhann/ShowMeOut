BEGIN;
-- A source holds at most one bounded pull comparison. A newer comparison invalidates the previous receipt.
ALTER TABLE catalog_sources ADD COLUMN IF NOT EXISTS review jsonb;
ALTER TABLE variants ALTER COLUMN observed_at DROP NOT NULL;
ALTER TABLE variants ADD COLUMN IF NOT EXISTS commercial_source_id uuid;
UPDATE variants SET commercial_source_id=catalog_source_id WHERE commercial_source_id IS NULL AND observed_at IS NOT NULL AND catalog_source_id IS NOT NULL;
COMMIT;
