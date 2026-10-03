CREATE TABLE IF NOT EXISTS tenants (
  tenant_id uuid NOT NULL, environment text NOT NULL CHECK (environment IN ('test','demo','production')),
  PRIMARY KEY (tenant_id, environment)
);
CREATE TABLE IF NOT EXISTS catalogs (
  tenant_id uuid NOT NULL, environment text NOT NULL,
  generation integer NOT NULL DEFAULT 0, source_revision bigint NOT NULL DEFAULT -1,
  source_hash text, activated_at timestamptz,
  PRIMARY KEY (tenant_id, environment), FOREIGN KEY (tenant_id, environment) REFERENCES tenants
);
CREATE TABLE IF NOT EXISTS mappings (
  tenant_id uuid NOT NULL, environment text NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
  definition jsonb NOT NULL, approved_by text NOT NULL, approved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, environment, id), FOREIGN KEY (tenant_id, environment) REFERENCES tenants
);
CREATE TABLE IF NOT EXISTS identities (
  tenant_id uuid NOT NULL, environment text NOT NULL, kind text NOT NULL CHECK (kind IN ('product','variant')),
  source_id text NOT NULL, canonical_id uuid NOT NULL DEFAULT gen_random_uuid(),
  PRIMARY KEY (tenant_id, environment, kind, source_id),
  UNIQUE (tenant_id, environment, canonical_id), FOREIGN KEY (tenant_id, environment) REFERENCES tenants
);
CREATE TABLE IF NOT EXISTS variants (
  tenant_id uuid NOT NULL, environment text NOT NULL, source_id text NOT NULL,
  canonical_id uuid NOT NULL, product_id uuid NOT NULL, mapping_id uuid NOT NULL,
  item jsonb NOT NULL, search_text text NOT NULL,
  observed_at timestamptz NOT NULL, commercial_expires_at timestamptz NOT NULL, descriptive_expires_at timestamptz NOT NULL,
  tombstone_revision bigint, generation integer NOT NULL,
  PRIMARY KEY (tenant_id, environment, source_id), UNIQUE (tenant_id, environment, canonical_id),
  FOREIGN KEY (tenant_id, environment, canonical_id) REFERENCES identities(tenant_id, environment, canonical_id),
  FOREIGN KEY (tenant_id, environment, product_id) REFERENCES identities(tenant_id, environment, canonical_id),
  FOREIGN KEY (tenant_id, environment, mapping_id) REFERENCES mappings
);
CREATE TABLE IF NOT EXISTS imports (
  tenant_id uuid NOT NULL, environment text NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
  mapping_id uuid NOT NULL, generation integer NOT NULL, source_revision bigint NOT NULL,
  received integer NOT NULL, accepted integer NOT NULL, quarantined integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, environment, id), FOREIGN KEY (tenant_id, environment, mapping_id) REFERENCES mappings
);
CREATE TABLE IF NOT EXISTS quarantine (
  tenant_id uuid NOT NULL, environment text NOT NULL, import_id uuid NOT NULL, source_id text NOT NULL,
  reason text NOT NULL, PRIMARY KEY (tenant_id, environment, import_id, source_id),
  FOREIGN KEY (tenant_id, environment, import_id) REFERENCES imports
);
CREATE TABLE IF NOT EXISTS jobs (
  tenant_id uuid NOT NULL, environment text NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), mapping_id uuid NOT NULL,
  state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','running','succeeded','dead')),
  lease uuid, lease_until timestamptz, attempts integer NOT NULL DEFAULT 0,
  available_at timestamptz NOT NULL DEFAULT now(), error_code text,
  PRIMARY KEY (tenant_id, environment, id), FOREIGN KEY (tenant_id, environment, mapping_id) REFERENCES mappings
);
CREATE UNIQUE INDEX IF NOT EXISTS one_import_job ON jobs(tenant_id, environment, mapping_id) WHERE state IN ('pending','running');
CREATE TABLE IF NOT EXISTS request_limits (
  tenant_id uuid NOT NULL, environment text NOT NULL, client_key text NOT NULL,
  window_start timestamptz NOT NULL, requests integer NOT NULL,
  PRIMARY KEY (tenant_id, environment, client_key, window_start), FOREIGN KEY (tenant_id, environment) REFERENCES tenants
);
CREATE TABLE IF NOT EXISTS commerce_grants (
  tenant_id uuid NOT NULL, environment text NOT NULL, subject text NOT NULL, client_id text NOT NULL,
  status text NOT NULL CHECK(status IN ('active','revoked')), updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,environment,subject,client_id), FOREIGN KEY (tenant_id,environment) REFERENCES tenants
);
CREATE TABLE IF NOT EXISTS operation_intents (
  tenant_id uuid NOT NULL, environment text NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
  subject text NOT NULL, client_id text NOT NULL, slot text NOT NULL, kind text NOT NULL,
  request_hash text NOT NULL, input jsonb NOT NULL,
  state text NOT NULL CHECK(state IN ('prepared','executing','succeeded','failed_confirmed','unknown_outcome','expired')),
  outcome jsonb, lease uuid, lease_until timestamptz, valid_until timestamptz NOT NULL DEFAULT now()+interval '30 minutes',
  retry_until timestamptz NOT NULL DEFAULT now()+interval '24 hours', last_recovery_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,environment,id), FOREIGN KEY (tenant_id,environment,subject,client_id)
    REFERENCES commerce_grants(tenant_id,environment,subject,client_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS one_unresolved_operation_slot ON operation_intents(tenant_id,environment,subject,client_id,slot)
  WHERE state IN ('prepared','executing','unknown_outcome');
CREATE TABLE IF NOT EXISTS owned_resources (
  tenant_id uuid NOT NULL, environment text NOT NULL, subject text NOT NULL, client_id text NOT NULL,
  kind text NOT NULL CHECK(kind IN ('cart','checkout')), retailer_id uuid NOT NULL, operation_id uuid NOT NULL,
  expires_at timestamptz NOT NULL, PRIMARY KEY (tenant_id,environment,kind,retailer_id),
  FOREIGN KEY (tenant_id,environment,subject,client_id) REFERENCES commerce_grants(tenant_id,environment,subject,client_id),
  FOREIGN KEY (tenant_id,environment,operation_id) REFERENCES operation_intents(tenant_id,environment,id)
);
DO $$
DECLARE name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['tenants','catalogs','mappings','identities','variants','imports','quarantine','jobs','request_limits','commerce_grants','operation_intents','owned_resources'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', name);
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = name AND policyname = 'tenant_scope') THEN
      EXECUTE format('CREATE POLICY tenant_scope ON %I USING (tenant_id = nullif(current_setting(''app.tenant'', true), '''')::uuid AND environment = current_setting(''app.environment'', true)) WITH CHECK (tenant_id = nullif(current_setting(''app.tenant'', true), '''')::uuid AND environment = current_setting(''app.environment'', true))', name);
    END IF;
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO showmeout_app;
REVOKE UPDATE, DELETE ON mappings FROM showmeout_app;

