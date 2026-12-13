BEGIN;
-- What the uploaded file itself said: headers and rows that could not be read. ingest_parts holds its raw cells until the outcome is a day old.
ALTER TABLE ingest_snapshots ADD COLUMN IF NOT EXISTS file jsonb;
COMMIT;
