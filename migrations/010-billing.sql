BEGIN;
-- Demo billing: how much each AI channel was used per calendar month (Vietnam time), counted by the middleware. Only counts are
-- kept, never a shopper, query or request. Confirmed orders are not counted here: billing reads them from retailer_order_summaries,
-- the same rows as the sales report, so the two never disagree.
CREATE TABLE IF NOT EXISTS usage_counters(tenant_id uuid NOT NULL,environment text NOT NULL,period text NOT NULL CHECK(period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  channel text NOT NULL CHECK(channel IN ('claude','web_agent')),metric text NOT NULL CHECK(metric IN ('requests','searches')),count bigint NOT NULL CHECK(count>=0),
  PRIMARY KEY(tenant_id,environment,period,channel,metric),FOREIGN KEY(tenant_id,environment) REFERENCES tenants);
-- The plan a month is billed on: the latest change whose first month is not after it (Starter when there is none). A change made
-- in the portal takes effect from the next month, so the running month's estimate never changes plan halfway.
CREATE TABLE IF NOT EXISTS plan_changes(tenant_id uuid NOT NULL,environment text NOT NULL,effective_period text NOT NULL CHECK(effective_period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  plan text NOT NULL CHECK(plan IN ('free','starter','pro')),actor_hash text NOT NULL CHECK(actor_hash ~ '^[0-9a-f]{64}$'),changed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,environment,effective_period),FOREIGN KEY(tenant_id,environment) REFERENCES tenants);
-- A closed month's invoice, issued once with the plan and prices of that month copied in, so a later price change cannot alter it.
CREATE TABLE IF NOT EXISTS invoices(tenant_id uuid NOT NULL,environment text NOT NULL,period text NOT NULL CHECK(period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  plan jsonb NOT NULL,requests bigint NOT NULL CHECK(requests>=0),orders bigint NOT NULL CHECK(orders>=0),lines jsonb NOT NULL,total bigint NOT NULL CHECK(total>=0),
  issued_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(tenant_id,environment,period),FOREIGN KEY(tenant_id,environment) REFERENCES tenants);
ALTER TABLE usage_counters ENABLE ROW LEVEL SECURITY;ALTER TABLE usage_counters FORCE ROW LEVEL SECURITY;
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE tablename='usage_counters' AND policyname='tenant_scope') THEN
  CREATE POLICY tenant_scope ON usage_counters USING(tenant_id=nullif(current_setting('app.tenant',true),'')::uuid AND environment=current_setting('app.environment',true)) WITH CHECK(tenant_id=nullif(current_setting('app.tenant',true),'')::uuid AND environment=current_setting('app.environment',true));
END IF;END $$;
ALTER TABLE plan_changes ENABLE ROW LEVEL SECURITY;ALTER TABLE plan_changes FORCE ROW LEVEL SECURITY;
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE tablename='plan_changes' AND policyname='tenant_scope') THEN
  CREATE POLICY tenant_scope ON plan_changes USING(tenant_id=nullif(current_setting('app.tenant',true),'')::uuid AND environment=current_setting('app.environment',true)) WITH CHECK(tenant_id=nullif(current_setting('app.tenant',true),'')::uuid AND environment=current_setting('app.environment',true));
END IF;END $$;
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;ALTER TABLE invoices FORCE ROW LEVEL SECURITY;
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE tablename='invoices' AND policyname='tenant_scope') THEN
  CREATE POLICY tenant_scope ON invoices USING(tenant_id=nullif(current_setting('app.tenant',true),'')::uuid AND environment=current_setting('app.environment',true)) WITH CHECK(tenant_id=nullif(current_setting('app.tenant',true),'')::uuid AND environment=current_setting('app.environment',true));
END IF;END $$;
GRANT SELECT,INSERT,UPDATE ON usage_counters TO showmeout_app;
GRANT SELECT,INSERT,UPDATE ON plan_changes TO showmeout_app;
GRANT SELECT,INSERT ON invoices TO showmeout_app;
COMMIT;
