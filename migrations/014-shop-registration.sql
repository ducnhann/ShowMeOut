BEGIN;
-- Registering a new shop: someone who signs in fills in the shop's name, a contact person, an email and a phone number, and the
-- ShowMeOut super admin approves or rejects it with a reason. A rejected application can be corrected and sent again; a revoked
-- access cannot (asking again changes nothing, as before).
ALTER TABLE operators ADD COLUMN IF NOT EXISTS shop_name text CHECK(shop_name IS NULL OR length(shop_name) BETWEEN 2 AND 120);
ALTER TABLE operators ADD COLUMN IF NOT EXISTS contact_name text CHECK(contact_name IS NULL OR length(contact_name) BETWEEN 2 AND 100);
ALTER TABLE operators ADD COLUMN IF NOT EXISTS phone text CHECK(phone IS NULL OR phone ~ '^\+?[0-9 .()-]{7,20}$');
ALTER TABLE operators ADD COLUMN IF NOT EXISTS decision_reason text CHECK(decision_reason IS NULL OR length(decision_reason) BETWEEN 1 AND 300);
ALTER TABLE operator_events ADD COLUMN IF NOT EXISTS reason text CHECK(reason IS NULL OR length(reason) BETWEEN 1 AND 300);
-- A new state, rejected, for an application turned down (revoked stays for access taken away after approval).
ALTER TABLE operators DROP CONSTRAINT IF EXISTS operators_state_check;
ALTER TABLE operators ADD CONSTRAINT operators_state_check CHECK(state IN ('pending','approved','revoked','rejected'));
ALTER TABLE operator_events DROP CONSTRAINT IF EXISTS operator_events_state_check;
ALTER TABLE operator_events ADD CONSTRAINT operator_events_state_check CHECK(state IN ('pending','approved','revoked','rejected'));
COMMIT;
