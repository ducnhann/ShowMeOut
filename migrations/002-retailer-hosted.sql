ALTER TABLE checkouts ADD COLUMN IF NOT EXISTS buyer_subject text;
ALTER TABLE checkouts ADD COLUMN IF NOT EXISTS continuation_hash text UNIQUE;
ALTER TABLE checkouts ADD COLUMN IF NOT EXISTS continuation_expires_at timestamptz;
ALTER TABLE checkouts ADD COLUMN IF NOT EXISTS continuation_redeemed_at timestamptz;
ALTER TABLE checkouts ADD COLUMN IF NOT EXISTS preauth_hash text;

CREATE TABLE IF NOT EXISTS buyers (
  subject text PRIMARY KEY, secret_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS checkout_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), checkout_id uuid NOT NULL REFERENCES checkouts(id), subject text NOT NULL REFERENCES buyers(subject),
  token_hash text NOT NULL UNIQUE, csrf_hash text, expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), checkout_id uuid NOT NULL UNIQUE REFERENCES checkouts(id), owner_key text NOT NULL,
  status text NOT NULL CHECK(status IN ('placed','canceled')), currency text NOT NULL CHECK(currency='VND'), total bigint NOT NULL,
  revision integer NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON buyers,checkout_sessions,orders TO retailer_app;
ALTER TABLE checkout_sessions ADD COLUMN IF NOT EXISTS reviewed_revision integer;
