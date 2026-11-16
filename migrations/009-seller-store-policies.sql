BEGIN;
-- Each marketplace shop publishes its own delivery, returns and contact text. A buyer reads the policy of the shop they are
-- buying from, on that shop's checkout page. The singleton store_policies row stays as the marketplace-wide fallback for a shop
-- that has published nothing.
CREATE TABLE IF NOT EXISTS seller_store_policies(
  seller_id text PRIMARY KEY CHECK(seller_id ~ '^[a-z0-9][a-z0-9_-]{0,63}$'),
  revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
  shipping text NOT NULL DEFAULT '', returns text NOT NULL DEFAULT '', contact text NOT NULL DEFAULT '',
  faq jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now());
-- The six synthetic shops, each with terms of its own so the demo shows a real difference between them. Only inserted when the
-- shop has no row yet, so edited text is never overwritten.
INSERT INTO seller_store_policies(seller_id,shipping,returns,contact,faq) VALUES
  ('smo-official',
   $$Delivery in 2-4 working days nationwide. Flat fee 20,000 VND, free over 500,000 VND. Dispatched the same day for orders placed before 15:00.$$,
   $$30 days to return anything unworn with its tags. We pay return postage. Refunds are issued within 3 working days of the parcel arriving.$$,
   $$official@showmeout.example - Monday to Saturday, 8:00-20:00 (GMT+7)$$,
   $$[{"question":"Do you deliver outside the city?","answer":"Yes, to every province. Remote districts take one or two days longer."},{"question":"Can I exchange for another size?","answer":"Yes, within 30 days. Tell us the size you want and we send it with the return label."}]$$::jsonb),
  ('street-style',
   $$Delivery in 3-6 working days. Fee 25,000 VND. We ship on Tuesdays and Fridays, so an order placed at the weekend leaves on Tuesday.$$,
   $$7 days to return, unworn with tags. Return postage is paid by the buyer unless the item is faulty.$$,
   $$hello@streetstyle.example - Instagram @streetstyle.shop - Monday to Friday, 10:00-18:00$$,
   $$[{"question":"Is the fit true to size?","answer":"Our street cuts run one size large. Take your usual size for a loose fit, one down for a close fit."},{"question":"Do you restock sold-out colours?","answer":"Only limited drops come back, and only if the mill still has the fabric."}]$$::jsonb),
  ('depot-24h',
   $$Same-day dispatch, delivery in 1-2 working days. Delivery is free on every order; that is what the Depot is for.$$,
   $$14 days to return. Bring the parcel to any carrier point; we refund once it reaches the warehouse.$$,
   $$support@depot24h.example - hotline 1900 0000 - every day, 7:00-22:00$$,
   $$[{"question":"How is delivery free?","answer":"We hold stock in the city warehouse, so there is no transfer cost to pass on."},{"question":"Can I collect in person?","answer":"Yes, at the warehouse counter from 8:00 to 17:00 on working days."}]$$::jsonb),
  ('urban-outlet',
   $$Delivery in 4-7 working days. Fee 30,000 VND. Outlet stock ships from the depot once a week, on Thursdays.$$,
   $$Outlet items are sold as seen: returns only for a fault, reported within 48 hours of delivery with a photograph.$$,
   $$care@urbanoutlet.example - Monday to Friday, 9:00-17:00$$,
   $$[{"question":"Why is it cheaper here?","answer":"Past-season stock and overruns, sold at the price the brand released them to us."},{"question":"Are the items new?","answer":"Yes, unworn, though a box or tag may be marked."}]$$::jsonb),
  ('sneaker-hub',
   $$Delivery in 2-3 working days. Fee 15,000 VND. Every pair is checked and photographed before it is boxed.$$,
   $$Try them on indoors. 10 days to return while the soles are unmarked and the box is intact; we pay postage on a wrong-size return.$$,
   $$team@sneakerhub.example - Monday to Saturday, 9:00-19:00$$,
   $$[{"question":"Do you take half sizes?","answer":"Yes. If your size is between two, we suggest the larger one for running shoes."},{"question":"Is the box included?","answer":"Always, and we ship it inside an outer carton so it arrives unbent."}]$$::jsonb),
  ('saigon-basics',
   $$Delivery in 2-5 working days. Fee 10,000 VND, free over 300,000 VND. Orders are packed the next working morning.$$,
   $$15 days to return, unworn and unwashed. We refund to the original payment method once the parcel arrives.$$,
   $$xinchao@saigonbasics.example - Monday to Saturday, 8:30-17:30$$,
   $$[{"question":"Do the colours fade?","answer":"Wash cold and inside out and they hold for years; that is what basics are for."},{"question":"Do you sell gift cards?","answer":"Not yet. Tell us in the chat if you would use one."}]$$::jsonb)
ON CONFLICT(seller_id) DO NOTHING;
GRANT SELECT,INSERT,UPDATE ON seller_store_policies TO retailer_app;
COMMIT;
