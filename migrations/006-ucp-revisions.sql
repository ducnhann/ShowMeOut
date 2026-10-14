ALTER TABLE ucp_requests ADD COLUMN IF NOT EXISTS expected_revision bigint CHECK(expected_revision>0);
ALTER TABLE ucp_requests ADD COLUMN IF NOT EXISTS response_revision bigint CHECK(response_revision>0);
