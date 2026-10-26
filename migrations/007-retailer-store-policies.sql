BEGIN;
-- Retailer-owned plain-text store policies (shipping, returns, contact, FAQ) that shopping agents quote. Seeded once for the synthetic demo shop.
CREATE TABLE IF NOT EXISTS store_policies(singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),revision bigint NOT NULL CHECK(revision>0),
  shipping text NOT NULL CHECK(char_length(shipping)<=2000),returns text NOT NULL CHECK(char_length(returns)<=2000),contact text NOT NULL CHECK(char_length(contact)<=500),
  faq jsonb NOT NULL CHECK(jsonb_typeof(faq)='array' AND jsonb_array_length(faq)<=10),updated_at timestamptz NOT NULL DEFAULT now());
INSERT INTO store_policies(singleton,revision,shipping,returns,contact,faq) VALUES(true,1,
  $$Nationwide delivery. Each seller's delivery fee and estimated time are shown on the product and confirmed again on the shop's checkout page.
Orders are packed within 1 working day after confirmation. Each seller ships its own order separately.$$,
  $$Returns within 7 days of delivery if the item still has its tags and labels and has not been used.
Manufacturing defects and wrong styles or sizes are exchanged free of charge. Underwear and end-of-season sale items cannot be returned.$$,
  $$Customer support: support@demo-shop.example (8:00–21:00 every day). This is a simulated shop; there is no physical store.$$,
  $$[{"question":"How do I pay?","answer":"This is a simulated shop: orders are confirmed on the shop's page and no payment is collected."},
    {"question":"Do I need an account?","answer":"Not to browse and choose products. Recipient details are entered only on the shop's checkout page."},
    {"question":"How do I choose the right size?","answer":"Each product lists the sizes available. If it does not fit, you can exchange the size within 7 days under the returns policy."},
    {"question":"Can I cancel my order?","answer":"You can cancel before the order is packed by contacting customer support."}]$$)
ON CONFLICT DO NOTHING;
GRANT SELECT,UPDATE ON store_policies TO retailer_app;
COMMIT;
