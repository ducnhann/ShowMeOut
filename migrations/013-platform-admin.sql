BEGIN;
-- What the ShowMeOut super admin (the platform's own administrator, not a retailer) decides about the shops and products the
-- platform carries. Both tables only ever hide things from shoppers: the retailer's feed and its accepted catalog stay untouched,
-- so lifting a decision brings everything back exactly as it was.
--
-- A shop (seller) that is suspended or locked is not offered to shoppers on any channel. Suspended is temporary (overdue, under
-- review); locked is for a serious violation. Reactivating sets it back to active.
CREATE TABLE IF NOT EXISTS seller_states(tenant_id uuid NOT NULL,environment text NOT NULL,
  seller_id text NOT NULL CHECK(seller_id ~ '^[a-z0-9-]{1,40}$'),
  state text NOT NULL CHECK(state IN ('active','suspended','locked')),
  reason text NOT NULL CHECK(length(reason) BETWEEN 1 AND 300),
  changed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,environment,seller_id),FOREIGN KEY(tenant_id,environment) REFERENCES tenants);
-- A product taken off the shelf: hidden (temporary, e.g. wrong information being fixed) or removed (prohibited goods, sensitive
-- content). Every offer of that product, from every shop, is withheld from shoppers.
CREATE TABLE IF NOT EXISTS product_moderation(tenant_id uuid NOT NULL,environment text NOT NULL,
  product_id text NOT NULL CHECK(length(product_id) BETWEEN 1 AND 120),
  state text NOT NULL CHECK(state IN ('visible','hidden','removed')),
  reason text NOT NULL CHECK(length(reason) BETWEEN 1 AND 300),
  changed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,environment,product_id),FOREIGN KEY(tenant_id,environment) REFERENCES tenants);
-- Every decision a super admin makes about a shop or a product, kept like operator_events: the actor is a one-way hash.
CREATE TABLE IF NOT EXISTS platform_events(tenant_id uuid NOT NULL,environment text NOT NULL,id uuid NOT NULL DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK(kind IN ('seller','product')),target text NOT NULL CHECK(length(target) BETWEEN 1 AND 120),
  state text NOT NULL CHECK(state IN ('active','suspended','locked','visible','hidden','removed')),
  reason text NOT NULL CHECK(length(reason) BETWEEN 1 AND 300),
  actor_hash text NOT NULL CHECK(actor_hash ~ '^[0-9a-f]{64}$'),changed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,environment,id),FOREIGN KEY(tenant_id,environment) REFERENCES tenants);
CREATE INDEX IF NOT EXISTS platform_events_recent ON platform_events(tenant_id,environment,changed_at DESC);
DO $$ DECLARE name text;BEGIN
  FOREACH name IN ARRAY ARRAY['seller_states','product_moderation','platform_events'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',name);EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',name);
    IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE tablename=name AND policyname='tenant_scope') THEN
      EXECUTE format('CREATE POLICY tenant_scope ON %I USING(tenant_id=nullif(current_setting(''app.tenant'',true),'''')::uuid AND environment=current_setting(''app.environment'',true)) WITH CHECK(tenant_id=nullif(current_setting(''app.tenant'',true),'''')::uuid AND environment=current_setting(''app.environment'',true))',name);
    END IF;
  END LOOP;
END $$;
GRANT SELECT,INSERT,UPDATE ON seller_states,product_moderation TO showmeout_app;
GRANT SELECT,INSERT ON platform_events TO showmeout_app;
REVOKE DELETE ON seller_states,product_moderation FROM showmeout_app;
REVOKE UPDATE,DELETE ON platform_events FROM showmeout_app;
COMMIT;
