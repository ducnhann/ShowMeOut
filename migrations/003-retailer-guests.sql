BEGIN;
ALTER TABLE buyers ADD COLUMN IF NOT EXISTS guest_information jsonb;
ALTER TABLE carts ADD COLUMN IF NOT EXISTS expires_at timestamptz NOT NULL DEFAULT now()+interval '24 hours';
CREATE TABLE IF NOT EXISTS hosted_limits(key text NOT NULL,window_start timestamptz NOT NULL,requests integer NOT NULL,
 PRIMARY KEY(key,window_start));
GRANT SELECT,INSERT,UPDATE,DELETE ON hosted_limits TO retailer_app;
COMMIT;
