BEGIN;
-- Preserve the producer clock separately from the accepted (receipt-capped) observation.
ALTER TABLE catalogs ADD COLUMN IF NOT EXISTS last_reported_at timestamptz;
ALTER TABLE shop_catalogs ADD COLUMN IF NOT EXISTS last_reported_at timestamptz;
ALTER TABLE catalog_sources ADD COLUMN IF NOT EXISTS last_reported_at timestamptz;
COMMIT;
