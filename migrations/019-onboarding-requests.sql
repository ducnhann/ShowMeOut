BEGIN;
-- A shop asks ShowMeOut for help with its first catalog connection. The contact is the shop's own words, read only by that shop and the super admin.
CREATE TABLE IF NOT EXISTS onboarding_requests (
  tenant_id uuid NOT NULL, environment text NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), seller_id text NOT NULL,
  system text NOT NULL CHECK(system IN ('kiotviet','sapo','haravan','shopify','export','database','excel')),
  catalog_size text NOT NULL CHECK(catalog_size IN ('under_100','100_1000','1000_10000','over_10000')),
  contact text NOT NULL CHECK(length(contact) BETWEEN 3 AND 200), note text NOT NULL DEFAULT '' CHECK(length(note)<=1000),
  status text NOT NULL DEFAULT 'new' CHECK(status IN ('new','in_progress','done')),
  created_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,environment,id),
  FOREIGN KEY(tenant_id,environment,seller_id) REFERENCES shops(tenant_id,environment,seller_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS onboarding_requests_open ON onboarding_requests(tenant_id,environment,seller_id) WHERE status<>'done';
ALTER TABLE onboarding_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE onboarding_requests FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS(SELECT FROM pg_policies WHERE tablename='onboarding_requests' AND policyname='tenant_scope') THEN
    CREATE POLICY tenant_scope ON onboarding_requests USING(tenant_id=nullif(current_setting('app.tenant',true),'')::uuid AND environment=current_setting('app.environment',true))
      WITH CHECK(tenant_id=nullif(current_setting('app.tenant',true),'')::uuid AND environment=current_setting('app.environment',true));
  END IF;
END $$;
GRANT SELECT,INSERT,UPDATE ON onboarding_requests TO showmeout_app;
REVOKE DELETE ON onboarding_requests FROM showmeout_app;
COMMIT;
