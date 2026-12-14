# Push Ingestion API v1

A shop's own system sends its catalog over HTTPS. The design is in [ADR 0012](adr/0012-staged-ingestion.md). Rows use the `retailer-rest-v1` columns of the [retailer contract](RETAILER_CONTRACT.md). [ingest.ts](../apps/api/ingest.ts) implements it and `tests/ingest.test.ts`, `tests/ingest-ordering.test.ts`, `tests/ingest-recovery.test.ts` run these steps against PostgreSQL.

## Key

A shop operator creates a key in the Portal, **Catalog connection → Push API**. It is shown once. Only its hash is stored. Send it on every request:

```
Authorization: Bearer smo_ing_<keyId>_<secret>
```

A key belongs to one shop and one `push_api` source. It can only send and read that source's uploads. It cannot approve a mapping or replace another source. Revoke it in the Portal. A missing, wrong or revoked key, a paused source and a shop that is not active all answer `401 unauthorized`.

## Send a catalog

**1. Open an upload.** `POST /ingest/v1/snapshots` with an `Idempotency-Key` header (1–128 printable ASCII characters).

```json
{"mode": "full_snapshot", "revision": 1765600000, "observed_at": "2026-12-13T10:00:00+07:00", "total": 2}
```

| Field | Rule |
| --- | --- |
| `mode` | `full_snapshot` replaces the catalog: a variant missing from it is removed for good. `partial` changes only the rows sent. |
| `revision` | Whole number, higher than every revision this source has opened. Epoch seconds work well. |
| `observed_at` | When your system read these prices and stock levels, ISO 8601 with an offset. Required. At most two minutes ahead of ShowMeOut's clock. |
| `total` | Number of rows that will follow, 0–10,000. |
| `tombstones` | `partial` only. Variant IDs (`ma_bien_the`) to remove. A removed ID can never be used again. |

Answer `201 {"snapshot_id", "state": "open", "expires_at"}`. The upload must be committed within 24 hours. Repeating the same key and body returns the same answer. The same key with another body is `409 idempotency_conflict`.

**2. Send the rows.** `PUT /ingest/v1/snapshots/{id}/parts/{n}`, `Content-Type: application/x-ndjson`, one JSON row per line, parts numbered from 1. At most 1,000 rows and 1 MiB each. Sending the same bytes again is `200`. Different bytes for the same part are `409 part_conflict`.

```
{"ma_san_pham":"shirt-01","ma_bien_the":"shirt-01-M","ten":"Áo thun M","gia_ban":"150000","tien_te":"VND","ton_kho":"con_hang","url":"https://shop.example/p/shirt-01","anh":"https://shop.example/i/shirt-01.jpg","revision":1765600000}
```

A row's `revision` may not exceed the upload's. When any field of a row changes, its revision must be higher than the one sent before. Using the upload's revision for every row is the simplest way. A row that has an ID but fails validation is quarantined and the last accepted version of that variant stays.

**3. Commit.** `POST /ingest/v1/snapshots/{id}/commit` with `{"parts": 1}`. An upload without rows commits `{"parts": 0}`. Answer `202` with the stored state. Repeating a commit returns the current state and never imports twice.

**4. Follow it.** `GET /ingest/v1/snapshots/{id}` returns `{"snapshot_id", "state", "outcome_code"?, "rows_total", "rows_quarantined"?}`.

| State | Meaning |
| --- | --- |
| `open` | Waiting for parts and commit. |
| `staged` | First catalog, waiting for the shop to approve it in the Portal (`awaiting_mapping`), or for the shop to compare it and confirm replacing the current source (`awaiting_switch`). Nothing is imported yet. |
| `queued` | Waiting for the worker, or for an earlier revision. With an `outcome_code` it failed once and will be retried. |
| `blocked` | Three attempts failed. Later revisions wait. The shop retries or skips it in the Portal. |
| `active` | Imported. |
| `rejected`, `skipped`, `expired` | Final. `outcome_code` says why. |

## Order and recovery

- The first upload must be `full_snapshot`. One first catalog may wait for approval at a time (`409 baseline_pending`). The shop can discard it in the Portal so a corrected one can be sent. A first catalog without any valid row cannot be approved (`409 no_valid_rows`).
- Committed revisions are imported in increasing order. Commit them in that order: once a higher revision is imported, a lower one is `409 stale_revision`.
- After a committed revision is rejected or skipped, its change is missing. Partial uploads that depended on it are rejected with `missing_predecessor` and new ones answer `409 full_baseline_required` until a `full_snapshot` with a higher revision than the missing one is sent. An older full snapshot does not count, even when it is committed later.
- `observed_at` may not be older than the last accepted one. Otherwise the upload ends as `rejected`, `older_observation`.
- To replace a source that refreshes by itself, such as a retailer adapter, ask ShowMeOut to pause it first. Each refresh is newer than data pushed before it, so the replacement would be refused with `older_observation`. Then push a full snapshot, approve it in the Portal, compare it with the current catalog and confirm the exact removals. The last accepted catalog stays live meanwhile and its prices are hidden after 15 minutes.

## Freshness

Price and stock are shown for 15 minutes after `observed_at`, not after the upload. Later the price is hidden and shoppers are sent to the shop's page. Titles, images and links stay for 7 days. Only rows that are sent are renewed, so resend a row to confirm its price even if it did not change.

## Limits and errors

60 requests per minute per key (`429 rate_limited`, retry after 60 seconds), 3 open uploads per source (`429 too_many_open_snapshots`), 10,000 variants per shop. Requests of one shop are handled one after another, so sending parts in parallel is not faster. Errors are `{"error": "<code>"}`.

| Status | Codes |
| --- | --- |
| 400 | `invalid_input`, `invalid_observation`, `invalid_tombstone`, `invalid_part`, `inconsistent_revision` |
| 401 | `unauthorized` |
| 404 | `snapshot_not_found` |
| 409 | `idempotency_conflict`, `stale_revision`, `full_baseline_required`, `baseline_pending`, `part_conflict`, `count_mismatch`, `parts_not_contiguous`, `duplicate_variant`, `upload_closed`, `upload_expired`, `source_superseded`, `mapping_not_approved` |
| 413, 415 | Part too large, `ndjson_required` |
| 429 | `rate_limited`, `too_many_open_snapshots` |
| 503 | `shop_busy`: the shop's catalog is being imported. Send the same request again after the seconds in `Retry-After`. |
