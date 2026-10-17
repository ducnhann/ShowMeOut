# CI1 coder — drain PostgreSQL client shutdown

2026-10-17, Asia/Bangkok. **Local correction/reproduction/checks PASS; independent QC and actual corrected Ubuntu Check pending.** The Linux CI issue is not declared closed.

- Base: `65fc055aad40a4f6f4e36e6920e641e042026ef7`.
- Source/regression/diagnostic: **`1d1e9f22178c80981ab96a6cf4645b9f47c24df8`**.
- Final report/evidence child SHA supplied in native QC/Jarvis packet; cannot embed this file's own hash.
- Imported only `df2c401:docs/jarvis/ac/CI1.md`. Same coder branch/worktree; no primary-master move or QC-branch import. Unrelated primary README, DELIVERY and untracked architecture files were not touched/imported/staged.

## Failure and confirmed owner

Read the complete [failed Check job](https://github.com/ducnhann/ShowMeOut/actions/runs/38865360621/job/116856816347) using `gh api repos/ducnhann/ShowMeOut/actions/jobs/116856816347/logs`. Ubuntu24.04/Node22.23.3 produced six `uncaughtException` failures, all **terminating connection due to administrator command**. Install/check/contracts passed; remote audit was skipped after the test failure. Prior Windows184 PASS was not Linux proof.

Actual installed versions: pg8.23.0, pg-pool3.14.0, embedded-postgres17.10.0-beta.17. `pg-pool/index.js:_remove` removes a client from its bookkeeping before the asynchronous client close callback. `_pulseQueue` resolves `pool.end()` when that bookkeeping list is empty. The client may still have a live socket. `pg/lib/client.js` emits its public `end` event only after the connection ends; a backend error message without an active query still becomes a client error. The idle listener then emits a pool error, even in this closing window.

The fixtures already close servers/release borrowed clients and await their pool ends before stopping the cluster. The broken assumption was that **awaiting that pool end drained the actual connections**. Linux embedded-postgres immediately signals its child with SIGINT (fast shutdown); the server can send57P01 while those idle client sockets are still closing, causing the uncaught pool error. Our existing Windows override instead invokes/awaits `pg_ctl stop -m fast`; the process-launch/roundtrip provides further scheduling time and the observed original Windows runs masked the window. That timing is not a correctness guarantee. No missing embedded-postgres internal client or unawaited commerce operation was needed to reproduce it. Raw log stacks do not identify a unique backend/pool ID for each remote failure; the demonstrated common closing contract explains the exposed pools, not an invented exact remote PID.

| Original failing case | Owned connection/cleanup path |
|---|---|
| checkout-policy:111 | Borrowed retailer lock client is rolled back/released, then shared portal fixture closes servers, reader/admin/middleware/retailer pools and finally PostgreSQL. |
| retailer-metrics:34 | `portalFixture` middleware/admin/catalog-reader pools; scoped queries complete, then the same fixture cleanup. |
| retailer-portal:55 | Each real preview/import fixture iteration closes HTTP services and reader/admin/middleware pools before its cluster. |
| retailer-portal:117 | Real adapter/API/worker fixture uses the same owner/cleanup; completed import/assertions precede shutdown. |
| retailer:78 | Lock barriers are released and mock HTTP server closed; middleware/retailer pools end, then cluster stop. |
| ucp-commerce:95 | All ten nested cases passed; API/retailer/journal close, middleware/retailer pools end, cluster stops. The middle API/pool restart also uses the same factory. |

Graph lookup located localPostgres; exact source traced database/migrate, all creation/end callers, portal/QF fixtures, direct test fixtures, restart and release restore paths. Original diagnostic preload observed public connect/client-end events without error suppression: **80 of85** underlying pool-end returns across the affected run still had client-end events outstanding, up to4. That original Windows run passed31 tests, exposing why Windows green did not exclude this race. Source inspection also found migration pools used the same raw pg end contract. The standalone retailer-adapter CLI owns an external DB and never stops this embedded cluster; its independent bounds/config were left unchanged.

## Before/after proof and correction

Before editing production code, `tests/db.test.ts` failed original promise/callback/borrowed-client drain assertions deterministically using real connections and public `end` events, without sleeps or timing retries. RED:5 total,1 PASS (unexpected57P01 propagation),4 FAIL including the failed parent. [RED](../../../output/ci1/red.txt).

[Event-driven wire diagnostic](../../../output/ci1/lifecycle.ts) extracts the original factory from exact65fc055 into ignored cache, then compares original and corrected factories against owned real PostgreSQL. A transparent TCP barrier holds Terminate/FIN after a completed query. An administrator terminates that backend while the transport is held, reproducing the actual57P01 pool-error path. No wire payload/configuration is logged. Original pool end has **already returned**; corrected end is **still pending**. Both continue to emit the unexpected error when the diagnostic deliberately kills the backend. Client end is separately awaited before fixture cleanup. [Safe before/after output](../../../output/ci1/lifecycle.txt). Early diagnostic cleanup initially assumed original end also meant client closed; the final diagnostic explicitly awaits that independent event. No product fix was changed to accommodate it.

`apps/api/db.ts:database` now tracks each connected client's end promise until that public event occurs. Its existing `end` method waits for both pg-pool bookkeeping and these actual client ends, preserving promise and callback APIs, borrowed-client release and repeated-end errors. Completed promises leave the set. No pool/global error handler was added; unexpected failures remain visible. No library internals are accessed by the correction.

`scripts/migrate.ts` reuses this existing owning factory for its admin/per-database pools, including migration-error cleanup. SQL/roles/migration order are unchanged; migration connections inherit the factory's existing max6/5s connection/10s idle bounds. Existing fixture callers already await end and need no duplicated teardown patches. `scripts/local-postgres.ts`, platform stop implementations, commerce/security logic, dependencies and CI configuration remain unchanged. No sleeps/retries/suite serialization/skips or weakened assertions.

## Fresh verification

Local Windows x64/Node22.14.0/pnpm11.19.0. Only Docker Desktop's internal WSL distribution was registered and its Linux engine pipe was unavailable; no usable local Linux runner was available. No service/distribution/container was started or installed.

| Command | Result |
|---|---|
| `pnpm exec tsx --test tests/db.test.ts tests/checkout-policy.test.ts tests/retailer-metrics.test.ts tests/retailer-portal.test.ts tests/retailer.test.ts tests/ucp-commerce.test.ts` | **37 PASS**,0 failed/cancelled/skipped; includes all six originally failing cases across five original files plus the regression file. [Log](../../../output/ci1/affected.txt). |
| `pnpm install --frozen-lockfile` | exit0; already current,285ms/cache. [Log](../../../output/ci1/install.txt). |
| `pnpm check` | exit0. [Log](../../../output/ci1/check.txt). |
| `pnpm contracts:check` | exit0; locked artifacts/projections pass. [Log](../../../output/ci1/contracts.txt). |
| `pnpm test` | **190 PASS**,0 failed/cancelled/skipped/todo;123 top-level tests,42488.2285ms. [Log](../../../output/ci1/full.txt). |
| `pnpm audit --prod --audit-level high` | exit0, No known vulnerabilities found; registry snapshot at run time. [Log](../../../output/ci1/audit.txt). |
| `pnpm exec tsx output/ci1/lifecycle.ts` | exit0 at committed source1d1e9f2; original premature-return true/corrected false,57P01 observable in both, clean owned-client/fixture cleanup. |

Regression additionally verifies empty-pool/repeated-end errors for both APIs. Full suite preserves unchanged security/commerce/recovery assertions. The tracked wire-measurement artifact was byte-saved/restored around affected/full runs. [Bounded evidence summary](../../../output/ci1/evidence.json). No paid-provider/browser/Auth0/deployment/production migration was run. No package/lock/protocol/migration SQL drift. Only lifecycle owner, migration factory reuse, regression, imported AC and bounded proof/report changed. Whitespace and configured-key scans pass; no credential/connection/header/session/wire bodies in evidence.

## AC / next owner

- CI1-01: PASS for observed common owner, original failing order, real57P01 path and corrected ordering; actual Ubuntu repetition remains pending, explicitly distinct from Windows proof.
- CI1-02: PASS locally: actual clients drain before end returns; unexpected pool/repeated-end errors remain observable; no suppression/workaround/leaks observed in regressions/full suite.
- CI1-03: PASS locally: affected37/full190 and all five CI-equivalent commands pass.
- CI1-04: **PENDING independent QC and actual Ubuntu GitHub Check at corrected SHA.** Windows proof does not close Linux CI.
- CI1-05: PASS: bounded scope, exact provenance, no primary human-file changes, secret/config/provider/dependency drift or publication.

QC independently inspect owner/callers and run the event-order regression, diagnostic, affected/full/five checks on the immutable source; report `CI1-qc.md` in the existing separate worktree. Jarvis then coordinates reviewed integration and separately authorized publication/Ubuntu Check. Primary master, remote refs/protection, push/PR and deployment were not changed here.
