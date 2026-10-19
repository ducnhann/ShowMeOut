BEGIN;
-- Idle guest shopping is deleted (see purgeIdleGuests); its UCP request ledger rows go with it.
GRANT DELETE ON ucp_requests TO showmeout_app;
COMMIT;
