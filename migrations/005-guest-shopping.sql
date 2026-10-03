BEGIN;
CREATE TABLE IF NOT EXISTS guest_sessions (
 tenant_id uuid NOT NULL, environment text NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
 token_hash text NOT NULL, client_id text NOT NULL, expires_at timestamptz NOT NULL DEFAULT now()+interval '24 hours',
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(tenant_id,environment,id),
 UNIQUE(tenant_id,environment,token_hash), FOREIGN KEY(tenant_id,environment) REFERENCES tenants
);
CREATE TABLE IF NOT EXISTS shopping_limits (
 tenant_id uuid NOT NULL, environment text NOT NULL, key text NOT NULL, window_start timestamptz NOT NULL,
 requests integer NOT NULL, PRIMARY KEY(tenant_id,environment,key,window_start), FOREIGN KEY(tenant_id,environment) REFERENCES tenants
);
ALTER TABLE guest_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE guest_sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE shopping_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE shopping_limits FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS guest_scope ON guest_sessions;
CREATE POLICY guest_scope ON guest_sessions USING(tenant_id=nullif(current_setting('app.tenant',true),'')::uuid AND environment=current_setting('app.environment',true)) WITH CHECK(tenant_id=nullif(current_setting('app.tenant',true),'')::uuid AND environment=current_setting('app.environment',true));
DROP POLICY IF EXISTS shopping_limit_scope ON shopping_limits;
CREATE POLICY shopping_limit_scope ON shopping_limits USING(tenant_id=nullif(current_setting('app.tenant',true),'')::uuid AND environment=current_setting('app.environment',true)) WITH CHECK(tenant_id=nullif(current_setting('app.tenant',true),'')::uuid AND environment=current_setting('app.environment',true));
GRANT SELECT,INSERT,UPDATE,DELETE ON guest_sessions,shopping_limits TO showmeout_app;
COMMIT;
