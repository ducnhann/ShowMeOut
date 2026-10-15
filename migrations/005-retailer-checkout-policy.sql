BEGIN;
CREATE TABLE IF NOT EXISTS checkout_policy(singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),revision bigint NOT NULL CHECK(revision>0),mode text NOT NULL CHECK(mode IN ('guest_allowed','storefront_login_required')),fields jsonb NOT NULL,updated_at timestamptz NOT NULL DEFAULT now());
INSERT INTO checkout_policy(singleton,revision,mode,fields) VALUES(true,1,'guest_allowed','{"name":"required","phone":"required","address":"required","email":"off","deliveryNote":"off"}') ON CONFLICT DO NOTHING;
ALTER TABLE buyers ADD COLUMN IF NOT EXISTS is_guest boolean NOT NULL DEFAULT false;
UPDATE buyers SET is_guest=true WHERE guest_information IS NOT NULL;
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='checkouts' AND column_name='recipient_information') THEN
    ALTER TABLE checkouts ADD COLUMN recipient_information jsonb NOT NULL DEFAULT '{}';
    UPDATE checkouts c SET recipient_information=b.guest_information FROM buyers b WHERE c.buyer_subject=b.subject AND b.guest_information IS NOT NULL;
  END IF;
END $$;
ALTER TABLE checkout_sessions ADD COLUMN IF NOT EXISTS reviewed_policy_revision bigint;
GRANT SELECT,UPDATE ON checkout_policy TO retailer_app;
GRANT DELETE ON checkout_sessions TO retailer_app;
COMMIT;
