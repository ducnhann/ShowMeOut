CREATE TABLE IF NOT EXISTS commerce_controls (
  tenant_id uuid NOT NULL, environment text NOT NULL,
  capability text NOT NULL CHECK(capability IN ('cart','checkout')),
  writes_enabled boolean NOT NULL DEFAULT true,
  changed_by text NOT NULL, changed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,environment,capability), FOREIGN KEY(tenant_id,environment) REFERENCES tenants
);
CREATE TABLE IF NOT EXISTS commerce_control_events (
  tenant_id uuid NOT NULL, environment text NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
  capability text NOT NULL CHECK(capability IN ('cart','checkout')), writes_enabled boolean NOT NULL,
  changed_by text NOT NULL, changed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,environment,id), FOREIGN KEY(tenant_id,environment) REFERENCES tenants
);
DO $$
DECLARE name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['commerce_controls','commerce_control_events'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', name);
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename=name AND policyname='tenant_scope') THEN
      EXECUTE format('CREATE POLICY tenant_scope ON %I USING (tenant_id = nullif(current_setting(''app.tenant'', true), '''')::uuid AND environment = current_setting(''app.environment'', true)) WITH CHECK (tenant_id = nullif(current_setting(''app.tenant'', true), '''')::uuid AND environment = current_setting(''app.environment'', true))', name);
    END IF;
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE ON commerce_controls TO showmeout_app;
GRANT SELECT, INSERT ON commerce_control_events TO showmeout_app;
REVOKE UPDATE, DELETE ON commerce_control_events FROM showmeout_app;
REVOKE DELETE ON commerce_controls FROM showmeout_app;
