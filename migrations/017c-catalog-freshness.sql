BEGIN;
-- The observation fence survives an empty replacement and a switch to an undated file.
ALTER TABLE catalogs ADD COLUMN IF NOT EXISTS last_observed_at timestamptz;
ALTER TABLE shop_catalogs ADD COLUMN IF NOT EXISTS last_observed_at timestamptz;
UPDATE catalogs c SET last_observed_at = (
  SELECT max(v.observed_at) FROM variants v
  WHERE (v.tenant_id,v.environment)=(c.tenant_id,c.environment) AND v.catalog_source_id IS NULL
) WHERE c.last_observed_at IS NULL;
UPDATE shop_catalogs c SET last_observed_at = (
  SELECT max(v.observed_at) FROM variants v
  WHERE (v.tenant_id,v.environment)=(c.tenant_id,c.environment) AND starts_with(v.source_id,'shop:'||c.seller_id||':')
) WHERE c.last_observed_at IS NULL;

-- Retain replay evidence across intervening imports, mapping approvals and source switches.
ALTER TABLE imports ADD COLUMN IF NOT EXISTS undated_hash text;
CREATE INDEX IF NOT EXISTS undated_imports ON imports(tenant_id,environment,seller_id,undated_hash)
  WHERE undated_hash IS NOT NULL;
COMMIT;
