# Staged shop ingestion

[PLAN P1-01–05](../../PLAN.md) extends [ADR 0011](0011-catalog-source-registry.md) and [ADR 0006](0006-catalog-authority.md). See the [wire contract](../INGESTION_API.md).

Staging and approval are separate. Store ordered, immutable v1 parts per source and config version. An open upload is disposable after 24 hours. A committed push baseline waits for the shop to review a sample and approve defaultMapping. Approval writes the source-bound mapping and queues the first full push in one transaction. CSV always needs a separate preview and confirmation. A different incumbent requires super-admin review and explicit full replacement with exact removals. A push key grants neither mapping nor switching rights.

A complete full snapshot may retire absent IDs. Partial work maps to a delta, with explicit tombstones only. CSV receives an internal revision on confirmation. Push supplies increasing revisions. Only source observations count for commercial expiry. Preserve the original receipt through retries, including clock skew. An undated file follows ADR 0011.

Serialize decisions under shop and source locks. A queued snapshot owns one job. Only the lowest unresolved revision may activate. Recheck order, version and lease inside the transaction that changes authority, advances generation, records the outcome and finishes the job. A lost acknowledgement cannot repeat activation. A blocked revision retains its parts and holds dependents. Retry reuses its job. An audited skip or invalidated push sets a full-baseline requirement. Reject dependent partials explicitly and require a newer full snapshot before proceeding. Newer means a revision above the missing one. This is derived from the snapshots, not stored as a flag, so an older full snapshot committed late cannot satisfy it. Keep attempts, decisions and terminal metadata. Delete parts only 24 hours after a terminal decision.

Examples for verification include revision 101 blocked while 102 waits, a repeated part with different bytes, a revoked key, a cross-shop recovery and a connection lost after COMMIT. Tests in `tests/ingest*.test.ts` exercise these paths with isolated PostgreSQL.
