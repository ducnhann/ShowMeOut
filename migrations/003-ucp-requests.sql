CREATE TABLE IF NOT EXISTS ucp_requests (
  tenant_id uuid NOT NULL, environment text NOT NULL, subject text NOT NULL, client_id text NOT NULL,
  key uuid NOT NULL, operation_id uuid NOT NULL, method text NOT NULL, path text NOT NULL, input jsonb NOT NULL,
  response jsonb, http_status integer, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,environment,subject,client_id,key),
  FOREIGN KEY(tenant_id,environment,subject,client_id) REFERENCES commerce_grants(tenant_id,environment,subject,client_id)
);
ALTER TABLE ucp_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE ucp_requests FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS isolation ON ucp_requests;
CREATE POLICY isolation ON ucp_requests USING (
  tenant_id=nullif(current_setting('app.tenant',true),'')::uuid AND environment=current_setting('app.environment',true)
) WITH CHECK (
  tenant_id=nullif(current_setting('app.tenant',true),'')::uuid AND environment=current_setting('app.environment',true)
);
GRANT SELECT,INSERT,UPDATE ON ucp_requests TO showmeout_app;
