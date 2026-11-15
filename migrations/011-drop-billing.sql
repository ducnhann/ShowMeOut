BEGIN;
-- Demo billing was removed (2026-11-15). The tables from 010-billing.sql held only per-month request counts, plan changes and
-- synthetic invoices; nothing else reads them. Dropping them is safe for any database that already ran 010, and a no-op otherwise.
DROP TABLE IF EXISTS invoices;
DROP TABLE IF EXISTS plan_changes;
DROP TABLE IF EXISTS usage_counters;
COMMIT;
