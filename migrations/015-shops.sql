BEGIN;
-- The shop registry: a retailer that registers on ShowMeOut ("Become a seller") is a shop (seller) of the platform, with its own
-- code, its own staff and, later, its own catalog source. The ShowMeOut super admin approves (active) or rejects it with a reason.
-- Shops already in the retailer feed (nguoi_ban) need no row: they are active until a decision in seller_states says otherwise.
CREATE TABLE IF NOT EXISTS shops(tenant_id uuid NOT NULL,environment text NOT NULL,
  seller_id text NOT NULL CHECK(seller_id ~ '^[a-z0-9][a-z0-9-]{2,39}$'),
  name text NOT NULL CHECK(length(name) BETWEEN 2 AND 120),
  contact_name text NOT NULL CHECK(length(contact_name) BETWEEN 2 AND 100),
  email text NOT NULL CHECK(length(email) BETWEEN 3 AND 254),
  phone text NOT NULL CHECK(phone ~ '^\+?[0-9 .()-]{7,20}$'),
  state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','active','rejected')),
  reason text CHECK(reason IS NULL OR length(reason) BETWEEN 1 AND 300),
  owner_subject text NOT NULL CHECK(length(owner_subject) BETWEEN 1 AND 200),
  terms_version text NOT NULL CHECK(length(terms_version) BETWEEN 1 AND 40),
  requested_at timestamptz NOT NULL DEFAULT now(),decided_at timestamptz,
  PRIMARY KEY(tenant_id,environment,seller_id),FOREIGN KEY(tenant_id,environment) REFERENCES tenants);
CREATE UNIQUE INDEX IF NOT EXISTS shops_owner ON shops(tenant_id,environment,owner_subject);
-- The shop an operator works for. NULL: the deployment's own retailer staff (configured subjects), as before.
ALTER TABLE operators ADD COLUMN IF NOT EXISTS seller_id text CHECK(seller_id IS NULL OR seller_id ~ '^[a-z0-9][a-z0-9_-]{0,63}$');
-- Shop registrations are decided like other shop decisions and kept in the same audit trail.
ALTER TABLE platform_events DROP CONSTRAINT IF EXISTS platform_events_state_check;
ALTER TABLE platform_events ADD CONSTRAINT platform_events_state_check CHECK(state IN ('active','suspended','locked','visible','hidden','removed','rejected'));
ALTER TABLE shops ENABLE ROW LEVEL SECURITY;ALTER TABLE shops FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE tablename='shops' AND policyname='tenant_scope') THEN
    CREATE POLICY tenant_scope ON shops USING(tenant_id=nullif(current_setting('app.tenant',true),'')::uuid AND environment=current_setting('app.environment',true))
      WITH CHECK(tenant_id=nullif(current_setting('app.tenant',true),'')::uuid AND environment=current_setting('app.environment',true));
  END IF;
END $$;
GRANT SELECT,INSERT,UPDATE ON shops TO showmeout_app;
REVOKE DELETE ON shops FROM showmeout_app;
COMMIT;
