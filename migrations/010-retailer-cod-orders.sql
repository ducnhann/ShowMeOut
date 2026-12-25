BEGIN;
-- Orders paid on delivery, for shops without a website of their own (ADR 0014). orders keeps the goods the buyer asked for and whether
-- the order still stands. Everything that happens between the request and the parcel is here.
CREATE SEQUENCE IF NOT EXISTS cod_order_changes;
CREATE TABLE IF NOT EXISTS cod_orders(
  order_id uuid PRIMARY KEY REFERENCES orders(id),code text NOT NULL UNIQUE,seller_id text NOT NULL,seller_name text NOT NULL,
  stage text NOT NULL DEFAULT 'requested' CHECK(stage IN ('requested','awaiting_buyer','agreed','shipped','received','rejected','canceled','expired','undelivered')),
  revision integer NOT NULL DEFAULT 1,change bigint NOT NULL DEFAULT nextval('cod_order_changes'),
  language text NOT NULL DEFAULT 'vi' CHECK(language IN ('vi','en')),items jsonb NOT NULL,subtotal bigint NOT NULL,discount bigint NOT NULL,recipient jsonb NOT NULL,
  shipping_fee bigint CHECK(shipping_fee>=0),shop_message text,reason text,ended_by text CHECK(ended_by IN ('buyer','shop','system')),
  -- When this step ends by itself. Empty: it waits.
  due_at timestamptz,reminded_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),shipped_at timestamptz,ended_at timestamptz);
CREATE INDEX IF NOT EXISTS cod_orders_seller ON cod_orders(seller_id,created_at DESC);
CREATE INDEX IF NOT EXISTS cod_orders_change ON cod_orders(change);
CREATE INDEX IF NOT EXISTS cod_orders_due ON cod_orders(due_at) WHERE due_at IS NOT NULL;
-- The buyer's private links. Each email carries a random code of its own, and only its hash is stored.
CREATE TABLE IF NOT EXISTS cod_order_links(token_hash text PRIMARY KEY,order_id uuid NOT NULL REFERENCES cod_orders(order_id),created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS cod_order_links_order ON cod_order_links(order_id);
CREATE TABLE IF NOT EXISTS cod_complaints(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),order_id uuid NOT NULL REFERENCES cod_orders(order_id),
  message text NOT NULL,reply text,created_at timestamptz NOT NULL DEFAULT now(),replied_at timestamptz);
CREATE INDEX IF NOT EXISTS cod_complaints_order ON cod_complaints(order_id);
-- Emails to send, written with the change they are about. No text and no link is kept: both are made when the email leaves.
CREATE TABLE IF NOT EXISTS cod_mail(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),order_id uuid NOT NULL REFERENCES cod_orders(order_id),
  kind text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),next_at timestamptz NOT NULL DEFAULT now(),attempts integer NOT NULL DEFAULT 0,sent_at timestamptz);
CREATE INDEX IF NOT EXISTS cod_mail_waiting ON cod_mail(next_at) WHERE sent_at IS NULL;
CREATE INDEX IF NOT EXISTS cod_mail_order ON cod_mail(order_id);
-- Whether this checkout ends in a request to the shop, paid on delivery, so that ShowMeOut can say so before the buyer opens the page.
ALTER TABLE checkouts ADD COLUMN IF NOT EXISTS pay_on_delivery boolean NOT NULL DEFAULT false;
-- One-time codes that prove the buyer reads the address they typed.
CREATE TABLE IF NOT EXISTS checkout_email_codes(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),checkout_id uuid NOT NULL REFERENCES checkouts(id),
  email_hash text NOT NULL,code_hash text NOT NULL,attempts integer NOT NULL DEFAULT 0,created_at timestamptz NOT NULL DEFAULT now(),expires_at timestamptz NOT NULL);
CREATE INDEX IF NOT EXISTS checkout_email_codes_checkout ON checkout_email_codes(checkout_id,created_at DESC);
CREATE INDEX IF NOT EXISTS checkout_email_codes_email ON checkout_email_codes(email_hash,created_at DESC);
GRANT USAGE ON SEQUENCE cod_order_changes TO retailer_app;
GRANT SELECT,INSERT,UPDATE ON cod_orders,cod_complaints,cod_mail TO retailer_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON cod_order_links,checkout_email_codes TO retailer_app;
COMMIT;
