# R3 coder — retailer checkout policy and storefront login

2026-10-15, Asia/Bangkok. Review-ready; local deterministic checks PASS, independent QC pending. Real Auth0 smoke remains separately external BLOCKED. No R4.

- Accepted base: `cb72eb0bf5d3fc391d59e126ffcdb03e364a62a2`.
- Source/tests/docs/evidence: `2af8d6b32ae4a4a8e73644bafb056a0fde37254c`.
- Final/report SHA: report-only child supplied in final/native review packet.
- Branch `codex/r3-retailer-checkout`, same managed coder worktree; no other worktree/agent. No primary board/QC commits imported.
- Inputs: TaskR3 in retailer-controls plan, MVP spec, `docs/jarvis/ac/R3.md` and immutable review workflow.
- Windows; Node22.14.0/pnpm11.19.0; actual disposable PostgreSQL17/HTTP; installed Edge with owned local HTTPS proxies. No dependency/provider/payment/deployment change.

## Result and authority

The retailer persists a singleton versioned checkout policy and exposes authenticated GET/PUT `/commerce/checkout-policy`. The operator portal uses fixed middleware GET/PUT `/admin/checkout-policy`, existing trusted subject binding and catalog read/write scopes, then fixed private retailer HTTP. CAS expectedRevision rejects stale saves. The portal shows revision, identity mode and five fixed off/optional/required selectors; response loss/conflict asks for reload without claiming success. Catalog-only deployments with no complete retailer pair show not configured.

Defaults retain guest name/phone/address requirements, email/note off. Shared fixed validation enforces trimmed name2–100, existing phone regex7–20, address5–300, valid email≤254 and note≤500. Optional blanks omit; required blanks and submitted off/unknown fields fail. Recipient facts stay per checkout at the retailer, not in middleware/model/policy payloads. Account login does not supply missing recipient facts. Existing retailer credential verification remains authoritative; a separate is_guest flag prevents guest identity from being treated as storefront authentication.

Hosted authorization/review/recipient/confirmation transactions take a shared policy-row lock before the exclusive checkout lock; policy writes take exclusive policy lock. The session and CSRF are re-read after the checkout lock. Review records both policy and checkout revisions. Confirmation rechecks identity, information, revision, expiry, price and stock before one unpaid synthetic order. This closes the old-session and policy races rather than merely hiding guest UI.

Owned already-redeemed checkouts recover through GET/POST `/checkout/:id/requirements` and POST `/checkout/:id/login`. GET issues a fresh form CSRF; both writes verify session+CSRF under lock. Guest→existing-account login retains the checkout ID, revokes all superseded sessions and requires fresh review; newly required facts still must be supplied. No redeemed continuation is reused. Completed orders cannot be rebound; reads and confirmation replay retain the original order across policy changes. HTML errors offer the owned requirements/login path, with no private continuation echoed.

Retailer-only migration `005-retailer-checkout-policy.sql` is added to the retailer runner list, persists saved policy on rerun, marks legacy guests and backfills legacy recipient data once. Middleware005/006 and frozen UCP artifacts remain intact. Existing account fixtures now explicitly supply required recipient facts through the real hosted route rather than assuming login supplies them. Commerce DTO whitelist did not need changing: it continues excluding buyer/recipient values.

## Acceptance mapping

| AC | Coder verdict / evidence |
|---|---|
| R3-01 | PASS: actual retailer DB/HTTP policy default/persistence/CAS; portal save→API→retailer HTTP and reload. Migration applied twice without resetting revision2. Defaults require guest name/phone/address. |
| R3-02 | PASS: all five fields×off/optional/required validator matrix; lower/upper invalid bounds, valid maxima including254-character email/500note, unknown field rejection. Browser required-email and optional/off affordances, real receipt/recovery validation. |
| R3-03 | PASS: guest supplies required fields, authenticated account with no checkout recipient facts goes to requirements before review. Real required-email receipt/recovery rejects omitted/invalid values. API policy and actual middleware-visible retailer checkout JSON exclude recipient/account values. |
| R3-04 | PASS: storefront-only mode removes guest form and server rejects crafted guest entry403 and already-issued guest confirm403; zero orders. Existing guest UCP/MCP browsing/shopping regressions pass unchanged. |
| R3-05 | PASS: actual retailer credential verification, wrong credential denial and fresh explicit review; no platform identity credential path. Browser mandatory account flow collects recipient facts after auth before confirmation. Seven final browser orders all explicitly confirmed/unpaid. |
| R3-06 | PASS: changed policy after review409, new required information/review, then login-required guest403 and owned recovery. Actual lock-queue test places policy HTTP writer ahead of confirm; old guest denied403/orders0. Completed order row unchanged/readable and repeat confirm returns original order after another policy change. |
| R3-07 | PASS: preauth/session CSRF, invalid/redeemed continuation, expiry, stock/price, checkout revision and concurrent one-order regressions. Fresh session/CSRF is re-read under lock. Frozen artifacts/locked projections check passes. |
| R3-08 | PASS: wrong retailer bearer401, wrong storefront credentials403, valid signed foreign/read-only operator JWTs denied policy writes403, stale policy409, forged CSRF403, unknown form fields400. Note script input escaped in actual review; no script execution. Synthetic order/payment language preserved. |
| R3-09 | PASS: actual Edge operator policy controls at320/768/1440 and buyer journeys at320: default guest, required email, optional email/note, off fields, storefront-only account plus recipient collection, policy changed between review/confirm. Redacted screenshots/notes under output/playwright/r3. |
| R3-10 | PASS: already-redeemed same checkout receives new required email and guest→existing-account login, keeps ID, revokes old sessions and requires fresh review. Actual queued login ahead of stale confirm returns old-session401/orders0. Browser demonstrates same-ID recovery without continuation and independently probes stale session401 before final confirm. |

## Executed verification

- `pnpm exec tsx --test tests/checkout-policy.test.ts tests/guest-shopping.test.ts tests/ucp-commerce.test.ts tests/retailer.test.ts tests/retailer-portal.test.ts` → exit0, **39passed,0failed/skipped**,18top-level; final `output/r3/focused.txt`.
- `pnpm exec tsx --test --test-concurrency=1 tests/*.test.ts` → exit0, **143passed,0failed/skipped**,97top-level; `output/r3/all-tests.txt`. Broad run justified by shared session/confirmation, HTTP method and migration impact.
- `pnpm check` → exit0; `output/r3/typecheck.txt`.
- `pnpm contracts:check` → exit0; frozen hashes/fixtures/composition/inventory/projections pass, `output/r3/contracts.txt`.
- `pnpm exec tsx output/r3/browser-check.ts` → exit0; final corrected authenticated-policy screenshots plus all seven real policy/recovery journeys, `output/r3/browser.txt`, `output/playwright/r3/notes.json` and PNGs.
- `git diff --check` / staged `git diff --cached --check` → exit0, Windows conversion warnings only.

Observed TDD reds before product implementation: policy route404 rather than200; existing guest session placed an order303 after mandatory policy rather than403. Those were tool results, not fabricated retained stdout. Committed regressions pass. Concurrency tests use real PostgreSQL wait queues: a queued authenticated policy writer wins before stale confirm (403/orders0), and account login wins before old guest confirm (401/orders0). No quota/timeout was raised. Existing shopper/retailer/restore/auth/log privacy tests pass in the broad suite.

Browser uses a labelled synthetic operator login seam with actual signed local API JWT, existing retailer credential authentication, real HTTP portal/API/retailer and PostgreSQL behind two owned HTTPS proxies. Recipient inputs/summaries and order reference are redacted only for screenshot capture; real values and escaping are asserted in memory. No unredacted HTML, private continuation URLs, credentials or buyer values exported. Visual inspection included corrected mobile Checkout controls and same-checkout login/error recovery. All generated services stopped; private session/DB/TLS files excluded.

## Limits and next gate

Real Auth0 login/callback/logout remains **external BLOCKED**, with no configured portal confidential client/HTTPS deployment available. Synthetic operator evidence does not claim live tenant authentication or deployment. Browser reproduction uses this host's bundled Playwright/Edge and owned ignored `.cache/a2/browser.key`/`.pem`; other hosts provide their own TLS fixture. The loopback BFF bridge preserves the production-equivalent JSON byte cap; it does not establish production HTTPS/DNS transport.

The native account authentication is the existing synthetic retailer mechanism; no new identity/payment provider or charges. Recipient data remains retailer-local, including legacy data retained there. Policy changes affect pending confirmation, not completed orders. Existing private journal/expiry/source limits remain in force. No R4 channel/metrics/middleware007 work, push, merge or deployment.

Codebase Memory graph was used for hosted ownership; direct source/caller inventory and runtime checks qualified old/non-exhaustive graph leads. No project/repository reconfiguration or completeness claim. Caveman stayed optional output reduction. Independent QC must inspect/run the immutable source against the accepted base; Jarvis alone advances the next task.
