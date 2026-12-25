BEGIN;
-- How far an order paid on delivery has come (ADR 0014). Empty for orders confirmed on a shop's own checkout page.
ALTER TABLE retailer_order_summaries ADD COLUMN IF NOT EXISTS stage text
  CHECK(stage IN ('requested','awaiting_buyer','agreed','shipped','received','rejected','canceled','expired','undelivered'));
-- The retailer's own count of changes to the order, so that a slower reader never puts an older state back.
ALTER TABLE retailer_order_summaries ADD COLUMN IF NOT EXISTS revision bigint NOT NULL DEFAULT 0;
COMMIT;
