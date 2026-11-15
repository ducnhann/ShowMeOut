BEGIN;
-- Who may use the retailer portal for this tenant. Auth0 still proves who someone is; this table says what they may do here, so a
-- new retailer is approved in the portal instead of in the Auth0 dashboard. Subjects listed in AUTH_OPERATOR_SUBJECTS and
-- AUTH_SUPER_ADMIN_SUBJECTS are seeded as approved, so an existing deployment keeps working with no change.
CREATE TABLE IF NOT EXISTS operators(tenant_id uuid NOT NULL,environment text NOT NULL,
  subject text NOT NULL CHECK(length(subject) BETWEEN 1 AND 200),
  email text CHECK(email IS NULL OR length(email) BETWEEN 3 AND 254),
  role text NOT NULL DEFAULT 'operator' CHECK(role IN ('operator','super_admin')),
  state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','approved','revoked')),
  requested_at timestamptz NOT NULL DEFAULT now(),decided_at timestamptz,decided_by text CHECK(decided_by IS NULL OR length(decided_by)<=200),
  PRIMARY KEY(tenant_id,environment,subject),FOREIGN KEY(tenant_id,environment) REFERENCES tenants);
-- Every decision is kept: who was changed, to what, by whom (the actor is hashed, as in the other retailer events).
CREATE TABLE IF NOT EXISTS operator_events(tenant_id uuid NOT NULL,environment text NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),
  subject text NOT NULL,state text NOT NULL CHECK(state IN ('pending','approved','revoked')),role text NOT NULL CHECK(role IN ('operator','super_admin')),
  actor_hash text NOT NULL CHECK(actor_hash ~ '^[0-9a-f]{64}$'),changed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,environment,id),FOREIGN KEY(tenant_id,environment) REFERENCES tenants);
CREATE INDEX IF NOT EXISTS operator_events_recent ON operator_events(tenant_id,environment,changed_at DESC);
DO $$ DECLARE name text;BEGIN
  FOREACH name IN ARRAY ARRAY['operators','operator_events'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',name);EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',name);
    IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE tablename=name AND policyname='tenant_scope') THEN
      EXECUTE format('CREATE POLICY tenant_scope ON %I USING(tenant_id=nullif(current_setting(''app.tenant'',true),'''')::uuid AND environment=current_setting(''app.environment'',true)) WITH CHECK(tenant_id=nullif(current_setting(''app.tenant'',true),'''')::uuid AND environment=current_setting(''app.environment'',true))',name);
    END IF;
  END LOOP;
END $$;
GRANT SELECT,INSERT,UPDATE ON operators TO showmeout_app;
GRANT SELECT,INSERT ON operator_events TO showmeout_app;
REVOKE DELETE ON operators FROM showmeout_app;
REVOKE UPDATE,DELETE ON operator_events FROM showmeout_app;
COMMIT;
