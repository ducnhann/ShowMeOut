BEGIN;
-- The marketplace seller (snapshot nguoi_ban) a checkout belongs to; the hosted page is branded with its name.
ALTER TABLE checkouts ADD COLUMN IF NOT EXISTS seller_id text;
ALTER TABLE checkouts ADD COLUMN IF NOT EXISTS seller_name text;
COMMIT;
