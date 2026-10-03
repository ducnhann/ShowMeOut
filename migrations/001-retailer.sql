CREATE TABLE IF NOT EXISTS snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), revision bigint NOT NULL UNIQUE, items jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS retailer_operations (
  operation_id uuid PRIMARY KEY, owner_key text NOT NULL, kind text NOT NULL, request_hash text NOT NULL,
  outcome jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL DEFAULT now()+interval '7 days'
);
CREATE TABLE IF NOT EXISTS carts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_key text NOT NULL, status text NOT NULL CHECK(status IN ('active','canceled','checked_out')),
  revision integer NOT NULL DEFAULT 1, currency text NOT NULL CHECK(currency='VND'), items jsonb NOT NULL,
  voucher_codes jsonb NOT NULL DEFAULT '[]', voucher_results jsonb NOT NULL DEFAULT '[]', subtotal bigint NOT NULL, discount bigint NOT NULL DEFAULT 0,
  total bigint NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_cart_per_owner ON carts(owner_key) WHERE status='active';
CREATE TABLE IF NOT EXISTS checkouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), cart_id uuid NOT NULL UNIQUE REFERENCES carts(id), owner_key text NOT NULL,
  status text NOT NULL CHECK(status IN ('requires_buyer','canceled','completed')), revision integer NOT NULL DEFAULT 1,
  currency text NOT NULL CHECK(currency='VND'), total bigint NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON snapshots TO retailer_app;
GRANT SELECT, INSERT, UPDATE ON retailer_operations,carts,checkouts TO retailer_app;

