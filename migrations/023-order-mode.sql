BEGIN;
-- Where a buyer finishes an order from this shop (ADR 0013): in ShowMeOut's own cart, or on the product's page on the shop's website.
-- Shops registered before this file keep the cart they already had. This file runs again with later migrations and then changes nothing.
ALTER TABLE shops ADD COLUMN IF NOT EXISTS order_mode text NOT NULL DEFAULT 'showmeout' CHECK(order_mode IN ('showmeout','website'));
DO $$ BEGIN
  IF NOT EXISTS(SELECT FROM pg_constraint WHERE conrelid='shops'::regclass AND conname='shops_order_website') THEN
    ALTER TABLE shops ADD CONSTRAINT shops_order_website CHECK(order_mode='showmeout' OR website IS NOT NULL);
  END IF;
END $$;
COMMIT;
