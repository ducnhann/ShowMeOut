BEGIN;
-- The shop (marketplace seller) a confirmed order belongs to, so orders and sales can be read per shop. Orders recorded before
-- this column existed keep NULL and read as an unknown shop; nothing is backfilled by guessing.
ALTER TABLE retailer_order_summaries ADD COLUMN IF NOT EXISTS seller_id text CHECK(seller_id ~ '^[a-z0-9][a-z0-9_-]{0,63}$');
ALTER TABLE retailer_order_summaries ADD COLUMN IF NOT EXISTS seller_name text CHECK(char_length(seller_name) BETWEEN 1 AND 120);
-- Refused checkout creation, kept apart from the operation that failed: idle guest shopping (operations included) is deleted, but
-- the operator's failure report must outlive it. Only the error code, channel and time are kept; no shopper, cart or input.
CREATE TABLE IF NOT EXISTS checkout_failures(tenant_id uuid NOT NULL,environment text NOT NULL,operation_id uuid NOT NULL,
  error text NOT NULL CHECK(error ~ '^[a-z][a-z0-9_]{0,119}$'),channel text CHECK(channel IN ('claude','web_agent')),failed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,environment,operation_id),FOREIGN KEY(tenant_id,environment) REFERENCES tenants);
CREATE INDEX IF NOT EXISTS checkout_failures_window ON checkout_failures(tenant_id,environment,failed_at);
ALTER TABLE checkout_failures ENABLE ROW LEVEL SECURITY;ALTER TABLE checkout_failures FORCE ROW LEVEL SECURITY;
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE tablename='checkout_failures' AND policyname='tenant_scope') THEN
  CREATE POLICY tenant_scope ON checkout_failures USING(tenant_id=nullif(current_setting('app.tenant',true),'')::uuid AND environment=current_setting('app.environment',true)) WITH CHECK(tenant_id=nullif(current_setting('app.tenant',true),'')::uuid AND environment=current_setting('app.environment',true));
END IF;END $$;
CREATE OR REPLACE FUNCTION public.record_checkout_failure() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$ BEGIN
  IF NEW.kind='create_checkout' AND NEW.state='failed_confirmed' AND OLD.state IS DISTINCT FROM 'failed_confirmed' THEN
    INSERT INTO public.checkout_failures(tenant_id,environment,operation_id,error,channel)
    VALUES(NEW.tenant_id,NEW.environment,NEW.id,CASE WHEN NEW.outcome->>'error' ~ '^[a-z][a-z0-9_]{0,119}$' THEN NEW.outcome->>'error' ELSE 'unknown' END,NEW.channel)
    ON CONFLICT DO NOTHING;
  END IF;RETURN NEW;
END $$;
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='record_checkout_failure' AND tgrelid='public.operation_intents'::regclass) THEN
  CREATE TRIGGER record_checkout_failure AFTER UPDATE OF state ON operation_intents FOR EACH ROW EXECUTE FUNCTION public.record_checkout_failure();
END IF;END $$;
GRANT SELECT,INSERT,DELETE ON checkout_failures TO showmeout_app;
COMMIT;
