# R1 coder — PostgreSQL catalog adapter and immutable v2 mapping

2026-10-14, Asia/Bangkok. Review-ready; coder PASS for R1-01…10, independent QC pending. No R2.

- Accepted base: `8baccedd5f44bba7e0bfaa259584004f41b51c0b`.
- Implementation/tests/docs/evidence: `e8caa1299d6fc385fcb94fcfe9fe35fc214db97d`.
- Final/report SHA: report-only child, supplied in final/native review packet.
- Inputs: retailer-onboarding plan TaskR1, MVP spec, `docs/jarvis/ac/R1.md`; workflow clarification read from `5ebfd5d:docs/jarvis/WORKFLOW.md`. No primary board or QC commits imported.
- Environment: existing managed Windows coder worktree; Node22.14.0/pnpm11.19.0; actual isolated PostgreSQL17 fixtures and local HTTP services. No new dependency/engine/migration; existing006 remains required.

## Result and scope

Retailer-owned adapter exposes authenticated `/catalog/snapshot` using existing SourcePageSchema. Allowlisted views/columns, SELECT-only role checks and REPEATABLE READ READ ONLY materialization protect source data. A publisher-owned singleton revision view is read atomically with catalog rows; it supports newer empty snapshots/deletion and rejects invalid/future revisions. The publisher must advance that global revision in the same transaction as catalog changes. Limits:100 rows/page,10000 rows/snapshot, five-minute expiry/four retained-or-pending sessions, random fixed-page cursors,8192bytes/row checked before DB transfer,8MiB materialization and bounded SQL/connection work. No source SQL/config from request bodies.

V2 flat-key mappings normalize through existing source/VND/HTTPS validators. Preview and activation use the same definition/identifier validator; activation loads immutable approval before dedup/quarantine. V2 definition participates in import identity, while v1 defaults/content hashes remain compatible. PostgreSQL numeric/bigint text is preserved exactly. Catalog HTTP source pair is separate from commerce pair, with legacy fallback. Protected capabilities say catalog_only without configured commerce; configured commerce still validates every mutation. DB configuration uses a separate retailer-only env file; middleware sees HTTP origin/token only.

Changed areas: new `apps/retailer-adapter/{catalog,server,main}.ts` and its placeholder-only env example; contracts catalog schema/mapper; API catalog/preview/capabilities/config; worker config; local runner source/mapping selection; launch script/env/retailer contract; catalog tests/new adapter tests/shared fixture; `output/r1` evidence. The demo's hardcoded v1 table is relabeled a reference rather than falsely claiming current approval. API main line endings normalized for clean diff checks. Existing jobs signature and integration/retailer tests needed no code change; their real regressions were executed.

## Acceptance

| AC | Coder verdict and evidence |
|---|---|
| R1-01 | PASS: real SELECT-only PostgreSQL view→authenticated snapshot HTTP→protected preview/approval/import→canonical catalog; separate actual retailer HTTP cart accepts matching native IDs. |
| R1-02 | PASS: retailer-only env/view/DB role; strict request and identifier allowlists; private DB field excluded from projection; capabilities omit password/token. CLI credential-error regression passes. |
| R1-03 | PASS: v1/v2 facts match; immutable mapping UPDATE denied; v1→v2 and repeated imports preserve canonical IDs; changed definition with identical facts conflicts at unchanged revision; padded identity uses shared validation. |
| R1-04 | PASS: VND/whole safe price/availability/IDs/HTTPS validate. Fraction/grouping/exponent/unsafe values rejected; exact SQL NUMERIC fractional text survives transport and is quarantined, never rounded. |
| R1-05 | PASS: concurrent edit keeps original ID/revision/count/pages; exact10000 rows finish100 pages;10001/oversized rows reject; concurrent fifth session503; forged/expired cursor400; five-minute clock boundary tested. |
| R1-06 | PASS: absent/wrong bearer401; reader cannot UPDATE/INSERT source; writable/superuser pool rejected. Existing source DNS/private-address/redirect/payload defenses remain unchanged and required regressions pass. |
| R1-07 | PASS: incomplete/duplicate/inconsistent imports retain working catalog; invalid recognizable rows quarantine under approved source identity; invalid singleton/future publication revisions fail closed. |
| R1-08 | PASS: repeat full import preserves IDs; newer empty snapshot safely removes absent catalog; normal migration/bootstrap/v1/expanded fixtures and import guarantees pass. |
| R1-09 | PASS: PostgreSQL-only setup/grants, separate env/loopback3102/HTTPS-proxy launch and exact v2 definition documented with placeholders; lock/dependencies unchanged. |
| R1-10 | PASS: exact snapshot path, complete dedicated source pair/legacy fallback; distinct catalog/commerce credentials verified. Imported unsupported ID yields confirmed409 variant_not_found and no extra cart. |

## Executed checks and evidence

- `pnpm exec tsx --test tests/retailer-adapter.test.ts tests/catalog.test.ts tests/integration.test.ts tests/retailer.test.ts`: **exit0,29pass/0fail/cancelled/skipped/todo**,16354.8766ms. Exact output: `output/r1/focused.txt`.
- `pnpm check`: exit0. `pnpm contracts:check`: exit0 (locked hashes/fixtures/composition/inventory/projections). `git diff --check` and staged diff check: exit0; ordinary LF/CRLF notices only.
- Observed RED→GREEN: v2 schema unsupported; approved activation quarantined valid English rows; source-selection helper absent; adapter module absent on actual DB role fixture; preview/activation padded-ID inconsistency. Exact SQL numeric transport was corrected after an observed numeric/text mismatch. Final real-service checks include all corrections.
- Sanitized runtime HTTP/DB configurations and assertion results: `output/r1/services.json`; reproduction: README and committed tests. Credentials/connection strings/proof headers/buyer data are omitted. Test services close only their own instances/generated directories. R1 has no browser acceptance row; no portal/browser success claimed.

## Evidence limits and remaining gates

Codebase Memory graph-first found existing map/preview/activation/approval/import/source callers. Repository/project unchanged; generation2026-10-14T14:28:19Z. Changed existing paths report metadata_changed; new adapter/test paths not_tracked, so no indexed coverage claim. Exact diagnostics retained in `output/r1/graph-coverage.json`; direct source/Git/tests take precedence. Caveman source/TAP compression failed closed (ratio0/no recovery handle); nothing was discarded. Uniform path summaries were encoded losslessly as TOON (1037→690bytes), with full originals retained.

Ruling: keep inline existing worktree/Windows workflow and independent QC; no additional agent/worktree. Use explicit singleton publisher revision to handle full/empty catalogs correctly, and separate adapter env to keep DB credentials retailer-side. New integration is in the focused adapter test instead of enlarging the existing fixture. No deferred minor or local blocker. Full suite was not broadened beyond required real integration regressions; live retailer deployment/HTTPS proxy/credentials remain untested external gates. Reference capacity is per adapter process; restart invalidates cursors and requires whole-snapshot retry. No deployment, push, merge, new provider or R2 work.
