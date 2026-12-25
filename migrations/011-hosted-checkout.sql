BEGIN;
-- Shops that sell through ShowMeOut and are paid on delivery (ADR 0016): their own settings, a purchase that spans several shops, order
-- history, changes the buyer has to agree to, and complaints. Runs again with later migrations and then changes nothing.
CREATE TABLE IF NOT EXISTS seller_checkouts(seller_id text PRIMARY KEY,seller_name text NOT NULL,draft jsonb NOT NULL DEFAULT '{}',revision integer NOT NULL DEFAULT 0,
  order_email text,order_email_verified_at timestamptz,accepting boolean NOT NULL DEFAULT true,version integer NOT NULL DEFAULT 0,active jsonb,active_revision integer,logo bytea,updated_at timestamptz NOT NULL DEFAULT now());
-- Every set of settings that was ever in use. Orders name the version they were made with.
CREATE TABLE IF NOT EXISTS seller_checkout_versions(seller_id text NOT NULL REFERENCES seller_checkouts(seller_id),version integer NOT NULL,settings jsonb NOT NULL,actor text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(seller_id,version));
-- One-time codes. subject names what is being proven: a purchase or a shop's order address. Neither code nor address is stored in the clear.
CREATE TABLE IF NOT EXISTS email_codes(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),subject text NOT NULL,email_hash text NOT NULL,code_hash text NOT NULL,attempts integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),expires_at timestamptz NOT NULL);
CREATE INDEX IF NOT EXISTS email_codes_subject ON email_codes(subject,created_at DESC);
CREATE INDEX IF NOT EXISTS email_codes_email ON email_codes(email_hash,created_at DESC);
-- One browser ordering from one or more shops: whom to deliver to and which address was proven.
CREATE TABLE IF NOT EXISTS purchases(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),owner_key text NOT NULL,token_hash text NOT NULL UNIQUE,recipient jsonb,verified_email text,
  results jsonb NOT NULL DEFAULT '{}',created_at timestamptz NOT NULL DEFAULT now(),expires_at timestamptz NOT NULL);
ALTER TABLE checkouts ADD COLUMN IF NOT EXISTS channel text;
-- Keeps the shops of one purchase in the order they were added.
ALTER TABLE checkouts ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE cod_orders ADD COLUMN IF NOT EXISTS purchase_id uuid REFERENCES purchases(id);
ALTER TABLE cod_orders ADD COLUMN IF NOT EXISTS channel text;
-- What was agreed when the order was placed: settings version, fee rule, free delivery, terms.
ALTER TABLE cod_orders ADD COLUMN IF NOT EXISTS terms jsonb;
-- The order as it was placed. Empty while nothing has changed.
ALTER TABLE cod_orders ADD COLUMN IF NOT EXISTS original jsonb;
ALTER TABLE cod_orders ADD COLUMN IF NOT EXISTS reason_code text;
-- What was left of the shop's time when it asked the buyer.
ALTER TABLE cod_orders ADD COLUMN IF NOT EXISTS answer_left interval;
ALTER TABLE cod_orders ADD COLUMN IF NOT EXISTS delivered_at timestamptz;
ALTER TABLE cod_orders ADD COLUMN IF NOT EXISTS nudged_at timestamptz;
ALTER TABLE cod_orders ADD COLUMN IF NOT EXISTS due_noticed_at timestamptz;
-- Order code, name and phone without accents, for the shop's search box.
ALTER TABLE cod_orders ADD COLUMN IF NOT EXISTS search text;
CREATE TABLE IF NOT EXISTS cod_events(id bigserial PRIMARY KEY,order_id uuid NOT NULL REFERENCES cod_orders(order_id),revision integer NOT NULL,actor text NOT NULL CHECK(actor IN ('buyer','shop','admin','system')),
  actor_hash text,kind text NOT NULL,reason_code text,reason text,created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS cod_events_order ON cod_events(order_id,id);
CREATE TABLE IF NOT EXISTS cod_proposals(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),order_id uuid NOT NULL REFERENCES cod_orders(order_id),revision integer NOT NULL,items jsonb NOT NULL,subtotal bigint NOT NULL,discount bigint NOT NULL,
  reason_code text,reason text,state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','accepted','declined','withdrawn','canceled','expired')),created_at timestamptz NOT NULL DEFAULT now(),decided_at timestamptz);
CREATE UNIQUE INDEX IF NOT EXISTS cod_proposals_pending ON cod_proposals(order_id) WHERE state='pending';
CREATE TABLE IF NOT EXISTS cod_cases(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),code text NOT NULL UNIQUE,order_id uuid NOT NULL REFERENCES cod_orders(order_id),seller_id text NOT NULL,reason text NOT NULL,wish text NOT NULL,
  state text NOT NULL DEFAULT 'waiting_shop' CHECK(state IN ('waiting_shop','waiting_buyer','needs_admin','reviewing','remedy_required','resolved','closed')),revision integer NOT NULL DEFAULT 1,
  due_at timestamptz,overdue boolean NOT NULL DEFAULT false,handler text,decision jsonb,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS cod_cases_order ON cod_cases(order_id);
CREATE INDEX IF NOT EXISTS cod_cases_seller ON cod_cases(seller_id,created_at DESC);
CREATE TABLE IF NOT EXISTS cod_case_messages(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),case_id uuid NOT NULL REFERENCES cod_cases(id),actor text NOT NULL,kind text NOT NULL,body text NOT NULL,offer text,created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX IF NOT EXISTS cod_case_messages_case ON cod_case_messages(case_id,created_at);
CREATE TABLE IF NOT EXISTS cod_case_photos(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),case_id uuid NOT NULL REFERENCES cod_cases(id),message_id uuid NOT NULL REFERENCES cod_case_messages(id),image bytea NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS cod_case_photos_message ON cod_case_photos(message_id);
-- What the Portal shows to a shop or to ShowMeOut, written with the change it is about.
CREATE TABLE IF NOT EXISTS notices(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),audience text NOT NULL CHECK(audience IN ('shop','admin')),seller_id text NOT NULL,kind text NOT NULL,order_id uuid NOT NULL REFERENCES cod_orders(order_id),
  case_id uuid REFERENCES cod_cases(id),created_at timestamptz NOT NULL DEFAULT now(),read_at timestamptz);
CREATE INDEX IF NOT EXISTS notices_audience ON notices(audience,seller_id,created_at DESC);
ALTER TABLE cod_mail ADD COLUMN IF NOT EXISTS case_id uuid REFERENCES cod_cases(id);
-- Admin mail goes to several people, each on their own row, so one bad address does not repeat the others.
ALTER TABLE cod_mail ADD COLUMN IF NOT EXISTS recipient text;

DO $$ BEGIN
  IF (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid='cod_orders'::regclass AND conname='cod_orders_stage_check') NOT LIKE '%preparing%' THEN
    ALTER TABLE cod_orders DROP CONSTRAINT cod_orders_stage_check;
    ALTER TABLE cod_orders DROP CONSTRAINT IF EXISTS cod_orders_ended_by_check;
    -- An order whose shop had not named a delivery fee yet: the buyer was never shown one, so none is added now. The shop may still refuse.
    UPDATE cod_orders SET shipping_fee=0 WHERE shipping_fee IS NULL;
    INSERT INTO cod_proposals(order_id,revision,items,subtotal,discount,reason_code) SELECT order_id,revision,items,subtotal,discount,'other' FROM cod_orders WHERE stage='awaiting_buyer';
    INSERT INTO cod_events(order_id,revision,actor,kind,created_at) SELECT order_id,1,'buyer','placed',created_at FROM cod_orders;
    INSERT INTO cod_events(order_id,revision,actor,kind,reason) SELECT order_id,revision,'system','upgraded',stage FROM cod_orders;
    UPDATE cod_orders SET reason_code=CASE WHEN stage='expired' AND EXISTS(SELECT FROM cod_proposals p WHERE p.order_id=cod_orders.order_id) THEN 'buyer_timeout' WHEN stage='expired' THEN 'shop_timeout' ELSE 'returned_to_shop' END WHERE stage IN ('expired','undelivered');
    UPDATE cod_orders SET search=translate(lower(regexp_replace(normalize(code||' '||(recipient->>'name')||' '||regexp_replace(recipient->>'phone','\D','','g'),NFD),'[\u0300-\u036f]','','g')),'đĐ','dd');
    -- change moves on, so that ShowMeOut's own list learns the new names.
    UPDATE cod_orders SET stage=CASE stage WHEN 'agreed' THEN 'preparing' WHEN 'received' THEN 'completed' WHEN 'expired' THEN 'canceled' WHEN 'undelivered' THEN 'canceled' ELSE stage END,
      due_at=CASE WHEN stage='shipped' THEN NULL ELSE due_at END,reminded_at=NULL,change=nextval('cod_order_changes');
    ALTER TABLE cod_orders ALTER COLUMN shipping_fee SET NOT NULL;
    ALTER TABLE cod_orders ADD CONSTRAINT cod_orders_stage_check CHECK(stage IN ('requested','awaiting_buyer','preparing','shipped','delivered','delivery_failed','completed','canceled','rejected'));
    ALTER TABLE cod_orders ADD CONSTRAINT cod_orders_ended_by_check CHECK(ended_by IN ('buyer','shop','admin','system'));
    -- Complaints written before there were cases. An answered one is over.
    INSERT INTO cod_cases(id,code,order_id,seller_id,reason,wish,state,due_at,created_at,updated_at)
      SELECT c.id,'KN'||upper(substr(replace(c.id::text,'-',''),1,8)),c.order_id,o.seller_id,'other','other',CASE WHEN c.reply IS NULL THEN 'waiting_shop' ELSE 'resolved' END,
        CASE WHEN c.reply IS NULL THEN now()+interval '48 hours' END,c.created_at,coalesce(c.replied_at,c.created_at) FROM cod_complaints c JOIN cod_orders o ON o.order_id=c.order_id ON CONFLICT DO NOTHING;
    INSERT INTO cod_case_messages(case_id,actor,kind,body,created_at) SELECT id,'buyer','opened',message,created_at FROM cod_complaints;
    INSERT INTO cod_case_messages(case_id,actor,kind,body,created_at) SELECT id,'shop','message',reply,coalesce(replied_at,created_at) FROM cod_complaints WHERE reply IS NOT NULL;
    -- Mail of the old kinds that never left would talk about steps that no longer exist.
    UPDATE cod_mail SET sent_at=now() WHERE sent_at IS NULL AND kind<>'link';
  END IF;
END $$;
GRANT SELECT,INSERT,UPDATE ON seller_checkouts,seller_checkout_versions,purchases,cod_events,cod_proposals,cod_cases,cod_case_messages,cod_case_photos,notices TO retailer_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON email_codes TO retailer_app;
GRANT USAGE ON SEQUENCE cod_events_id_seq TO retailer_app;
COMMIT;
