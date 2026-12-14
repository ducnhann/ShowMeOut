BEGIN;
-- Whether AI channels may show a registered shop (P1-17). A shop that was already running when this file first runs stays shown.
-- Every other shop starts hidden, until its operator turns it on. This file runs again with later migrations and then changes nothing.
DO $$ BEGIN
  IF NOT EXISTS(SELECT FROM pg_attribute WHERE attrelid='shops'::regclass AND attname='visibility' AND NOT attisdropped) THEN
    ALTER TABLE shops ADD COLUMN visibility text NOT NULL DEFAULT 'not_live' CHECK(visibility IN ('not_live','live','paused')),
      ADD COLUMN visibility_changed_at timestamptz;
    -- The table's owner reads no rows under its own policy.
    ALTER TABLE shops NO FORCE ROW LEVEL SECURITY;
    UPDATE shops SET visibility='live' WHERE state='active';
    ALTER TABLE shops FORCE ROW LEVEL SECURITY;
  END IF;
END $$;
COMMIT;
