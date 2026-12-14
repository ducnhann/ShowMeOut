# PLAN.md — Retailer catalog connection (revision 2.3 · Target)

> **Phạm vi Target (VI)** — Một shop mới có thể tự kết nối catalog, kiểm tra thay đổi, import, theo dõi đồng bộ và đưa sản phẩm đã duyệt lên MCP/UCP. Demo công khai bằng môi trường `demo`, tối đa 10.000 biến thể mỗi shop. Năm phương thức gồm PostgreSQL adapter, CSV, Push API, scheduled feed và Haravan. Webhook chỉ triển khai khi xác minh được cơ chế bảo vệ. Production vẫn khóa.

Owner: nhan · Proposed coder: Astra 6.3 · Revision 2.5, 2026-12-14. [Dispatch and resume guide](docs/jarvis/CATALOG_HANDOFF.md).

**Target order** — Phase 0 → Phase 1 → Demo v1 → Phase 2 → Demo v2 → Phase 3 → Demo v3. D-01 through D-05 prepare v1. Repeat the D-04 smoke checks for each release. A blocked external demo remains BLOCKED while Jarvis may dispatch independent local work. Phase 4, Phase 5 and S belong to a future thesis backlog and require a new decision.

**Target acceptance** — Demonstrate all five methods with one shop each, including one Haravan development store (or the Shopify fallback). For each, record the source, first import, update, moderation and MCP/UCP discovery evidence. Demonstrate stale price suppression, partial CSV safety, failed import recovery and a public HTTPS smoke test. Distinguish live, fixture and blocked evidence. A fixture cannot satisfy the live platform check.

**Added evidence (revision 2.5)** — Record the seven onboarding steps and the "Xem thử như AI" screen. A new shop goes from sign-in to "ready" in < 20 min without help, not counting the wait for approval, and the checklist names the right reason when a policy is left empty. The public smoke test includes the onboarding page and `GET /admin/readiness`.

**Project context (decided by nhan, 2026-12-13):** this is a university course project that may grow into a graduation thesis. It will not run as a real commercial service, but it must be deployed publicly for demos. Prefer free tools and services everywhere; the `production` environment stays locked.

---

## 0. How to use this plan (read first)

1. **Select the workflow once.** When nhan explicitly selects Target batches using the [handoff prompt](docs/jarvis/CATALOG_HANDOFF.md), follow that guide for assignment, review, reporting and checks in this plan only. Otherwise retain the [Jarvis workflow](docs/jarvis/WORKFLOW.md) and items 3–5 below. Both modes preserve the technical acceptance criteria, independent review, code rules and STOP points.
2. Before each phase, read its listed context. Section 1 describes the original baseline. Record drift against the dispatched SHA and preserve current guarantees.
3. **Follow `CLAUDE.md`:** consult the advisor (Opus 5.5) before locking a task's approach, after hitting the same error twice, and before calling a task done.
4. **Follow `docs/jarvis/`:** write `docs/jarvis/ac/<TASK-ID>.md` (acceptance rows from this plan) and `docs/jarvis/reports/<TASK-ID>-coder.md` (commands, real output totals, AC → evidence table, open issues). Format: `docs/jarvis/ac/P0.md`.
5. **Verification per task** (separate commands): `pnpm check` · `pnpm contracts:check` · focused tests `pnpm exec tsx --test tests/<file>.test.ts` · `pnpm test` once at the end. A failing pre-existing test is reported with evidence, never "fixed" by weakening it.
6. **Code rules**
   - Keep secrets out of logs, reports, snapshots and read APIs. Issue a newly generated push key once to its authenticated owner (P1-05).
   - No new runtime dependencies unless a task allows one. Pin exact versions. Never hand-edit `pnpm-lock.yaml`.
   - Validate inputs at trust boundaries. Use `scoped(pool, scope, db => …)` for tenant data so RLS applies. Test cross-shop isolation and secret redaction.
   - Every new table: tenant/environment columns, `ENABLE` + `FORCE ROW LEVEL SECURITY`, the `tenant_scope` policy pattern of `migrations/016-shop-catalogs.sql`, `GRANT SELECT,INSERT,UPDATE … TO showmeout_app`, `REVOKE DELETE` unless stated. Append each migration to the list in `scripts/migrate.ts`. Never edit an applied migration.
   - Every new admin route goes into the route map in `apps/api/admin-gate.ts` with the narrowest role.
   - Do not weaken `docs/adr/0006-catalog-authority.md` (complete snapshots, generation fence, absence deletes only after complete enumeration, tombstoned identifiers never silently reused, invalid rows quarantined without renewing expiry).
7. **STOP points.** At a **STOP**, finish up to that point, write the report, wait for nhan's written approval. Also STOP and ask if you need to: change an ADR guarantee; change the UCP contract (`packages/contracts/ucp/**`, ADR 0003); add a dependency not listed; send any request to an external platform outside the allow-lists here; enable anything in `production`.

---

## 1. Current state (verified in code, 2026-12-13)

| Area           | Fact                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Where                                                                                                           |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Shop sources   | Per-shop `origin`/`token` come from deployment config as `ShopSources`; comments say "the token never goes into the database".                                                                                                                                                                                                                                                                                                                                                                                                   | `apps/worker/jobs.ts`, `migrations/016-shop-catalogs.sql`                                                       |
| Demo wiring    | `scripts/live-local.ts` builds per-shop DBs and passes `shops.sources` to `apiServer` and `runImportJob`. A shop outside the demo list has no source.                                                                                                                                                                                                                                                                                                                                                                            | `scripts/live-local.ts`                                                                                         |
| Worker         | One env source, requires `MAPPING_ID`, enqueues every 300 s, one job/s.                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `apps/worker/main.ts`                                                                                           |
| Job dedupe     | `one_import_job` unique index on `(tenant, environment, mapping_id)` while `pending`/`running`; `enqueueImport` uses `ON CONFLICT … DO UPDATE` and returns the existing job. Lease 10 min, 3 attempts then `dead`.                                                                                                                                                                                                                                                                                                               | `migrations/001-catalog.sql` L52, `apps/worker/jobs.ts`                                                         |
| Mappings       | `mappings` carry `seller_id` but no source id; the Portal approves v2 mappings.                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `migrations/016`, `apps/api/retailer-admin.ts`                                                                  |
| Activation     | `activate()` takes `full_snapshot` or `delta` (with `tombstones`). Full snapshot tombstones every shop row absent from it. A tombstoned identifier can never be re-imported (`tombstoned_identifier`). Per-shop `shop_catalogs.source_revision`: older snapshot → `older_snapshot`; same revision with different content → `same_revision_conflict`. Row level: older row revision rejected; same row revision with a different item → `same_item_revision_conflict`. Rejects `source` ≠ `retailer-rest-v1` and `total > 10000`. | `apps/api/catalog.ts` L55–135                                                                                   |
| TTL bug        | Each upserted row gets `observed_at = now()`, `commercial_expires_at = now()+15 min`, `descriptive_expires_at = now()+24 h`: freshness counts from import time, so re-importing old data looks fresh. Only upserted rows are renewed.                                                                                                                                                                                                                                                                                            | `apps/api/catalog.ts` ~L110                                                                                     |
| Stale handling | `publicItem()` returns `priceMinor: null`, `availability: 'unknown'` once commercial TTL passes; search hides rows past descriptive TTL.                                                                                                                                                                                                                                                                                                                                                                                         | `apps/api/catalog.ts` ~L145–170                                                                                 |
| Row limit      | 10,000 rows: `SourcePageSchema.total`, `fetchSnapshot` (100 pages × 100), adapter (≤ 10,000 rows, 8 MiB, cursor TTL 5 min), contract doc.                                                                                                                                                                                                                                                                                                                                                                                        | `packages/contracts/catalog.ts`, `apps/api/retailer.ts`, `apps/retailer-adapter/*`, `docs/RETAILER_CONTRACT.md` |
| Row schema     | `retailer-rest-v1` rows (`ma_san_pham`, `ma_bien_the`, `ten`, `gia_ban`, `tien_te`='VND', `ton_kho`, `url`, `anh` HTTPS, `revision`, optional offer facts). Mapping v1 (fixed names) and v2 (nine flat columns).                                                                                                                                                                                                                                                                                                                 | `packages/contracts/catalog.ts`                                                                                 |
| Outbound HTTP  | `requestJson()` blocks private addresses unless `allowLocal` + `127.0.0.1`; no redirects.                                                                                                                                                                                                                                                                                                                                                                                                                                        | `apps/api/retailer.ts`                                                                                          |
| Production     | API refuses to start in `production`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `apps/api/main.ts`                                                                                              |
| Roles          | Route allowlist; super admin under `/admin/platform/*`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `apps/api/admin-gate.ts`                                                                                        |
| Migrations     | Latest middleware migration `016-shop-catalogs.sql`; runner list hard-coded.                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `migrations/`, `scripts/migrate.ts`                                                                             |

---

## 2. Target architecture and invariants

```
 Retailer DB ─► retailer-adapter (pull) ───────────┐
 CSV upload (Portal: preview → confirm) ───────────┤
 Scheduled feed URL (pull CSV/JSON, Phase 2) ──────┤
 Push client ─► Ingestion API v1 ──────────────────┤──► staged / fetched CompleteSnapshot
 Haravan connector (worker, read-only) ────────────┘        {sourceId, mode, revision, observedAt, items, tombstones?}
                                                                      │
 catalog_sources (per shop, secrets encrypted) ─► scheduler ─► jobs (bound to source + config version) ─► activate() ─► variants
                                                                      │
                                                     source health (P0) / sync_runs + alerts (P2)
```

Invariants (every task must keep them):

- **I1 One authoritative source per shop.** Jobs carry `source_id` and `source_config_version`; activation refuses a job whose source is no longer the shop's active authoritative source or whose config version is outdated (`source_superseded`).
- **I2 Everything ends in `activate()`.** No producer writes `variants`.
- **I3 Freshness counts from source observation.** Only verified live reads can use request start as a fallback. Files use P1-06 and P2-01. An unknown observation never asserts price or availability.
- **I4 Partial never deletes.** Removal only through an explicit full replacement (with preview and confirmation for manual uploads) or explicit tombstones.
- **I5 Ordered ingestion.** Record every attempt and exactly one final outcome per committed snapshot. Serialize decisions per source. Reject late revisions. Follow P1-03 for blocked partial chains.
- **I6 Credentials** are encrypted at rest or hashed for verification. Only the initial issuance in P1-05 reveals a generated key. Redact webhook paths and auth headers in application and proxy logs.
- **I7 External platforms** allow catalog reads and the explicit authentication and webhook lifecycle requests in P3-03. Store-side test changes belong to nhan.

### Freshness policy (per source family; constants in `packages/contracts/catalog.ts`, overridable in `catalog_sources.config` within bounds)

| Family        | Kinds                                  | Commercial TTL (price, stock)     | Descriptive TTL (title, image, description, URL) | Default refresh                      |
| ------------- | -------------------------------------- | --------------------------------- | ------------------------------------------------ | ------------------------------------ |
| Live          | `retailer_rest`, `haravan`             | 15 min                            | 24 h                                             | 5 min (must be ≤ commercial TTL ÷ 2) |
| Manual / file | `file_upload`, `file_feed`, `push_api` | 15 min from accepted observation, otherwise hidden | 7 days (allowed 1–30) | Upload and push on demand. Feed defaults to hourly discovery. |

After commercial TTL, MCP/UCP output shows no price and `availability: 'unknown'`; the Portal and MCP view show "Xem giá tại cửa hàng" with the retailer link. These values are pilot starting points, to be tuned with real retailers.

---

## Phase 0 — Source foundation

**Goal:** a shop outside the demo list (e.g. `my-fashion-store`) gets a catalog source stored in the database; the worker imports and refreshes it with no code/env change and no restart; operators can see whether it is syncing. Row limit stays 10,000 (scaling is milestone S).

**Read first:** `apps/worker/*`, `apps/api/retailer-admin.ts`, `apps/api/catalog.ts`, `apps/api/retailer.ts`, `apps/api/admin-gate.ts`, `apps/api/platform-admin.ts`, `apps/api/server.ts`, `scripts/live-local.ts`, `scripts/shop-databases.ts`, `migrations/001`, `015`, `016`, `docs/adr/0006-catalog-authority.md`, `docs/RETAILER_CONTRACT.md`, tests `shop-catalog`, `shop-isolation`, `shop-live-database`, `shop-registry`, `retailer-adapter`, `catalog`.

### P0-01 — ADR 0011: source registry, secrets, source-bound jobs

- Write `docs/adr/0011-catalog-source-registry.md` covering P0-03 through P0-09, I1–I7, the freshness table, source-scoped row and snapshot revisions, first activation and atomic replacement. Supersede the historical no-DB-token rule with encryption per P0-02. Use `SOURCE_SECRETS_KEY` and optional `_PREVIOUS` for rotation on the demo host. KMS is outside Target.
- **STOP:** nhan approves ADR 0011 before P0-03.

### P0-02 — Secret box

- **Files:** new `apps/api/source-secrets.ts`, `tests/source-secrets.test.ts`.
- AES-256-GCM via `node:crypto`. `sealSecret(obj, key, aad)`, `openSecret(...)`, `loadSecretsKey(env)` (base64, 32 bytes, optional previous key), `redact(obj)`. Random 12-byte IV; AAD = `tenant|environment|sourceId`.
- **Tests:** round trip; wrong AAD fails; tamper fails; previous key decrypts, new seals use current; bad key fails startup; serialized source objects never contain plaintext.

### P0-03 — Migration `017-catalog-sources.sql`

- **Files:** `migrations/017-catalog-sources.sql`, `scripts/migrate.ts`, `tests/catalog-sources-db.test.ts`.
- **Schema:**
  ```sql
  catalog_sources(
    tenant_id uuid NOT NULL, environment text NOT NULL, id uuid NOT NULL,
    seller_id text NOT NULL CHECK (seller_id ~ '^[a-z0-9][a-z0-9-]{2,39}$'),
    kind text NOT NULL CHECK (kind IN ('retailer_rest','push_api','file_upload','file_feed','kiotviet')),
    state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft','active','paused','disabled')),
    authoritative boolean NOT NULL DEFAULT false,
    config jsonb NOT NULL DEFAULT '{}'::jsonb,           -- non-secret only
    config_version integer NOT NULL DEFAULT 1,           -- bumped on every config/secret change
    secret_ciphertext bytea, secret_key_id text,
    refresh_seconds integer CHECK (refresh_seconds IS NULL OR refresh_seconds BETWEEN 120 AND 86400),  -- NULL: not scheduled (upload/push)
    next_run_at timestamptz, last_run_at timestamptz, last_success_at timestamptz,
    last_observed_at timestamptz, last_revision bigint, last_error_code text,
    created_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, environment, id),
    FOREIGN KEY (tenant_id, environment, seller_id) REFERENCES shops)
  ```

  - Unique index: one `authoritative AND state='active'` row per `(tenant, environment, seller_id)`.
  - `ALTER TABLE mappings ADD COLUMN source_id uuid NULL` (a mapping belongs to a source; NULL = shared feed / legacy).
  - Bind jobs to source ID, config version and optional staged snapshot as nullable `source_id uuid`, `source_config_version integer`, `snapshot_ref uuid`. Persist the reviewing catalog generation for confirmed previews. Record variant revision provenance by source, retaining shop identity and tombstone history. Define upgrade handling for existing shop rows, mappings and pending jobs. Only the shared feed may keep a NULL source after migration.
  - Dedupe: keep `one_import_job` semantics for scheduled pulls only (`WHERE state IN ('pending','running') AND snapshot_ref IS NULL`) and add `UNIQUE (tenant, environment, snapshot_ref) WHERE snapshot_ref IS NOT NULL`. Drop/recreate the index in the new migration; do not edit 001. Update the `ON CONFLICT` target in `enqueueImport` accordingly.
  - Ids generated in code (`randomUUID`) unless the DB already uses `gen_random_uuid()`.
- **Tests:** second active authoritative source fails; RLS isolation; no DELETE; two staged jobs for one mapping coexist; two scheduled jobs for one mapping cannot.

### P0-04 — Source repository and resolver

- **Files:** new `apps/api/catalog-sources.ts`, `tests/catalog-sources.test.ts`.
- `CatalogSourceRecord` (never includes the secret; has `hasSecret`), `ResolvedSource` union per kind, `createSource`, `updateSource` (bumps `config_version`; re-seals the secret only if provided), `setState`, `activeSource(seller)`, `resolveSource(sourceId)` (decrypts), `dueSources(now, limit)` (only kinds with `refresh_seconds`), `recordRun(id, {ok, errorCode?, observedAt?, revision?})`.
- `SourceResolver` with `registryResolver(pool, scope, key)` and `staticResolver(shared?, shops?)` (keeps existing tests and the shared env feed working).
- Validate adapter origins as HTTPS with no path or query. Scheduled feeds permit a file path per P2-01. Keep private development exceptions isolated from user-configured sources per D-01.

### P0-05 — Super-admin source API

- **Files:** `apps/api/platform-admin.ts` (or new `apps/api/platform-sources.ts`), `apps/api/admin-gate.ts`, `tests/platform-admin.test.ts`.
- PLATFORM routes: `GET /admin/platform/shops/:shop/catalog-source`; `PUT …/catalog-source` (`{kind, config, secret?, refreshSeconds?, state?}`, strict); `POST …/catalog-source/test` (**connection test**: auth + first page only → `{ok, total?, fields?, errorCode?}`); `POST …/catalog-source/verify` (**catalog verification**: full dry-run fetch and validation, no activation → counts of valid/invalid rows, first 20 row errors, and `matched / only_in_current / only_in_new` variant counts against the shop's active rows). Audit rows in `platform_events`, never secrets.
- Until P2-05, replacing a shop's active authoritative source is super-admin only, via P0-08.

### P0-06 — Replace `ShopSources` with source-bound jobs

- **Files:** `apps/api/retailer-admin.ts`, `apps/worker/jobs.ts`, `apps/api/catalog.ts`, `apps/api/server.ts`, `apps/api/main.ts`, `scripts/live-local.ts`, tests.
- `registerRetailerAdmin(…, resolve)` replaces `source` + `shopSources`; snapshot cache keyed by `sourceId:config_version`.
- `enqueueImport` records `source_id` + `source_config_version`; the mapping must belong to that source (`mappings.source_id`), else `mapping_not_found`. New mapping approvals record `source_id`.
- `runImportJob` resolves by `job.source_id`. Lock source and shop consistently with P0-08. Normal refresh requires current authority and config version. A pending first activation or replacement requires the exact authorized candidate, generation, mapping, snapshot and config under P0-08. Reject other jobs as `source_superseded` without catalog writes or retries.
- Update comments in `jobs.ts` to point at ADR 0011.
- **Tests:** existing shop tests keep their behavior; an edited source is used by the next preview/import; a job created before a config change ends `source_superseded`.

### P0-07 — Multi-source scheduler

- **Files:** `apps/worker/main.ts`, `apps/worker/jobs.ts`, new `apps/worker/scheduler.ts`, `tests/worker-scheduler.test.ts`.
- Required env: `DATABASE_URL`, `TENANT_ID`, `APP_ENVIRONMENT`, `SOURCE_SECRETS_KEY`. Shared feed (`CATALOG_SOURCE_*` + `MAPPING_ID`) optional.
- Tick every 30 s: `dueSources(now)` → enqueue the latest approved mapping **of that source**; `next_run_at = now + refresh_seconds × (1 + random 0–10%)`. Sources without `refresh_seconds` (`file_upload`, `push_api`) are never scheduled. No approved mapping → skip with `last_error_code='mapping_not_approved'`.
- Default `refresh_seconds` for live kinds = 300; reject a config where `refresh_seconds > commercial TTL ÷ 2`.
- Up to `WORKER_CONCURRENCY` (default 4, max 16) jobs in parallel; activation serialized per shop with `pg_advisory_xact_lock` on `tenant|environment|seller`.
- Commit `last_revision`, the activation, job success and any staged outcome atomically. `recordRun` adds operational metrics and errors without advancing a failed source or overwriting newer progress.
- **Tests (fake clock):** 20 shops refresh independently; a failing source backs off without delaying others; paused and unscheduled kinds never enqueue; jitter bounds; two jobs of one shop never activate concurrently; with a 5-min refresh and normal run time, a healthy source never shows stale prices.

### P0-08 — First activation and atomic source replacement

- **Files:** `apps/api/catalog-sources.ts`, platform route from P0-05, `tests/catalog-source-switch.test.ts`.
- **First connection.** Create a non-authoritative draft for each method. The owner can preview draft rows and approve a source-bound mapping. Pull sources verify against the selected mapping before first import. For CSV, approval and explicit file confirmation are both required. For push, approval releases the first staged baseline. Only the approved initial import may activate a draft when the shop has no authority. A partial first CSV can populate an empty shop. Create the initial import explicitly because the scheduler only refreshes active sources.
- **Replacement.** Keep the old source live until the candidate has an approved mapping and a verified complete snapshot. Super admin confirms through P0-05, or the shop through P2-05. Pin the exact verified snapshot or recheck its digest, source/config, mapping and catalog generation before applying. Any mismatch requires a new comparison. Never switch from a partial file. An origin or identity change goes through replacement even if the kind stays the same.
- **Atomic commit.** Lock the shop and both sources, recheck authorization and preview, run activation and change authority in the same transaction. Compare snapshot and row revisions only within the same source. Preserve each source's high-water mark on return. On a matched variant from a different source, establish a new revision baseline while enforcing observation ordering, parent identity, moderation and tombstones. Roll back the entire switch on failure. Reject subsequent old-source jobs.
- Compare stable variant IDs and list irreversible removals. New products require review. Never silently relink a variant to another product or revive a deleted ID. Resolve previously visible but invalid candidate rows before switching. Temporary platform suspension follows P3-04.
- **Tests** cover first success and failure, two concurrent first activations, CSV epoch revisions → adapter revision 105 for the same variant, a stale candidate preview, a failed switch with the old source still refreshing, a late old job, and preserved moderation.

### P0-09 — Freshness from `observedAt` (TTL fix) and per-family TTL

- **Files:** `apps/api/catalog.ts`, `packages/contracts/catalog.ts`, `apps/api/retailer.ts`, `apps/retailer-adapter/catalog.ts`, `docs/RETAILER_CONTRACT.md`, `tests/catalog.test.ts`, `tests/retailer-adapter.test.ts`.
- Add `family: 'live' | 'manual'` derived from the registered source and `observedAt?: string` (ISO 8601) to `CompleteSnapshot`. Persist explicit unknown observation for eligible file inputs. `observed_at` on source pages must agree across pages.
- The adapter uses the transaction timestamp of the snapshot read. For verified live reads only, `fetchSnapshot` falls back to first request start. For unknown-time files, keep commercial and descriptive observations separate.
- `activate()` requires a valid source observation for push and live reads (P0-09 fallback above). Reject a timestamp over two minutes ahead and cap allowed clock skew at receipt. Derive both expiries from observation and family. Never move an observation backwards. Unknown file times use P1-06 and cannot overwrite newer verified commercial facts.
- Quarantined rows keep their old expiry (ADR 0006; add a test).
- **Tests** cover data observed 20 minutes ago, replay without TTL extension, future timestamps, push missing its time, consistent adapter pages, seven-day manual descriptions and unknown file time with no commercial facts.

### P0-10 — Basic source health

- **Files:** `apps/api/catalog-sources.ts`, `apps/api/retailer-admin.ts`, `apps/retailer-portal/imports-view.ts`, `apps/retailer-portal/platform-view.ts`, tests.
- `GET /admin/source-health` (shop operator, own shop) and `GET /admin/platform/shops/:shop/source-health` (super admin) → `{kind, state, lastSuccessAt, lastObservedAt, lastErrorCode, nextRunAt, offers: {total, commercialFresh, commercialStale, descriptiveExpired}}`. Shown in the existing imports view and the platform shop list. History, alerts and dashboards come in Phase 2.

### P0-11 — Demo seeds the registry

- **Files:** `scripts/live-local.ts`, `scripts/shop-databases.ts`, `tests/shop-live-database.test.ts`.
- Demo shops become `catalog_sources` rows (`retailer_rest`, `active`, authoritative) with mappings bound to the source. In non-production only, generate and persist a dev `SOURCE_SECRETS_KEY` with the local stack state if missing (like `retailerToken`). `--reset` / `--fresh` keep working; `pnpm dev:live` unchanged for users.

### P0-12 — Production gate scaffold (stays locked)

- **Files:** `apps/api/main.ts`, `apps/worker/main.ts`, `tests/server.test.ts` or `tests/release.test.ts`.
- Refactor the unconditional production throw into `productionGate(env)` returning unmet conditions. In this plan it **always** includes `production_readiness_review_not_passed`, so production cannot start. The public demo runs with `APP_ENVIRONMENT=demo` (milestone D) and does not need this gate opened. Other checks: valid `SOURCE_SECRETS_KEY`, commerce demos off, `allowLocal` false.
- **Tests:** production start fails and lists all unmet conditions; non-production unaffected.

### P0-13 — End-to-end: a brand-new shop

- **Files:** `tests/catalog-source-registry.test.ts`, `CONTRIBUTING.md` (env contract), `docs/PORTAL_GUIDE.md`.
- Register `my-fashion-store` → super admin approves shop and creates a draft `retailer_rest` source (`tests/fixtures/retailer-adapter.ts`) → operator previews, approves mapping and verifies → explicit initial import activates source → products `pending_review` → super admin approves → searchable → scheduler refreshes the shop and health shows `lastSuccessAt`. No env change or restart.

**Phase 0 exit:** P0-13 passes; scheduler test with 20 shops; TTL tests pass; superseded jobs never touch the catalog; `pnpm dev:live` unchanged.

---

## Phase 1 — Self-service onboarding

**Goal:** an approved retailer connects its catalog in the Portal without ShowMeOut engineers: guided choice of method, CSV upload with partial update or full replacement and a diff preview, self-serve adapter, developer Push API, or a request for assisted onboarding.

**Read first:** Phase 0 results, `apps/retailer-portal/view.ts`, `imports-view.ts`, `server.ts`, `apps/api/server.ts`, `apps/api/auth.ts`, `tests/retailer-portal*.test.ts`, `tests/retailer-imports.test.ts`.

### P1-01 — ADR 0012: staged ingestion (CSV and Push API)

- Records the staging model shared by CSV upload and Push API, invariants I4 and I5, import modes, revision and `observedAt` rules, and the standard mapping flow. Contract details go in `docs/INGESTION_API.md`.
- **Standard mapping:** CSV and Push produce `retailer-rest-v1` rows, so their source uses `defaultMapping` (v1). The Portal shows an "Approve standard mapping" step with a preview of the first staged rows (the v2 mapping editor stays for adapter sources). Approval creates a `mappings` row with `source_id`.

### P1-02 — Migration `018-ingestion.sql`

- `ingestion_keys(id, source_id, key_hash bytea, label, created_by, created_at, revoked_at, last_used_at)`.
- `ingest_snapshots` stores ID, source and config version, origin (`push_api` or `file_upload`), idempotency key, request hash, mode (`full_snapshot` or `partial`), revision, nullable observed time, content hash, total, tombstones, state, outcome code, created/expiry times and preview binding per P1-06. Unique `(source_id, idempotency_key)`. States: `open`, `staged`, `previewed`, `confirmed`, `queued`, `blocked`, `active`, `rejected`, `skipped`, `expired`. Persist attempt history, recovery reason and actor.
- `ingest_parts(snapshot_id, n, content_hash, rows jsonb, PRIMARY KEY(snapshot_id, n))` (DELETE allowed for cleanup).
- Delete parts only after 24 h in a terminal state. Preserve blocked snapshots and dependent changes until recovery. Expire abandoned uncommitted uploads. Never expire confirmed work awaiting its predecessor.

### P1-03 — Staged snapshot ordering (worker)

- **Files:** `apps/worker/jobs.ts`, new `apps/worker/staged.ts`, `tests/ingest-ordering.test.ts`.
- One job per confirmed snapshot (`jobs.snapshot_ref`), never merged with another.
- Per source, confirmed snapshots are processed in ascending `revision`. A snapshot is not activated while an older confirmed snapshot of the same source is unprocessed.
- Under the source lock, reject `revision <= last_revision` as `stale_revision`. Recheck order and config at activation. Keep one job per snapshot across retries. Repeated confirmation and worker restart cannot activate twice.
- `partial` maps to `activate()` `mode:'delta'` with no tombstones unless explicit ones were sent (omission never deletes); `full_snapshot` maps to `full_snapshot`.
- Terminal states are active, rejected, skipped and expired. Exhausted transient retries enter recoverable `blocked`. Show the error and waiting count. Provide shop-scoped Portal actions and audited POST routes under `/admin/ingest-snapshots/:id/{retry,skip}`. Retry requeues the same immutable work. Skip requires a reason and explicit confirmation. A skipped change requires a later verified full baseline before any dependent partial can resume. Record superseded queued partials as rejected with a reason. Never silently skip a delta.
- **Tests** cover concurrent 100/101/102, late 101 after 102, 101 blocked past cleanup with 102 waiting, retry and duplicate retry, unauthorized recovery, skip → partial blocked → full reconciliation → later partial accepted, and crash between activation and acknowledgement.

### P1-04 — Push Ingestion API v1

- **Files:** new `apps/api/ingest.ts`, `apps/api/server.ts`, `docs/INGESTION_API.md`, `tests/ingest.test.ts`.
- Auth `Authorization: Bearer smo_ing_<keyId>_<secret>`, bound to one `push_api` source; constant-time compare; separate from Auth0.
- `POST /ingest/v1/snapshots` (header `Idempotency-Key`) body `{mode:'full_snapshot'|'partial', revision, observed_at, total, tombstones?}` → `201 {snapshot_id, state:'open', expires_at}`. Same key + same body → same response; same key + different body → `409 idempotency_conflict`. `observed_at` required. `tombstones` only in `partial` mode.
- `PUT /ingest/v1/snapshots/:id/parts/:n` NDJSON, ≤ 1,000 rows and ≤ 1 MiB per part; identical re-send 200, different content `409 part_conflict`.
- `POST /ingest/v1/snapshots/:id/commit {parts}` checks contiguous parts and row count. Require a full first push baseline. Without mapping, return `202` with `state: staged`, reason `awaiting_mapping`, and no job. Approval queues the baseline per P0-08. Confirm subsequent authorized snapshots and queue per P1-03. A replacement draft must still pass P0-08. Return snapshot ID and persisted state.
- `GET /ingest/v1/snapshots/:id` → `{state, outcome_code?, rows_total, rows_quarantined?}`.
- Pilot limits: 60 req/min per key, ≤ 3 open snapshots per source, `total ≤ 10,000`, `revision` strictly increasing per source.
- **Tests:** auth (missing, revoked, other shop); idempotency; part conflict; count mismatch; gaps; revision rules; `awaiting_mapping` creates no job; partial never deletes; explicit tombstones delete.

### P1-05 — Ingestion keys for shop operators

- `GET/POST/DELETE /admin/ingestion-keys` (own shop). Key shown once. First key creates a `push_api` source in `draft`. Add to `admin-gate.ts`. Tests.

### P1-06 — CSV upload: parse, preview, confirm

- **Files:** new `apps/api/catalog-file.ts`, new `packages/contracts/catalog-file.ts`, `apps/api/retailer-admin.ts`, `docs/templates/catalog-template.csv`, `tests/catalog-file.test.ts`.
- **Step 1, upload:** `POST /admin/catalog-file` (`Content-Type: text/csv`); limits 10 MiB **and** 10,000 data rows, 100 columns, 8 KiB per row. Own RFC 4180 parser: UTF-8 with/without BOM, `,` or `;` auto-detect, quotes, CRLF/LF, header row required. Creates an `ingest_snapshots` row (`origin='file_upload'`, state `staged`) and returns parse errors. Nothing is imported at this step.
- **Required form fields:**
  - `mode`: `partial` (default; "Cập nhật sản phẩm có trong file và thêm sản phẩm mới. Sản phẩm không có trong file giữ nguyên.") or `full_snapshot` ("Thay toàn bộ catalog. Sản phẩm không có trong file sẽ bị gỡ và không thể dùng lại mã đó.").
  - `exported_at` is the declared export time, never prefilled or in the future. Explain its effect on prices. “Tôi không biết thời điểm xuất file” records a null source observation. New rows then have hidden price and unknown availability. For matched rows retain existing commercial facts with their original expiry, never extend them. Unknown-time descriptions may use first receipt for seven-day visibility only. Replaying the same undated content never renews that deadline.
- **Ordering and trust.** Assign a monotonic per-source internal revision at confirmation under lock, including undated files. Use it for snapshot and row ordering, never as proof of freshness. Check known export times against the last accepted known observation at confirm and activation. Reject stale or equal observations. Hash normalized content plus mode, independent of generated revisions. Deduplicate undated replays. For unchanged content declared newly exported, show the previous time, require explicit attestation and audit the actor. This is self-reported. The system cannot verify the original export independently.
- **Column mapping:** user maps headers → v1 fields (`ma_san_pham`, `ma_bien_the`, `ten`, `gia_ban`, `ton_kho` + in/out-of-stock labels, `url`, `anh`, optional `ten_san_pham`, `danh_muc`, `kich_co`, `mau`); saved in `catalog_sources.config.fileColumns`. `tien_te` = `VND`. Prices: digits with optional `.` or `,` thousands grouping only when unambiguous; any decimal part is a row error.
- **Step 2, preview.** Compare mapped rows with the active catalog at `GET /admin/catalog-file/:id/preview`. Return counts and first 50 examples per group (existing, new, updated, unchanged, removed, invalid), row errors and a download of every removal. Bind an immutable preview ID to shop, snapshot, content, mode, mapping, source version, catalog generation and digest of the changes including exact removal IDs.
- **Step 3, confirm.** `POST /admin/catalog-file/:id/confirm` requires the preview ID and matching `acknowledgeRemovals` for full mode. Require mapping approval. Validate the binding again under lock at activation using the preview generation. On drift return `preview_outdated` or record that outcome for queued work, leave the catalog untouched and request a fresh preview. Reconfirm via a new staged attempt if needed. Never activate an unconfirmed CSV.
- Error CSV export neutralizes formula injection (prefix `'` to cells starting with `= + - @ \t \r`).
- **Tests** cover file limits, BOM, separators, quoted delimiters/newlines, Vietnamese, ambiguous price, missing columns, replay, unknown-time ordering and preservation, partial omissions, full acknowledgement, identical count with different removals, changes before confirm and before activation, mapping edits, duplicate confirm and zero writes before approval.
- XLSX out of scope (users save "CSV UTF-8"). **STOP** before adding any spreadsheet dependency.

### P1-07 — Connection wizard and assisted onboarding

- **Files:** `apps/retailer-portal/view.ts`, new `apps/retailer-portal/connect-view.ts`, `apps/retailer-portal/server.ts`, `migrations/019-onboarding-requests.sql`, tests, `docs/PORTAL_GUIDE.md`.
- Replace the "no catalog source connected yet" state with two questions:
  1. "Bạn đang quản lý sản phẩm ở đâu?" — KiotViet / Sapo / Haravan / Shopify / phần mềm khác có xuất file / database riêng / Excel hoặc chưa có hệ thống.
  2. "Giá và tồn kho thay đổi thường xuyên thế nào?" — nhiều lần mỗi ngày / hằng ngày / hằng tuần hoặc ít hơn.
- Recommendation rules (documented in code): (P3-06 updates the platform cards) KiotViet → KiotViet card (shown "sắp có" until P3-06; meanwhile CSV + assisted onboarding); Sapo/Haravan/Shopify → CSV now + assisted onboarding; database → adapter; export-capable software → CSV now, scheduled feed once P2-01 ships; Excel → CSV. Frequent changes with only CSV → warn that prices will usually show as "Xem giá tại cửa hàng".
- All methods stay reachable under "Xem tất cả cách kết nối"; Push API sits under "Tích hợp cho lập trình viên".
- **Assisted onboarding:** form (system used, catalog size, contact, note) → `onboarding_requests` row (RLS, own shop) → listed in the super admin platform view with status `new / in_progress / done`. No email sending.

### P1-08 — Self-serve adapter connection

- Shop-operator routes: `PUT /admin/catalog-source` (kind `retailer_rest`, `{origin, token}`) only for a shop **without** an active authoritative source; `POST /admin/catalog-source/test` and `/verify`. Human-readable errors: `unauthorized`, `unreachable`, `timeout`, `invalid_snapshot`, `missing_fields`. A shop with an active source cannot switch here; switching is P0-08 (super admin) until P2-05.

### P1-09 — Adapter kit

- `docs/ADAPTER_SETUP.md`, `apps/retailer-adapter/compose.example.yaml`, `apps/retailer-adapter/sql/catalog-view.example.sql`, `.env.example`: read-only role, catalog + revision views (products/variants/inventory/prices), HTTPS proxy, Portal steps. Verify by following it from scratch on the local embedded Postgres; record the run.

### P1-10 — "Xem giá tại cửa hàng" for stale prices

- **Files:** `apps/api/mcp-app.ts`, `apps/api/mcp-app-view.ts`, Portal product preview, tests.
- When `priceMinor` is null because commercial TTL passed, show "Xem giá tại cửa hàng" with the retailer link. Never expose an expired price in MCP structured output, text, budget filters, sorting or totals. UCP output unchanged.

### P1-11 — Cross-path equivalence test

- One 500-row fixture via adapter pull, Push API and CSV → identical business fields per variant (title, price, availability, URLs, options, category); revision and timestamps excluded; identical quarantine results.

### Guided onboarding (P1-12 to P1-19, added in revision 2.5)

nhan approved this direction on 2026-12-14. A new shop follows one ordered flow in Vietnamese: `Tài khoản › Thông tin shop › Chờ duyệt › Kết nối sản phẩm › Chính sách › Kiểm tra & xem thử › Bật kênh AI`. It reuses the existing pages and adds a readiness check, an AI preview and a go-live gate. Step states come from real data. No separate progress flag is stored.

**Blockers** (all must pass before a channel can be turned on): B1 the shop is approved. B2 an active catalog source with at least one successful import. B3 at least one valid and approved product (name, HTTPS image, price > 0, HTTPS URL). B4 shipping and return policies are filled in. B5 the current terms version is accepted.

**Warnings** (never block): W1 many prices hidden as stale. W2 product URLs outside the shop's declared domain. W3 missing category, size or colour. W4 words from a restricted product group. W5 products still waiting for review.

**Quality score** per variant, 100 points: HTTPS image 20, price > 0 and not expired 20, clear name 15 (at least 10 characters, not all capitals, not just a code), HTTPS URL on the shop's domain 15, known availability 10, category 10, size or colour when the product has several variants 10. The shop score is the average: good ≥ 80, needs work 50–79, weak < 50. The score is advice and never blocks.

#### P1-12 — Onboarding UX specification

- New `docs/PORTAL_ONBOARDING.md`: the seven steps, Vietnamese wording, the rules above, the list of industries and restricted groups, a draft of the terms for AI channels, and wireframes.
- No STOP: on 2026-12-14 nhan approved the proposal and asked Claude to continue without waiting for a review. Record the wording and terms as a draft that nhan may change at any time.

#### P1-13 — Shop registration (steps 1–3)

- **Depends on:** P1-12. A new migration with the next free number adds the shop profile: website, industry, size, optional tax code, accepted terms version and time.
- Show the account's name and email instead of the Auth0 subject. Suggest the shop code from the name and report a taken code. Prefill the email. Link the terms beside the checkbox. Joining an existing shop becomes a secondary link below registration. The waiting page offers the sample CSV and the data guide. No import before approval.
- The Portal runs no scripts (CSP), so suggestions and checks happen on the server after a submit.
- **Tests:** taken code, terms not accepted, RLS.

#### P1-14 — Stepper and Vietnamese text

- **Depends on:** P1-13. New `apps/retailer-portal/onboarding-view.ts` and `apps/retailer-portal/i18n/vi.ts`. Vietnamese is the default. Text goes through keys so that P2-08 can add English.
- Replace the `onboardingSteps` entry that sends shop operators to `/channels`, a page they cannot open.
- Wrap P1-07 as step 4 and the store policies as step 5, with shipping and returns required. Translate the onboarding pages and the Overview. The other pages follow in P2-07.

#### P1-15 — Readiness check and quality score

- **Depends on:** P0-10, P1-06. `GET /admin/readiness` returns `{blockers, warnings, score, band, topIssues, counts}`. `GET /admin/readiness/issues.csv` lists the products to fix, protected against formula injection as in P1-06.
- Rules and the restricted word list live in `packages/contracts/readiness.ts` with table tests. Compute from the current catalog, with no new table. Cache in memory for at most 60 s if needed. Until P1-13 ships, B5 uses the terms acceptance already stored at registration and W2 reports that no website is declared.
- The super admin's shop list shows the current step, score, number of blockers and go-live state.

#### P1-16 — "Xem thử như AI"

- **Depends on:** P1-10. `POST /admin/agent-preview {query}` uses the same search function as the MCP tool, limited to the operator's own shop. No LLM call and no external request; the page works without scripts. Products waiting for review appear with the label "Chưa hiển thị với AI — chờ duyệt". An expired price shows as in P1-10. Rate limited.
- Two views: the product card, and the structured data the AI receives.
- **Tests:** no other shop's products, no expired price. **STOP** if `packages/contracts/ucp/**` would have to change.

#### P1-17 — Go-live gate

- **Depends on:** P1-12, P1-15. The AI channel switches are one shared row for the whole platform, and a shop operator cannot open them. So this task adds a **go-live state per shop** (a new migration with the next free number), and `VISIBLE_OFFER` also requires the offer's shop to be live. Every shop that is already running (active) when the migration runs is recorded as live. Shops still waiting, refused or registered later start as not live. The shared channel switches stay with the super admin.
- The API refuses to take a shop live while a blocker remains. A confirmation names how many products become discoverable. Shop states: not ready, ready, live, paused. New shops start not live. After go-live the home page is the Overview.
- **STOP** before changing the channel default or state of a shop that already runs. Existing demo shops keep their state.

#### P1-18 — "Duyệt tất cả sản phẩm đạt chuẩn"

- **Depends on:** P1-15, built first in batch N. Both use the same rule function in `packages/contracts/readiness.ts`, so the standard is defined once. The super admin keeps reviewing by hand and gets one button for products that meet the standard: waiting for review, every live variant valid as in B3, and no W4 hit.
- It shows the shop and the exact number first, then approves only that reviewed set. A long list is cut at a fixed size: the button then names the number it approves and says more remain. A changed set must be reviewed again. Hidden and removed products are never touched. Each decision is in the audit log.

#### P1-19 — Sidebar before approval

- An operator whose shop is not approved yet (new, waiting, rejected or revoked) sees only **Portal access** in the sidebar. The API already refuses the other pages; this only removes dead links. Approved operators and the super admin keep their tabs.

**Phase 1 exit:** a new shop uploads the 5,000-row template, sees an accurate preview, confirms, and reaches "waiting for super admin review" in < 15 min without help; a 50-row partial upload changes only those 50 rows; adapter onboarding works by following `ADAPTER_SETUP.md`; P1-03 ordering tests pass.

---

## Phase 2 — Sync reliability

**Goal:** scheduled feeds, full sync history and alerts, and a retailer-facing source migration flow.

### P2-01 — Scheduled CSV/JSON feed (`file_feed`)

- **Files:** new `apps/worker/connectors/file-feed.ts`, wizard card, tests.
- HTTPS feed URL including a file path, optional encrypted auth header, CSV (P1-06 parser and column map) or JSON (v1 array or `{observed_at, items}`). Default partial. Full mode requires explicit first preview and confirmation and proof of complete enumeration on each fetch. Reject incomplete replacements. Feed defaults to 60 min for discovery. Explain that prices can be hidden for at least 45 minutes per hour. For continuous commercial freshness require reliable export times and export + fetch + processing delay within TTL.
- Use a declared JSON observation or consistent CSV export column. Accept `Last-Modified` as commercial evidence only for a verified exporter that sets it from source observation. Otherwise treat it as transport metadata. Missing trusted time follows P1-06 undated rules. Use conditional GET. A 304 or repeated content at the same time records `not_modified` without TTL renewal. Reject changed data at the same known revision. Test old files republished with a new HTTP date and changed undated feeds.
- Same outbound guards as `requestJson` (private addresses, no redirects, timeouts), max 10 MiB.

### P2-02 — Sync run history (`020-sync-runs.sql`)

- `sync_runs(id, source_id, seller_id, job_id, snapshot_ref, started_at, finished_at, outcome CHECK IN ('success','failed','partial','not_modified','rejected'), rows_total, rows_accepted, rows_quarantined, error_code, observed_at)`, index `(seller_id, started_at DESC)`, 90-day retention. Written for every job and every rejected snapshot.

### P2-03 — Health states and dashboards

- Report transport health separately from commercial coverage. `sourceHealth` prioritizes paused, never_synced (no attempts), failing (three failed attempts), expired (all descriptions expired), stale (majority commercially stale), degraded (some stale or overdue), healthy. Show fresh ratio, per-offer status and last successful check including 304, distinct from last data observation. Manual cadence defaults to 168 h. Hourly discovery feeds may succeed while prices are hidden. Test empty sources and transitions.
- Shop: extend `imports-view.ts` with the last 30 runs and row errors; `GET /admin/sync-runs/:id/quarantine.csv` (formula-safe). Super admin: `GET /admin/platform/sync-health?status=&sort=stalest` and a table in `platform-view.ts`.

### P2-04 — Alerts

- In-portal banner on transition to `stale`, `expired` or `failing` (one per transition); structured log `{"event":"catalog_source_alert", seller, status}`. Email out of scope (**STOP** if needed).

### P2-05 — Retailer-facing source migration flow

- Configure candidate → test → verify and approve mapping → compare exact variant IDs, matched rows and irreversible removals → acknowledge the bound preview → atomic replacement per P0-08. If the first preview drifts, require a new comparison. Never infer identity from names.

### P2-06 — Degrade policy verification

- Tests that stale offers show no price (MCP, UCP), expired offers are not searchable, and `docs/SHOPPING_AGENT_RESPONSE_GUIDELINES.md` tells the agent not to state stale prices or stock as current. Fix gaps only.

**Phase 2 exit:** a feed with an unchanged timestamp never renews freshness; stopping a source flips health to `failing` and raises one banner; a source migration shows the comparison and changes nothing until confirmed.

---

### Portal language and theme (added in revision 2.5, after the onboarding tasks)

- **P2-07** Vietnamese for the remaining Portal pages: the sidebar, catalog connection, imports, orders, checkout, channels, staff access, operations, platform. Depends on P1-14.
- **P2-08** English / Vietnamese toggle. Adds `i18n/en.ts` with the same keys; a test fails on a missing key. Vietnamese stays the default.
- **P2-09** Light / dark mode toggle. Follows the device setting until the user chooses. Check contrast in both modes.
- The Portal runs no scripts, so both toggles are small forms that store a preference cookie and work without JavaScript.

---

## Phase 3 — Haravan pilot (first platform connector)

**Goal:** a Haravan shop enters its shop address and a private app token; the catalog stays fresh within the documented call limit; ShowMeOut never writes catalog data to Haravan.

**Why Haravan (decided by nhan, 2026-12-14):** KiotViet lists its Public API in the Cao cấp plan (490,000 VND, [price page][kv-price]). No source confirms that a trial can call the API, and a trial (7 or 14 days, sources differ) is too short for this project. A Haravan development store is free. The real KiotViet connector moves to P4-03; P3-09 keeps a local KiotViet fake server for tests.

**Fallback:** if Haravan Partner sign-up is refused or still waiting when nhan needs to start, use a free Shopify development store. P3-00 to P3-08 keep their structure, with `shopify` in place of `haravan`. Re-check every fact below against the Shopify docs first. nhan decides when to switch. Build one of the two, not both.

### Haravan API facts (public docs read 2026-12-14, not yet tested live)

| Item | Fact | Source |
| --- | --- | --- |
| Test store | A Haravan Partner creates free development stores from the Partner Dashboard. They are always password protected and cannot have a custom domain or paid apps | [development stores][hv-store] |
| Token | Private app token with selected scopes, created in the Partner Dashboard, or in the store admin by the store owner | [create][hv-app], [authentication][hv-auth] |
| Base / header | `https://apis.haravan.com/com`; `Authorization: Bearer <token>` | [authentication][hv-auth] |
| Scopes | `com.read_products` is read-only. `com.write_products` also writes | [scopes][hv-scopes] |
| Products | `GET /products.json`: `limit` (default 50), `page`, `since_id`, `updated_at_min`, `fields` and other filters. `GET /products/count.json` | [products][hv-products] |
| Product fields | `id`, `title`, `handle`, `product_type`, `images[]`, `options[]`, `variants[]`, `published_at`, `updated_at` | [products][hv-products] |
| Variant fields | `id`, `product_id`, `title`, `sku`, `price`, `inventory_quantity`, `inventory_management` (blank or `haravan`), `inventory_policy` (`deny` or `continue`), `option1..3`, `image_id`, `updated_at`; at most 100 variants per product | [variants][hv-variants] |
| Call limit | Leaky bucket: 80 calls, leaking 4 per second. `X-Haravan-Api-Call-Limit` header. `429` with `Retry-After` | [call limit][hv-limit] |
| Webhooks | `POST`/`DELETE https://webhook.haravan.com/api/subscribe`, scope `wh_api`. `X-Haravan-Hmacsha256` = base64 HMAC-SHA256 of the body with the app Client Secret. Example topic `products/update` | [webhooks][hv-hook] |
| **Unverified** | Partner approval wait; development store expiry; token expiry; largest `limit`; whether `since_id` returns ascending ids; how unpublished and deleted products appear in lists; whether sales, stock or price changes update `updated_at`; delete and inventory webhook topics; whether a private app has a Client Secret | — |

[hv-store]: https://docs.haravan.com/docs/tutorials/authentication/development-stores/
[hv-app]: https://docs.haravan.com/docs/tutorials/create-a-private-app/
[hv-auth]: https://docs.haravan.com/docs/tutorials/authentication/private-app-authentication/
[hv-scopes]: https://docs.haravan.com/docs/omni-apis/access-scopes/
[hv-products]: https://docs.haravan.com/docs/omni-apis/products/
[hv-variants]: https://docs.haravan.com/docs/omni-apis/product-variants/
[hv-limit]: https://docs.haravan.com/docs/omni-apis/api-call-limit/
[hv-hook]: https://docs.haravan.com/docs/tutorials/webhooks/connect-webhook/

### Sync strategy

- Full refresh every 5 minutes, up to 10,000 variants. The worst case is 10,000 products with one variant each: 200 calls at the default page size of 50, about 70 s at the client cap of 3 calls per second (P3-03). Report limit pressure and let real expiry apply. Never truncate a larger catalog and publish it as complete.
- Webhooks and `updated_at_min` deltas only speed up visibility of changes between full cycles. A delta never renews rows it did not return (existing `activate()` behavior, kept).
- Deltas that renew unchanged rows ("coverage-confirmed deltas") are **not** used. They would change ADR 0006. Revisit only with evidence from P3-00.

### P3-00 — Live verification (external, human-assisted)

- **STOP:** nhan signs up as a Haravan Partner, creates the development store and a private app with `com.read_products` only, adds sample products and enters the token. The token stays in the encrypted registry or a local untracked file, never in chat, logs or samples.
- Call `GET /products.json` and `/products/count.json` first. A working call here decides between Haravan and the fallback.
- Capture redacted samples and settle every unverified item above. nhan performs the store-side actions: sale, price change, stock change, unpublish, republish, delete. Record what each does to `updated_at`, lists and counts. A stable count alone cannot prove completeness. Use fixtures for cases that cannot be produced. P3-02 schemas follow these samples.

### P3-01 — ADR 0013: Haravan connector

- Record the sync strategy, endpoint allow-list, identity and suspension rules (P3-04), schema change for reversible visibility if needed, complete enumeration evidence, revision rules and optional webhook trust model.

### P3-02 — Haravan contracts and source kind

- `packages/contracts/haravan.ts` + tests: product list and count, with the fields above. Loose objects for unknown extra fields. **Adjust to P3-00 samples.**
- Migration `<next free number>-haravan-source.sql` adds `haravan` to the allowed kinds of `catalog_sources` (idempotent; applied migrations stay unchanged). `kiotviet` stays allowed and unused until P4-03. Secret: `{token}`. Public config: `{shopOrigin, sizeOptionNames, colorOptionNames}`.

### P3-03 — HTTP client with endpoint allow-list

- `apps/worker/connectors/haravan/client.ts` + tests.
- Allowed: `GET /com/products.json` and `GET /com/products/count.json` on `apis.haravan.com`; `POST` and `DELETE /api/subscribe` on `webhook.haravan.com` only when P3-07 is enabled. Anything else throws `haravan_request_blocked` (tested).
- The API host is fixed in code. The shop address only builds product links and never receives the token. `401`/`403` fail the run as a credential error. Timeouts 10 s, no redirects. At most 3 calls per second per shop. Retry `429` after `Retry-After`, and `5xx` with backoff + jitter (max 5). A run that exceeds its call budget fails with `quota_budget_exceeded`.

### P3-04 — Mapping to `retailer-rest-v1`

- `apps/worker/connectors/haravan/map.ts` + table-driven tests from P3-00 samples.
- **Identity:** `ma_bien_the = String(variant.id)`, `ma_san_pham = String(product.id)`. A later SKU or handle change keeps the identity.
- `ten` = product title plus the variant title when there are several variants; `ten_san_pham` = product title; `gia_ban` = variant `price` (non-negative integer VND, otherwise the row is quarantined); `url = {shopOrigin}/products/{handle}` (confirm in P3-00); `anh` = the variant's image, else the first HTTPS image (row quarantined if none); `danh_muc = product_type`; size and colour from the option names (diacritic-insensitive via `normalizeSearch`).
- `ton_kho = con_hang` when stock is not tracked, the policy is `continue`, or `inventory_quantity > 0`. Otherwise `tam_het`.
- **Revision:** every row and the snapshot use the **run revision** = epoch ms at run start (monotonic per source, > `last_revision`). This avoids `same_item_revision_conflict` when stock or price changes without `updated_at` changing.
- **Visibility and deletion.** Persist a reversible suspension for unpublished products. Exclude suspended offers from all public reads while retaining identity and moderation. Re-enable the same ID after validation. Keep out-of-stock distinct. Reserve irreversible tombstones for verified permanent deletion.
- **Enumeration.** Page by `since_id` if P3-00 confirms ascending ids, so a change during the scan does not shift pages. Detect duplicate IDs, truncation, count drift and page failures. Discard inconsistent scans. Unless complete enumeration is proven, apply a successful scan of returned IDs as a non-deleting delta with explicit verified deletions only. Unseen rows age out. Never infer permanent deletion from an uncertain scan. Record these choices in P3-01 and test the public visibility paths.

### P3-05 — Connector runner

- `apps/worker/connectors/haravan/index.ts`, `apps/worker/jobs.ts`, fake server `tests/fixtures/haravan-fake.ts` (token, paging, injected 429/500), `tests/haravan-connector.test.ts`.
- `loadSnapshot(resolved, state)` dispatches by kind. Haravan: full refresh each scheduled cycle (`family:'live'`, `observedAt` = run start); webhook-triggered runs fetch `updated_at_min = last_observed_at − 2 min` as `delta`.
- **Tests** include 5,000 rows < 2 min on the fake server with the call limit switched off, a separate limit test, multiple refresh cycles, delta isolation, suspend → resume with identity and review retained, verified permanent deletion, changes during a scan, missing pages, duplicates, limit exhaustion and request allow-list. Uncertain omissions never tombstone an offer.

### P3-06 — Portal: connect Haravan

- Shop-operator `PUT /admin/catalog-source` (kind `haravan`, `{shopOrigin, token}`), `test` (one product call), `verify` (full dry run). Help text shows how to create the private app with the read-only product scope and states that ShowMeOut only reads catalog data. Then the standard v1 mapping approval, first import, super admin review. No auto-approval.
- This updates the wizard rules of P1-07: Haravan → Haravan card; KiotViet → CSV + assisted onboarding, with no "sắp có" card.

### P3-07 — Webhook receiver (conditional)

- **Depends on:** P3-00 answers on the Client Secret and topics. Migration `<next free number>-source-webhooks.sql` (`source_webhooks(source_id, external_id, token_hash, events, created_at)`), `apps/api/hooks-haravan.ts`.
- Enable only when the `X-Haravan-Hmacsha256` signature can be verified and nhan accepts the extra `wh_api` scope. Otherwise record polling-only operation and test that path. Subscribe on connect and remove on disconnect. Check the signature over the raw body in constant time, use the payload only as a trigger, apply per-source limits and 30 s debounce. Return within Haravan's 5 s limit. Never log secrets.

### P3-08 — Runbook and pilot support

- `docs/integrations/HARAVAN.md` covers setup, limits, failures and revocation. One live development store is required. A development store is password protected, so a shopper's product link opens the password page: say so in the demo.

### P3-09 — KiotViet fake server (local, no account needed)

- `packages/contracts/kiotviet.ts`, `tests/fixtures/kiotviet-fake.ts`, `tests/kiotviet-contract.test.ts`, built from the public docs in P4-03: token (client credentials), product paging with `removedIds`, categories, the hourly GET limit, webhook registration and delivery. Synthetic data only.
- It does not depend on P3-00 and may be built while P3-00 waits. It prepares P4-03 and is not a connection method: no Portal option, no connector, and never counted as live evidence. Mark guessed fields as guesses.

**Phase 3 exit** — One Haravan development store (or the Shopify fallback) connects in < 10 min. Separately demonstrate first sync of 5,000 fixture items in < 15 min and healthy 5-min cycles up to 10,000 variants within the documented call limit including retries. Verify changes, expiry, access restrictions and polling fallback. Record actual live counts and webhook capability separately. P3-09 tests pass.

**Batches.** For Phase 3 this replaces the KiotViet wording in the [dispatch guide](docs/jarvis/CATALOG_HANDOFF.md): J = P3-00 (STOP), K = P3-01–05 and P3-09, L = P3-06–08 with Demo v3. Between I and J, revision 2.5 adds M = P1-19 and P1-12, N = P1-15, P1-16 and P1-18, O = P1-13 and P1-14, P = P1-17 (running shops keep their state), Q = P2-07 to P2-09. P3-09 may run at any time.

---

## Phase 4 — Additional connectors (outside Target)

- **P4-01** Extract `apps/worker/connectors/types.ts` (`Connector { kind; validateConfig; test; verify; full; delta?; webhooks? }`, shared client with endpoint allow-list, budget, retry); move the Phase 3 connector and file feed onto it with no behavior change.
- **P4-02** Per platform (Sapo, Shopify, WooCommerce; Google Sheets or an outbound sync agent on top of the Push API only if demand appears): research doc → **STOP** for nhan's go/no-go → ADR → connector, wizard option, fake server, tests, runbook; same exit criteria as Phase 3.
- **P4-03** KiotViet connector. **STOP:** start only when a shop with the Cao cấp plan and API access is available and nhan agrees. Verify live first, then reuse the P3-09 contracts and the notes below.

### P4-03 notes: KiotViet public docs, not tested live

| Item           | Fact                                                                                                                                                                                                                           | Source                                      |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------- |
| Credentials    | Thiết lập cửa hàng → Thiết lập kết nối API → ClientId + Client Secret                                                                                                                                                          | [guide][kv-guide]                           |
| Token          | `POST https://id.kiotviet.vn/connect/token`, form `scopes=PublicApi.Access`, `grant_type=client_credentials`, `client_id`, `client_secret`; `expires_in` 86400 s                                                               | [guide][kv-guide], [manual v2.1][kv-manual] |
| Base / headers | `https://public.kiotapi.com`; `Retailer: <name>`, `Authorization: Bearer <token>`                                                                                                                                              | same                                        |
| Products       | `GET /products`: `pageSize` ≤ 100, `currentItem`, `lastModifiedFrom`, `orderBy`, `orderDirection`, `includeInventory`, `includePricebook`, `includeRemoveIds`, filters                                                         | [manual v2.1][kv-manual]                    |
| Stock / prices | `inventories[]` and `priceBooks[]` inside products when included; guide also lists `GET /productOnHands`                                                                                                                       | same                                        |
| Categories     | `GET /categories`, `pageSize` ≤ 100                                                                                                                                                                                            | same                                        |
| Webhooks       | `POST /webhooks`, `DELETE /webhooks/{id}`; events incl. `product.update`, `product.delete`, `stock.update`                                                                                                                     | [manual v2.1][kv-manual]                    |
| Rate limit     | 5,000 GET requests/hour (guide); scope unknown                                                                                                                                                                                 | [guide][kv-guide]                           |
| **Unverified** | webhook signature; plan/partner eligibility; exact JSON fields; whether sales, reserved stock, pricebook or promotion changes update `modifiedDate`; whether `removedIds` are product ids; branch and pricebook list endpoints | —                                           |
| Risk           | Only scope `PublicApi.Access`; credentials appear able to write. Read-only is enforced in code.                                                                                                                                | inferred                                    |

[kv-guide]: https://www.kiotviet.vn/huong-dan-su-dung-kiotviet/retail-ket-noi-api/public-api/
[kv-price]: https://www.kiotviet.vn/phi-dich-vu
[kv-manual]: http://cdn0550.cdn4s.com/media/kiotviet_publicapi_usermanual_v2-1.pdf

Planned shape, kept from revision 2.3: full refresh every 5 minutes at 100 rows per page (up to 1,200 product calls per hour for 10,000 variants), a budget of 2,500 calls per hour per retailer, token cached until `expires_in − 1 h`. Allow only the token endpoint, `GET /products`, `GET /categories`, confirmed branch and pricebook lists, and the webhook lifecycle. Run revision, suspension and enumeration follow P3-04.

- Config: `productUrlTemplate` (HTTPS, contains `{code}`), `branchIds` (empty = all), `priceBookId`, `sizeAttributeNames` (default `["KÍCH THƯỚC","SIZE","SIZE GIÀY"]`), `colorAttributeNames` (default `["MÀU","MÀU SẮC","COLOR"]`).
- **Identity:** `ma_bien_the = String(id)` (KiotViet's stable product id; matches `removedIds` if live verification confirms; a later SKU change is harmless); `ma_san_pham = String(masterProductId ?? id)`; SKU `code` used only in the URL template.
- `ten = fullName ?? name`, `ten_san_pham = name`; `gia_ban` = configured pricebook price valid now, else `basePrice` (non-negative integer VND); `ton_kho = con_hang` if Σ(`onHand − reserved`) over selected branches > 0; `url` from template (URL-encoded code); `anh` = first HTTPS image (row quarantined if none); `danh_muc = categoryName`; size/colour from attribute names (diacritic-insensitive via `normalizeSearch`).
- Skip combos (type 1), services (type 3) and non-master units in v1.
- Confirm the meaning of `removedIds`, and what sale, reservation, pricebook and promotion changes do to `modifiedDate`, before relying on either.

## Phase 5 — Commerce (not planned here)

Real-time price/stock validation, cart, orders, checkout, fulfillment. Needs a new ADR for any write-back to retailer platforms. Not in scope for this course project; may be considered for the thesis.

---

## Milestone S — Catalog scaling beyond 10,000 rows

Do **not** block pilot onboarding on this. Pilot scope (decided by nhan, 2026-12-13): **at least one shop per connection method**: `retailer_rest` (adapter), `file_upload` (CSV), `push_api`, `file_feed`, `haravan`. Pilot shops are chosen with ≤ 10,000 variants each, so the pilot does not need S. Start S only when a shop that must be onboarded exceeds 10,000 variants.

- **S-01** Design note (advisor review): align limits that interact today: adapter cursor TTL (5 min), total fetch budget, job lease (10 min) and lease extension, memory per worker × `WORKER_CONCURRENCY`, Push/CSV size limits, platform call limits.
- **S-02** `MAX_SNAPSHOT_ROWS` / `MAX_SNAPSHOT_PAGES` constants; adapter `CATALOG_MAX_ROWS`; batched statements in `activate()` (≤ 500 rows per statement) preserving every ADR 0006 check. **STOP** if a check cannot be preserved.
- **S-03** `scripts/catalog-load.ts`; target: 100,000 rows with 4 concurrent workers, import < 5 min, worker peak RSS < 512 MB. Record numbers.

## Milestone D — Public demo deployment (free hosting)

Starts once Phase 1 is done (redeploy after each later phase). The demo runs with `APP_ENVIRONMENT=demo`; the production gate (P0-12) stays locked.

**Hosting choice (checked 2026-12-13, free tiers change often, re-check before signing up):**

| Option                                                                           | What is free                                                                                                                                                                    | Fit                                                                                                                                                                                                                                                                                                                 |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Recommended: Oracle Cloud Always Free, one Ampere A1 VM**                      | 2 OCPU and 12 GB RAM in total for A1, 200 GB block storage ([Oracle docs](https://docs.oracle.com/en-us/iaas/Content/FreeTier/resourceref.htm))                                 | Runs everything with Docker Compose: Postgres, API, worker, portal, mock retailer, demo shop feeds. Risk: Oracle may reclaim a VM that stays under 20 % CPU, network and memory for 7 days; keep it in use or recreate from the compose file. Sign-up usually asks for a card for verification (not verified here). |
| Fallback: nhan's own PC + the existing tunnel script (`scripts/start-ngrok.bat`) | Free for a demo session                                                                                                                                                         | Zero setup; the demo only works while the PC is on.                                                                                                                                                                                                                                                                 |
| Not recommended for the main database                                            | Render free Postgres expires 30 days after creation; Render free web services sleep after 15 idle minutes ([comparison, Dec 2026](https://flaviocopes.com/hosting-free-tiers/)) | The worker must run continuously, and the database must persist.                                                                                                                                                                                                                                                    |

- **D-01** Before public exposure, set `ALLOW_LOCAL_SOURCES=false` by default. Permit loopback only for private local development. Restrict `TRUSTED_SOURCE_HOSTS` to deployer-managed demo sources. Portal-supplied sources must never gain local or private network access even when a hostname matches a demo service. Test both paths, redirect refusal and tunnel fallback.
- **D-02** VM secrets in `.env` mode 600. Generate the source key on the host and arrange a separate secure recovery copy. Never commit secrets.
- **D-03** Prepare `compose.demo.yaml` and `docs/DEPLOY_DEMO.md` with private service networking, persistent volumes, HTTPS proxy for API and Portal, Auth0 callbacks, scheduled `pg_dump`, one-command redeploy and rollback. Run local checks before public exposure.
- **D-04** Prepare idempotent demo seeds and `docs/DEMO_SCRIPT.md`. Demo v1 covers adapter, CSV and Push API. Demo v2 adds scheduled feed. Demo v3 adds Haravan through nhan’s development store. Seed no live credentials. Repeat the registration → connection → update → review → MCP/UCP search and stale-price checks on each release. Record what ran live.
- **D-05** Restore a demo backup into an isolated database, verify sources remain decryptable with the recovery key, verify isolation and search, and document redeployment. No live calls or writes during restore tests.
- **STOP** before any external deployment. nhan owns cloud sign-up, domain or tunnel, Auth0 setup and deployment. Prepare instructions and local proofs. Record explicit permission and live evidence separately.

## Deferred (do not implement)

schema.org URL revalidation · Google Sheets · outbound sync agent · CSV plus a separate price API for one shop · ShowMeOut-managed retailer databases · in-Portal product editing · MySQL/MariaDB, SQL Server, MongoDB adapters · XLSX upload · email alerts · reference prices in AI output · cross-source identity matching · coverage-confirmed deltas.

## Target decisions (2026-12-13)

1. Target covers phases 0–3 and Demo v1–v3. One shop per method, each ≤ 10,000 variants. Platform webhook conditional on verified support. No Milestone S dependency.
2. Hosting: free only (course project, possible thesis); see milestone D. No KMS.
3. Starting TTLs confirmed: live 15 min / 24 h; manual 15 min / 7 days; refresh 5 min.
4. First platform connector: Haravan, with a Shopify development store as fallback (P3-00). The real KiotViet connector waits for Cao cấp plan access (P4-03). Decided 2026-12-14.
5. No real commercial operation and no Phase 5 in this project; the system is deployed publicly for demos (milestone D).

## Changelog

- **Revision 2.5 (2026-12-14)** — nhan approved guided onboarding: P1-12 to P1-17, P1-18 (approve all products that meet the standard; manual review stays), P1-19 (sidebar before approval) and P2-07 to P2-09 (Vietnamese, then English / Vietnamese and light / dark toggles). Follow-up the same day: go-live is a state per shop, existing shops stay live, and migrations take the next free number.
- **Revision 2.4 (2026-12-14)** — nhan approved replacing KiotViet with Haravan as the first platform connector, because KiotViet's Public API needs the Cao cấp plan. Shopify development store as fallback. Added P3-09 (KiotViet fake server) and P4-03 (real KiotViet connector). Migration 021 adds the Haravan source kind, webhooks move to 022. Phases 0–2 are unchanged.
- **Revision 2.3 (2026-12-13)** — Target scope and staged demos. Added atomic source replacement, source-specific row revision, first activation, recovery, bound CSV confirmation, unknown-time rules, feed trust, reversible KiotViet suspension and pagination safeguards.
- **Revision 2.2 (2026-12-13)** — Course project, free public demo and KiotViet test account. Milestone D supersedes R.
- **Revision 2.1 (2026-12-13):** pilot scope = one shop per connection method (≤ 10,000 variants each); milestone S not required for the pilot.
- **Revision 2 (2026-12-13):** applied review feedback. CSV requires a declared export time (no default) and revision = export time; partial vs full import with diff preview and confirm; default refresh 5 min (≤ TTL ÷ 2); KiotViet full refresh per cycle, run revision per row, id-based identity; jobs bound to source + config version, per-source revision, controlled source switch; staged snapshots ordered per source with recorded outcomes and separate dedupe; per-family descriptive TTL (manual 7 days); reference price replaced by "Xem giá tại cửa hàng"; scheduled feed (P2-01); onboarding wizard + assisted onboarding; basic health in Phase 0; scaling moved to milestone S; production gate stays locked until milestone R.
- **Revision 1 (2026-12-13):** first version.
