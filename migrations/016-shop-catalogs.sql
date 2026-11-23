BEGIN;
-- Each registered shop has its own catalog: its own source (deployment configuration names the origin and token, never the
-- database), its own mappings, imports and jobs, and its own generation and revision, since revisions of different sources cannot be
-- compared. A shop's import replaces only that shop's offers; the shared feed's import never touches a shop's offers.
ALTER TABLE mappings ADD COLUMN IF NOT EXISTS seller_id text CHECK(seller_id IS NULL OR seller_id ~ '^[a-z0-9][a-z0-9-]{2,39}$');
ALTER TABLE imports ADD COLUMN IF NOT EXISTS seller_id text CHECK(seller_id IS NULL OR seller_id ~ '^[a-z0-9][a-z0-9-]{2,39}$');
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS seller_id text CHECK(seller_id IS NULL OR seller_id ~ '^[a-z0-9][a-z0-9-]{2,39}$');
CREATE TABLE IF NOT EXISTS shop_catalogs(tenant_id uuid NOT NULL,environment text NOT NULL,
  seller_id text NOT NULL CHECK(seller_id ~ '^[a-z0-9][a-z0-9-]{2,39}$'),
  generation integer NOT NULL DEFAULT 0,source_revision bigint NOT NULL DEFAULT -1,source_hash text,activated_at timestamptz,
  PRIMARY KEY(tenant_id,environment,seller_id),FOREIGN KEY(tenant_id,environment) REFERENCES tenants);
-- A new shop's products wait for the ShowMeOut super admin before shoppers see them.
ALTER TABLE product_moderation DROP CONSTRAINT IF EXISTS product_moderation_state_check;
ALTER TABLE product_moderation ADD CONSTRAINT product_moderation_state_check CHECK(state IN ('visible','hidden','removed','pending_review'));
ALTER TABLE platform_events DROP CONSTRAINT IF EXISTS platform_events_state_check;
ALTER TABLE platform_events ADD CONSTRAINT platform_events_state_check CHECK(state IN ('active','suspended','locked','visible','hidden','removed','rejected','pending_review'));
ALTER TABLE shop_catalogs ENABLE ROW LEVEL SECURITY;ALTER TABLE shop_catalogs FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE tablename='shop_catalogs' AND policyname='tenant_scope') THEN
    CREATE POLICY tenant_scope ON shop_catalogs USING(tenant_id=nullif(current_setting('app.tenant',true),'')::uuid AND environment=current_setting('app.environment',true))
      WITH CHECK(tenant_id=nullif(current_setting('app.tenant',true),'')::uuid AND environment=current_setting('app.environment',true));
  END IF;
END $$;
GRANT SELECT,INSERT,UPDATE ON shop_catalogs TO showmeout_app;
REVOKE DELETE ON shop_catalogs FROM showmeout_app;
COMMIT;
