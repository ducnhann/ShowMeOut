BEGIN;
CREATE TABLE IF NOT EXISTS catalog_sources (
  tenant_id uuid NOT NULL, environment text NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
  seller_id text NOT NULL CHECK (seller_id ~ '^[a-z0-9][a-z0-9-]{2,39}$'),
  kind text NOT NULL CHECK (kind IN ('retailer_rest','push_api','file_upload','file_feed','kiotviet')),
  state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft','active','paused','disabled')),
  authoritative boolean NOT NULL DEFAULT false,
  config jsonb NOT NULL DEFAULT '{}', config_version integer NOT NULL DEFAULT 1 CHECK (config_version>0),
  secret_ciphertext bytea, secret_key_id text,
  refresh_seconds integer CHECK (refresh_seconds BETWEEN 120 AND 86400),
  next_run_at timestamptz, last_run_at timestamptz, last_success_at timestamptz,
  last_observed_at timestamptz, last_revision bigint, last_hash text, last_error_code text,
  created_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,environment,id), UNIQUE(tenant_id,environment,seller_id,id),
  FOREIGN KEY(tenant_id,environment,seller_id) REFERENCES shops,
  CHECK ((secret_ciphertext IS NULL)=(secret_key_id IS NULL)),
  CHECK (kind NOT IN ('push_api','file_upload') OR refresh_seconds IS NULL),
  CHECK ((state<>'active' OR authoritative) AND (NOT authoritative OR state IN ('active','paused')))
);
-- A paused incumbent still owns the shop. Only a switch can release it.
CREATE UNIQUE INDEX IF NOT EXISTS one_shop_authority ON catalog_sources(tenant_id,environment,seller_id) WHERE authoritative;
CREATE TABLE IF NOT EXISTS catalog_row_revisions (
  tenant_id uuid NOT NULL, environment text NOT NULL, source_id uuid NOT NULL, variant_key text NOT NULL,
  revision bigint NOT NULL, item jsonb NOT NULL,
  PRIMARY KEY(tenant_id,environment,source_id,variant_key),
  FOREIGN KEY(tenant_id,environment,source_id) REFERENCES catalog_sources
);
ALTER TABLE mappings ADD COLUMN IF NOT EXISTS source_id uuid;
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS source_id uuid,
  ADD COLUMN IF NOT EXISTS source_config_version integer, ADD COLUMN IF NOT EXISTS snapshot_ref uuid,
  ADD COLUMN IF NOT EXISTS reviewed_generation integer, ADD COLUMN IF NOT EXISTS approval jsonb;
ALTER TABLE variants ADD COLUMN IF NOT EXISTS catalog_source_id uuid;

-- The migration role can bind historical approvals. The application still cannot update mappings.
WITH legacy AS (
  SELECT tenant_id,environment,seller_id FROM mappings WHERE seller_id IS NOT NULL AND source_id IS NULL
  UNION SELECT tenant_id,environment,seller_id FROM shop_catalogs c WHERE NOT EXISTS
    (SELECT FROM catalog_sources s WHERE (s.tenant_id,s.environment,s.seller_id)=(c.tenant_id,c.environment,c.seller_id))
)
INSERT INTO catalog_sources(tenant_id,environment,seller_id,kind,state,authoritative,last_revision,last_hash,created_by)
SELECT tenant_id,environment,seller_id,'retailer_rest',CASE WHEN generation>0 THEN 'paused' ELSE 'draft' END,
  coalesce(generation>0,false),nullif(source_revision,-1),source_hash,'migration-017'
FROM legacy LEFT JOIN shop_catalogs USING(tenant_id,environment,seller_id);

UPDATE mappings m SET source_id=s.id FROM catalog_sources s
WHERE m.source_id IS NULL AND s.created_by='migration-017'
  AND (s.tenant_id,s.environment,s.seller_id)=(m.tenant_id,m.environment,m.seller_id);
UPDATE jobs j SET source_id=m.source_id, source_config_version=1,
  state=CASE WHEN j.state IN ('pending','running') THEN 'dead' ELSE j.state END,
  error_code=CASE WHEN j.state IN ('pending','running') THEN 'source_superseded' ELSE j.error_code END,
  lease=NULL,lease_until=NULL
FROM mappings m WHERE j.source_id IS NULL AND (j.tenant_id,j.environment,j.seller_id,j.mapping_id)=(m.tenant_id,m.environment,m.seller_id,m.id);
WITH bound AS (
  UPDATE variants v SET catalog_source_id=m.source_id FROM mappings m
  WHERE v.catalog_source_id IS NULL AND m.source_id IS NOT NULL
    AND (v.tenant_id,v.environment,v.mapping_id)=(m.tenant_id,m.environment,m.id)
    AND starts_with(v.source_id,'shop:'||m.seller_id||':')
  RETURNING v.*
)
INSERT INTO catalog_row_revisions SELECT tenant_id,environment,catalog_source_id,source_id,(item->>'sourceRevision')::bigint,item FROM bound;

DO $$ BEGIN
  IF EXISTS(SELECT FROM jobs j JOIN mappings m ON (m.tenant_id,m.environment,m.id)=(j.tenant_id,j.environment,j.mapping_id)
    WHERE j.seller_id IS DISTINCT FROM m.seller_id) OR EXISTS(
    SELECT FROM variants v JOIN mappings m ON (m.tenant_id,m.environment,m.id)=(v.tenant_id,v.environment,v.mapping_id)
    WHERE v.catalog_source_id IS DISTINCT FROM m.source_id) THEN
    RAISE EXCEPTION 'ambiguous_catalog_ownership';
  END IF;
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid='mappings'::regclass AND conname='mapping_source_binding') THEN
    ALTER TABLE mappings ADD CONSTRAINT mapping_source_binding CHECK ((source_id IS NULL)=(seller_id IS NULL)),
      ADD FOREIGN KEY(tenant_id,environment,seller_id,source_id) REFERENCES catalog_sources(tenant_id,environment,seller_id,id),
      ADD UNIQUE(tenant_id,environment,id,seller_id,source_id);
    ALTER TABLE jobs ADD CHECK ((seller_id IS NULL)=(source_id IS NULL) AND (source_id IS NULL)=(source_config_version IS NULL) AND source_config_version>0),
      ADD FOREIGN KEY(tenant_id,environment,mapping_id,seller_id,source_id) REFERENCES mappings(tenant_id,environment,id,seller_id,source_id);
    ALTER TABLE variants ADD FOREIGN KEY(tenant_id,environment,catalog_source_id) REFERENCES catalog_sources;
  END IF;
END $$;

-- MATCH SIMPLE skips nullable foreign keys. A shared job must also reference a shared mapping.
CREATE OR REPLACE FUNCTION check_job_mapping_scope() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS(SELECT FROM mappings m
    WHERE (m.tenant_id,m.environment,m.id)=(NEW.tenant_id,NEW.environment,NEW.mapping_id)
      AND m.seller_id IS NOT DISTINCT FROM NEW.seller_id AND m.source_id IS NOT DISTINCT FROM NEW.source_id)
  THEN RAISE EXCEPTION 'mapping_not_found' USING ERRCODE='23503'; END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER job_mapping_scope BEFORE INSERT OR UPDATE OF tenant_id,environment,mapping_id,seller_id,source_id
ON jobs FOR EACH ROW EXECUTE FUNCTION check_job_mapping_scope();

DROP INDEX IF EXISTS one_import_job;
CREATE UNIQUE INDEX one_import_job ON jobs(tenant_id,environment,mapping_id)
  WHERE state IN ('pending','running') AND snapshot_ref IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS one_staged_job ON jobs(tenant_id,environment,snapshot_ref) WHERE snapshot_ref IS NOT NULL;

ALTER TABLE platform_events DROP CONSTRAINT IF EXISTS platform_events_kind_check;
ALTER TABLE platform_events ADD CONSTRAINT platform_events_kind_check CHECK(kind IN ('seller','product','source'));
ALTER TABLE platform_events DROP CONSTRAINT IF EXISTS platform_events_state_check;
ALTER TABLE platform_events ADD CONSTRAINT platform_events_state_check CHECK(
  CASE WHEN kind='source' THEN state IN ('draft','paused','disabled','active')
  ELSE state IN ('active','suspended','locked','visible','hidden','removed','rejected','pending_review') END);

DO $$ DECLARE rel text; BEGIN
  FOREACH rel IN ARRAY ARRAY['catalog_sources','catalog_row_revisions'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',rel);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',rel);
    IF NOT EXISTS(SELECT FROM pg_policies WHERE tablename=rel AND policyname='tenant_scope') THEN
      EXECUTE format('CREATE POLICY tenant_scope ON %I USING(tenant_id=nullif(current_setting(''app.tenant'',true),'''')::uuid AND environment=current_setting(''app.environment'',true))
        WITH CHECK(tenant_id=nullif(current_setting(''app.tenant'',true),'''')::uuid AND environment=current_setting(''app.environment'',true))',rel);
    END IF;
  END LOOP;
END $$;
GRANT SELECT,INSERT,UPDATE ON catalog_sources,catalog_row_revisions TO showmeout_app;
REVOKE DELETE ON catalog_sources,catalog_row_revisions FROM showmeout_app;
COMMIT;
