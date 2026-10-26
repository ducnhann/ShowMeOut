BEGIN;
-- The shop (marketplace seller) a confirmed order belongs to, so orders and sales can be read per shop. Orders recorded before
-- this column existed keep NULL and read as an unknown shop; nothing is backfilled by guessing.
ALTER TABLE retailer_order_summaries ADD COLUMN IF NOT EXISTS seller_id text CHECK(seller_id ~ '^[a-z0-9][a-z0-9_-]{0,63}$');
ALTER TABLE retailer_order_summaries ADD COLUMN IF NOT EXISTS seller_name text CHECK(char_length(seller_name) BETWEEN 1 AND 120);
COMMIT;
