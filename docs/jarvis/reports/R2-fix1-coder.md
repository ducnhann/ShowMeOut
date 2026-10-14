# R2-fix1 coder — bounded source preview

2026-10-15, Asia/Bangkok. Review-ready; local correction checks PASS, independent QC pending. Real Auth0 smoke remains separately external BLOCKED. No R3.

- Base/final R2: `089ed29a46466d3a67ef306b574c155c17762bf2`.
- Correction source/tests/evidence: `3aef750f39632eb945d47a0c53fa16442aedf72e`.
- Final/report SHA: report-only child supplied in final/native review packet.
- Reviewed failure: `eed5920f104ed11bcb166163b24a3335dd9c8f89:docs/jarvis/reports/R2-qc.md` and retained preview-budget harness.
- Authoritative correction AC imported alone from `bc0bf52:docs/jarvis/ac/R2-fix1.md`. Parent R2 plan/spec/AC retained; no QC/board commits imported.
- Same Windows coder worktree/branch `codex/r2-retailer-portal`; Node22.14.0/pnpm11.19.0, isolated PostgreSQL17, actual HTTP services and installed Edge behind owned local HTTPS proxy. No new dependency/migration/provider/worktree/agent.

## Verified failure and correction

Before editing product source, executed QC's exact retained harness on the base. Actual API returned200 and100 valid rows serialized to **388025 bytes**; portal returned **502** at its production-equivalent **262144-byte ceiling**. Original failure/HTML/notes/harness are preserved in `output/r2-fix1/original-failure/`. The larger-budget302 is only that original diagnostic, never correction evidence. The new actual-wire regression was also watched fail at388025 bytes before the product change.

The sole product change is at `/admin/source/preview` in `apps/api/retailer-admin.ts`: call the existing full validator/mapper, then project valid items to `title`, `variantId`, `priceMinor`, `currency`, `availability`. Null invalid items/issues,100-row sample and total/revision/sampled metadata stay intact. The portal already consumes exactly these fields. Caller/source inventory confirms unrelated `/admin/mappings/preview`, shared `preview()`, source safeguards, canonical worker/import data, portal decoder/cap and auth/subject/CSRF/Origin code are unchanged.

The portal test fixture now bridges through native HTTP, with per-response byte counting and JSON.parse matching the production decoder semantics, rejecting redirects/nonJSON responses, using its timeout and unchanged262144-byte cap. It no longer returns decoded API-object stubs. This is an explicitly labelled loopback bridge, not a production HTTPS/DNS test. The new regression reaches the portal itself through actual HTTP; browser uses the real owned HTTPS proxy. Both use signed local API JWT validation, actual SELECT-only DB adapter/API/worker/PostgreSQL and synthetic login absent production main.

## Acceptance

| AC | Coder verdict / evidence |
|---|---|
| R2-F1-01 | PASS reproduction: exact retained QC wire probe on unchanged base, exit1; API200/100 valid/388025bytes, portal502. Retained original failure and new red regression. |
| R2-F1-02 | PASS: corrected QC response **13546bytes**, all100 valid projected rows, exact metadata/five keys. Maximum fixture **204764bytes**: title200 and variant120 characters each serialize at six bytes per character (JSON strings1202/722bytes including quotes), all100 variant IDs unique; safe whole price/revision maxima and2048-character URLs. Both below unchanged262144 cap. Actual unsafe HTTP product URL still gives null item/invalid_source_item before projection; invalid-price semantics retained. |
| R2-F1-03 | PASS: real portal/API/adapter HTTP + PostgreSQL preview→explicit immutable approval→pending enqueue→actual worker→succeeded/100accepted/0quarantined for both fixtures. API and BFF measured wire bytes match. All nine canonical facts including exact full product/image URLs deep-equal retailer source rows. Separate full mapping-preview interface still returns complete URLs and rejects unsafe URL. |
| R2-F1-04 | PASS: actual Edge Tab/Home/ArrowDown/type/Enter large100-row onboarding at320/768/1440; incorrect price mapping gives100invalid rows/disabled approval, correction gives100valid, then explicit approval/pending/worker-confirmed success/reload. Escaped script product text, no script execution, document overflow or private browser storage/credential exposure. All four pages captured; readable mobile preview/desktop completion viewport excerpts visually inspected. |
| R2-F1-05 | PASS: required focused suite29passed/0failed/skipped; TypeScript/contracts/diff checks exit0. Fresh subject/scope/CSRF/Origin/shopper regressions included. No shared production helper changed; full135 was not repeated and belongs to original R2 SHA. |
| R2-F1-06 | PASS coder report/immutable handoff ready. QC must independently reproduce/review/run its own correction checks; QC acceptance pending. Live Auth0 remains external BLOCKED. |

## Exact final checks

- Base reproduction: `pnpm exec tsx .cache/r2-qc/preview-budget.ts` → expected exit1 / portal502; original harness retained as `output/r2-fix1/original-failure/harness.txt` and original result in `probe/notes.json`.
- Red: `pnpm exec tsx --test --test-name-pattern='wire-bounded' tests/retailer-portal.test.ts` → expected exit1 on388025>262144; `output/r2-fix1/regression-red.txt`. Initial green same command exit0; final maximum/complete-facts checks are authoritative in focused results.
- `pnpm exec tsx --test tests/retailer-portal.test.ts tests/auth.test.ts tests/ucp-browser-session.test.ts tests/server.test.ts tests/integration.test.ts` → exit0, **29passed, 0failed/skipped**,13top-level; `output/r2-fix1/focused.txt` and `wire-measurements.json`.
- `pnpm check` → exit0; `output/r2-fix1/typecheck.txt`.
- `pnpm contracts:check` → exit0; `output/r2-fix1/contracts.txt`.
- `pnpm exec tsx output/r2-fix1/browser-check.ts` → exit0,320/768/1440 allpassed; `output/r2-fix1/browser.txt`, `output/playwright/r2-fix1/notes.json` and PNGs. Valid browser preview13546bytes, invalid100-row preview4449bytes at unchanged cap. Screenshots/notes are final corrective-run captures.
- `git diff --check`, `git diff --cached --check` → exit0; Windows conversion warnings only.

Owned generated test instances stopped after each run; private TLS/session/DB material excluded. Reproduction requires permitted loopback services. Browser harness uses this host's bundled Playwright/Edge and ignored `.cache/a2/browser.key`/`.pem`, documented in evidence README; another host must provide its own test TLS files. Fixture clock advancement for adapter expiry remains the existing labelled test behavior, with no production quota/limit change.

## Remaining gates

No local `.env`/portal confidential client or HTTPS/Auth0 deployment is available, so **real Auth0 login/callback/logout stays external BLOCKED**. Local bridge/synthetic-login evidence does not establish live authentication or deployment. No push, merge, deployment or R3.

The prior full135 evidence belongs to original R2. Per correction scope, no full rerun: only this HTTP response boundary changed in production, and required focused tests exercise its consumers and preserved shared boundaries. The sample remains100 rows of a complete snapshot; worker re-reads/validates full canonical data independently. Existing source-cache/private-journal bounds remain unchanged.

Codebase Memory remained on the existing project; graph located shared preview ownership, with direct source/literal caller inspection covering the source-preview endpoint and test transport. No graph completeness/freshness claim, repository reconfiguration or extra delegation. Caveman remains optional output reduction only. Jarvis owns advancement after independent QC.
