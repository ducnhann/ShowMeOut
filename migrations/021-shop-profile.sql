BEGIN;
-- What a new shop tells ShowMeOut about itself (P1-13). Empty for shops registered before this form.
ALTER TABLE shops ADD COLUMN IF NOT EXISTS website text CHECK(website IS NULL OR length(website) BETWEEN 4 AND 253),
  ADD COLUMN IF NOT EXISTS industry text CHECK(industry IS NULL OR industry ~ '^[a-z_]{2,40}$'),
  ADD COLUMN IF NOT EXISTS catalog_size text CHECK(catalog_size IS NULL OR catalog_size ~ '^[a-z0-9_]{2,20}$'),
  ADD COLUMN IF NOT EXISTS tax_code text CHECK(tax_code IS NULL OR tax_code ~ '^[0-9]{10}(-?[0-9]{3})?$'),
  -- When the version in terms_version was accepted. Empty: at registration, before this column existed.
  ADD COLUMN IF NOT EXISTS terms_accepted_at timestamptz;
COMMIT;
