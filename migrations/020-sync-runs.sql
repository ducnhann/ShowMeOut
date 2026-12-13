BEGIN;
-- Scheduled file feeds (P2-01) keep their first preview beside uploads and pushes.
ALTER TABLE ingest_snapshots DROP CONSTRAINT IF EXISTS ingest_snapshots_origin_check;
ALTER TABLE ingest_snapshots ADD CONSTRAINT ingest_snapshots_origin_check CHECK(origin IN ('push_api','file_upload','file_feed'));
-- feed: what the last accepted fetch said about itself. health_*: the last state the scheduler saw, so one change raises one alert.
ALTER TABLE catalog_sources ADD COLUMN IF NOT EXISTS feed jsonb,
  ADD COLUMN IF NOT EXISTS health_status text, ADD COLUMN IF NOT EXISTS health_since timestamptz;

-- One row for every import attempt that ended, and for every staged snapshot refused before it had one.
-- The shared feed has no shop and no source of its own.
CREATE TABLE IF NOT EXISTS sync_runs (
  tenant_id uuid NOT NULL, environment text NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
  source_id uuid, seller_id text, job_id uuid, snapshot_ref uuid, import_id uuid,
  started_at timestamptz NOT NULL, finished_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  outcome text NOT NULL CHECK(outcome IN ('success','failed','partial','not_modified','rejected')),
  rows_total integer, rows_accepted integer, rows_quarantined integer, error_code text, observed_at timestamptz,
  row_errors jsonb,
  PRIMARY KEY(tenant_id,environment,id),
  FOREIGN KEY(tenant_id,environment,source_id) REFERENCES catalog_sources,
  CHECK((seller_id IS NULL)=(source_id IS NULL))
);
CREATE INDEX IF NOT EXISTS sync_runs_recent ON sync_runs(tenant_id,environment,seller_id,started_at DESC);
ALTER TABLE sync_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE sync_runs FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS(SELECT FROM pg_policies WHERE tablename='sync_runs' AND policyname='tenant_scope') THEN
    CREATE POLICY tenant_scope ON sync_runs USING(tenant_id=nullif(current_setting('app.tenant',true),'')::uuid AND environment=current_setting('app.environment',true))
      WITH CHECK(tenant_id=nullif(current_setting('app.tenant',true),'')::uuid AND environment=current_setting('app.environment',true));
    -- History is kept for 90 days. The application may remove older rows only, and never changes one.
    CREATE POLICY retention ON sync_runs AS RESTRICTIVE FOR DELETE USING(started_at<now()-interval '90 days');
  END IF;
END $$;
GRANT SELECT,INSERT,DELETE ON sync_runs TO showmeout_app;
REVOKE UPDATE ON sync_runs FROM showmeout_app;
COMMIT;
