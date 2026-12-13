BEGIN;
ALTER TABLE catalog_sources ADD COLUMN IF NOT EXISTS requires_baseline boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS ingestion_keys (
  tenant_id uuid NOT NULL, environment text NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL, key_hash bytea NOT NULL, label text NOT NULL, created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz, last_used_at timestamptz,
  window_start timestamptz, requests integer NOT NULL DEFAULT 0,
  PRIMARY KEY(tenant_id,environment,id),
  FOREIGN KEY(tenant_id,environment,source_id) REFERENCES catalog_sources
);
CREATE TABLE IF NOT EXISTS ingest_snapshots (
  tenant_id uuid NOT NULL, environment text NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL, source_config_version integer NOT NULL,
  origin text NOT NULL CHECK(origin IN ('push_api','file_upload')),
  idempotency_key text NOT NULL, request_hash text NOT NULL,
  mode text NOT NULL CHECK(mode IN ('full_snapshot','partial')),
  revision bigint CHECK(revision>=0), observed_at timestamptz, content_hash text,
  total integer NOT NULL CHECK(total BETWEEN 0 AND 10000), tombstones jsonb NOT NULL DEFAULT '[]',
  state text NOT NULL DEFAULT 'open' CHECK(state IN ('open','staged','previewed','confirmed','queued','blocked','active','rejected','skipped','expired')),
  outcome_code text, rows_quarantined integer, preview jsonb,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(), expires_at timestamptz NOT NULL DEFAULT now()+interval '24 hours',
  terminal_at timestamptz, history jsonb NOT NULL DEFAULT '[]',
  PRIMARY KEY(tenant_id,environment,id), UNIQUE(tenant_id,environment,source_id,idempotency_key),
  UNIQUE(tenant_id,environment,source_id,revision),
  FOREIGN KEY(tenant_id,environment,source_id) REFERENCES catalog_sources,
  CHECK((terminal_at IS NOT NULL)=(state IN ('active','rejected','skipped','expired')))
);
CREATE TABLE IF NOT EXISTS ingest_parts (
  tenant_id uuid NOT NULL, environment text NOT NULL, snapshot_id uuid NOT NULL,
  n integer NOT NULL CHECK(n BETWEEN 1 AND 10000), content_hash text NOT NULL, rows jsonb NOT NULL,
  PRIMARY KEY(tenant_id,environment,snapshot_id,n),
  FOREIGN KEY(tenant_id,environment,snapshot_id) REFERENCES ingest_snapshots
);
DO $$ DECLARE rel text; BEGIN
  FOREACH rel IN ARRAY ARRAY['ingestion_keys','ingest_snapshots','ingest_parts'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',rel);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',rel);
    IF NOT EXISTS(SELECT FROM pg_policies WHERE tablename=rel AND policyname='tenant_scope') THEN
      EXECUTE format('CREATE POLICY tenant_scope ON %I USING(tenant_id=nullif(current_setting(''app.tenant'',true),'''')::uuid AND environment=current_setting(''app.environment'',true))
        WITH CHECK(tenant_id=nullif(current_setting(''app.tenant'',true),'''')::uuid AND environment=current_setting(''app.environment'',true))',rel);
    END IF;
  END LOOP;
END $$;
GRANT SELECT,INSERT,UPDATE ON ingestion_keys,ingest_snapshots,ingest_parts TO showmeout_app;
REVOKE DELETE ON ingestion_keys,ingest_snapshots FROM showmeout_app;
GRANT DELETE ON ingest_parts TO showmeout_app;
COMMIT;
