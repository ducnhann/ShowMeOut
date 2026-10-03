# Guest implementation evidence — 2026-10-03

The synthetic UCP and MCP guest routes are implemented and locally testable. D remains incomplete pending the live browser/Claude journey and applicable deployment/provider gates. The earlier [release evidence](history/RELEASE_EVIDENCE_2026-10-03.md) and its hashes describe the account-bound milestone; they have been preserved.

## What changed

- Forced-RLS guest sessions, independent PostgreSQL admission buckets, bounded retained records and dispatch leases reuse the existing operation/grant/resource ledger. Every public guest read/write checks a private capability and session lifetime; revocation and the existing cart/checkout switches still apply.
- UCP bootstrap/session proof lives in the transport outside the locked commerce payloads. The independent browser uses a Secure/HttpOnly cookie, durable request journaling, restart-safe hashed guest metadata and retained-cookie backup/restore. Protocol inspectors redact guest proofs and continuation secrets.
- MCP adds anonymous session issuance and requires `shoppingSession` in commerce tools. Stable preparation `operationId` supports lost-response replay. Official SDK acceptance passes without a buyer login or role, with separate protocol ownership.
- The synthetic retailer supports late account identification or validated recipient name/phone/address, atomically binds and redeems the continuation on POST, then requires review before exactly-once order confirmation. Middleware outcomes contain no buyer information.
- API/browser/retailer process bounds reject work before pool queuing; shared API and hosted-retailer budgets survive multiple instances. Operator aggregate shopping status is authenticated. Startup no longer requires a UCP Auth0 buyer client or seeded buyer, while admin configuration remains required.

## Verification

| Check | Result | Boundary |
|---|---|---|
| `pnpm check` | Passed | Final TypeScript source |
| `pnpm test` | 65 passed; 0 failures/skips | Real isolated PostgreSQL, HTTP and official MCP SDK; guest acceptance, previous regressions, shutdown and restore |
| `pnpm contracts:check` | Passed | Original pinned UCP bundle, projections and response fixtures; no schema re-lock |
| `pnpm demo` | Passed | Existing synthetic JWT/catalog SDK demo, normal teardown |
| `pnpm release:verify` | Passed | Cold restore now includes a real guest session and uncertain guest UCP journal; both switches off, zero redispatch |
| Guest saturation | Passed | Mint/write/shared hosted quotas, spoofed forwarded IP, session expiry, dispatch saturation, retained session/intent/bucket caps and cross-scope RLS |
| Guest privacy/identity | Passed | Missing/foreign/protocol-mismatched proof, required shipping fields/CSRF, preview does not redeem, one-use binding, separate retailer account and minimal outcomes |
| Guest restart/journal | Passed | Client/API restart, network loss after retailer commit, retained-cookie SQLite backup restore, no raw cookie in SQLite |

The ten-minute [guest load result](evidence/2026-10-03-guest-load.json) declares ten paced shoppers, one API/worker/retailer, 30 products/60 variants, actual loopback HTTP and retailer hosted-handler injection. It completed **710 middleware requests, 100 journeys, 100 orders and zero errors**, with two catalog imports. Catalog p95 was **6.66 ms**; guest status polling p95 **55.41 ms**. Hosted injection excludes real browser/TLS latency and this workload is not a DDoS measurement.

Cart expiry/capacity and migration hardening followed the start of that long run. A subsequent [60-second smoke](evidence/2026-10-03-guest-final-smoke.json) completed 80 requests, 10 journeys, 10 orders and zero errors on the hardened path; catalog p95 9.07 ms, polling p95 68.66 ms. The final operator-challenge fix was then covered by the full 65-test regression. These measurements are local working-tree evidence, not an immutable deployed release. [Guest source hashes](evidence/2026-10-03-guest-source-hashes.json) identify the final code snapshot separately from the historical hashes.

## Work needing setup or human verification

Follow [GUEST_SHOPPING_TEST.md](GUEST_SHOPPING_TEST.md) for private flags/origins, startup order, migrations and the UCP browser/Claude checks. Confirm keyboard/mobile behavior, real cookies/navigation, live guest checkout and reconnect/recovery. Provision edge DDoS/WAF/ingress for all public origins and monitoring, tune shared-proxy quotas and configure conditional challenges if needed. Continuous operation beyond the deliberately retained-history caps needs audited archive/retention and reconciliation; uncertain evidence is never automatically deleted. Real retailer OAuth/third-party identity, shipping/payment requirements and cost-bearing actions need their real contracts/adapters.

No `.env`, external identity accounts or tunnels were changed. No approval request remains pending. Historical plan-hash provenance and immutable release/remote CI remain open from the preceding phase.
