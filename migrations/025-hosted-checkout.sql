BEGIN;
-- ADR 0016. A shop's website counts once the shop has shown that it is its own. Empty: not shown for the address in website_checked.
ALTER TABLE shops ADD COLUMN IF NOT EXISTS website_verified text;
ALTER TABLE shops ADD COLUMN IF NOT EXISTS website_verified_at timestamptz;
-- Whether the shop has finished its settings for orders paid on delivery and takes orders. A copy for search: the retailer decides again on every order.
ALTER TABLE shops ADD COLUMN IF NOT EXISTS hosted_ready boolean NOT NULL DEFAULT false;
-- Product pages that did not open when the shop had them tried. Such an offer is not sold until a new try succeeds.
CREATE TABLE IF NOT EXISTS shop_link_failures(tenant_id uuid NOT NULL,environment text NOT NULL,seller_id text NOT NULL,url text NOT NULL,reason text NOT NULL,checked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,environment,seller_id,url));
ALTER TABLE shop_link_failures ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_link_failures FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF NOT EXISTS(SELECT FROM pg_policies WHERE tablename='shop_link_failures' AND policyname='tenant_scope') THEN
    CREATE POLICY tenant_scope ON shop_link_failures USING(tenant_id=nullif(current_setting('app.tenant',true),'')::uuid AND environment=current_setting('app.environment',true))
      WITH CHECK(tenant_id=nullif(current_setting('app.tenant',true),'')::uuid AND environment=current_setting('app.environment',true));
  END IF;
  IF (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid='retailer_order_summaries'::regclass AND conname='retailer_order_summaries_stage_check') NOT LIKE '%preparing%' THEN
    ALTER TABLE retailer_order_summaries DROP CONSTRAINT retailer_order_summaries_stage_check;
    UPDATE retailer_order_summaries SET stage=CASE stage WHEN 'agreed' THEN 'preparing' WHEN 'received' THEN 'completed' WHEN 'expired' THEN 'canceled' WHEN 'undelivered' THEN 'canceled' ELSE stage END WHERE stage IS NOT NULL;
    ALTER TABLE retailer_order_summaries ADD CONSTRAINT retailer_order_summaries_stage_check CHECK(stage IN ('requested','awaiting_buyer','preparing','shipped','delivered','delivery_failed','completed','canceled','rejected'));
  END IF;
END $$;
GRANT SELECT,INSERT,UPDATE,DELETE ON shop_link_failures TO showmeout_app;
COMMIT;
