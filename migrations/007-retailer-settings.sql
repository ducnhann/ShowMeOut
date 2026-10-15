BEGIN;
CREATE TABLE IF NOT EXISTS retailer_settings(tenant_id uuid NOT NULL,environment text NOT NULL,revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),claude boolean NOT NULL DEFAULT false,web_agent boolean NOT NULL DEFAULT false,PRIMARY KEY(tenant_id,environment),FOREIGN KEY(tenant_id,environment) REFERENCES tenants);
INSERT INTO retailer_settings(tenant_id,environment,claude,web_agent) SELECT tenant_id,environment,true,true FROM tenants ON CONFLICT DO NOTHING;
CREATE OR REPLACE FUNCTION public.retailer_settings_defaults() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$ BEGIN
  INSERT INTO public.retailer_settings(tenant_id,environment) VALUES(NEW.tenant_id,NEW.environment) ON CONFLICT DO NOTHING;RETURN NEW;
END $$;
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='retailer_settings_defaults' AND tgrelid='public.tenants'::regclass) THEN
  CREATE TRIGGER retailer_settings_defaults AFTER INSERT ON tenants FOR EACH ROW EXECUTE FUNCTION public.retailer_settings_defaults();
END IF;END $$;
CREATE TABLE IF NOT EXISTS retailer_setting_events(tenant_id uuid NOT NULL,environment text NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),revision bigint NOT NULL,claude boolean NOT NULL,web_agent boolean NOT NULL,actor_hash text NOT NULL,changed_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(tenant_id,environment,id),FOREIGN KEY(tenant_id,environment) REFERENCES tenants);
ALTER TABLE operation_intents ADD COLUMN IF NOT EXISTS channel text CHECK(channel IN ('claude','web_agent'));
ALTER TABLE operation_intents ADD COLUMN IF NOT EXISTS dispatched_at timestamptz;
ALTER TABLE owned_resources ADD COLUMN IF NOT EXISTS channel text CHECK(channel IN ('claude','web_agent'));
CREATE TABLE IF NOT EXISTS retailer_order_summaries(tenant_id uuid NOT NULL,environment text NOT NULL,order_id uuid NOT NULL,status text NOT NULL CHECK(status IN ('placed','canceled')),currency text NOT NULL CHECK(currency='VND'),amount bigint NOT NULL CHECK(amount>=0),placed_at timestamptz NOT NULL,channel text CHECK(channel IN ('claude','web_agent')),PRIMARY KEY(tenant_id,environment,order_id),FOREIGN KEY(tenant_id,environment) REFERENCES tenants);
CREATE INDEX IF NOT EXISTS retailer_summary_window ON retailer_order_summaries(tenant_id,environment,placed_at);
DO $$ DECLARE name text;BEGIN
  FOREACH name IN ARRAY ARRAY['retailer_settings','retailer_setting_events','retailer_order_summaries'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',name);EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',name);
    IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE tablename=name AND policyname='tenant_scope') THEN
      EXECUTE format('CREATE POLICY tenant_scope ON %I USING(tenant_id=nullif(current_setting(''app.tenant'',true),'''')::uuid AND environment=current_setting(''app.environment'',true)) WITH CHECK(tenant_id=nullif(current_setting(''app.tenant'',true),'''')::uuid AND environment=current_setting(''app.environment'',true))',name);
    END IF;
  END LOOP;
END $$;
GRANT SELECT,INSERT,UPDATE ON retailer_settings,retailer_order_summaries TO showmeout_app;
GRANT SELECT,INSERT ON retailer_setting_events TO showmeout_app;
REVOKE DELETE ON retailer_settings,retailer_order_summaries FROM showmeout_app;
REVOKE UPDATE,DELETE ON retailer_setting_events FROM showmeout_app;
COMMIT;
