# ShowMeOut handoff — 2026-09-27

Current handoff as of 2026-10-03: guest shopping is implemented for both UCP and MCP, preserving durable recovery and retailer confirmation. Read the final implemented-guest section, `docs/GUEST_SHOPPING_TEST.md` and `docs/GUEST_RELEASE_EVIDENCE.md`. All 66 tests pass; the guest ten-minute run produced 100 orders with zero errors. The next gate needs the user’s actual HTTPS browser/Claude testing and deployment setup. D remains incomplete. Older account-bound sections below are historical. `SAVE10` is accepted; `SALE10` is rejected.

## Latest verified state

The public UCP browser client and local model-driven agent now work end to end against the seeded read-only catalog. On 2026-09-27, the agent returned `Áo thun xanh`, 150,000 VND after a successful UCP search using `gemini-3.1-flash-lite` and the query `Find áo thun xanh and tell me its price`.

The default `gemini-3.5-flash` currently returns HTTP 503 when the provider reports high demand. This is an upstream capacity issue; use the fallback documented in [UCP client setup](docs/UCP_CLIENT_SETUP.md). No secrets were written to the repository.

## Current state

The first local catalog slice is implemented and verified. Its flow is:

`synthetic retailer HTTP → approved fixed mapping → PostgreSQL snapshot import → authenticated MCP catalog tools`

Implemented components are in `apps/`, `migrations/`, `packages/contracts/`, `scripts/`, and `tests/`. The source production plan is unchanged; revision 3 SHA-256 is `FBBCF5F310147443A589A7D73C92DCEB1D66C316BC80EF4E78B6BC46F86F9E93`.

Evidence and limitations are maintained in `docs/IMPLEMENTATION_STATUS.md`. Read that, `README.md`, and `docs/AUTH0_SETUP.md` before extending the project.

## Verified locally

On 2026-09-18, these passed on the current working tree:

```powershell
pnpm check
pnpm contracts:check
pnpm test
pnpm demo
```

`pnpm test` completed 11 tests with no failures or skips. It runs actual temporary PostgreSQL and loopback HTTP services. The demo uses a local generated RSA key and a synthetic identity, so it is not Auth0 or Claude evidence.

The Docker engine was unavailable on the implementation machine. GitHub Actions has been configured but has not run. All repository files are currently untracked; do not assume there is a commit to compare against.

## Historical Auth0/Claude setup

The Auth0 tenant, ngrok origin and resource discovery are configured. The public `/ready` check now passes and missing-token `/mcp` requests return the required 401 challenge.

1. In the existing Auth0 Regular Web Application, add `https://claude.ai/api/mcp/auth_callback` and `https://claude.com/api/mcp/auth_callback` to Allowed Callback URLs.
2. Sign in once with the intended Google test account if it is not yet listed in Auth0, then assign the role containing `catalog:read`.
3. Keep `pnpm dev:live` and the ngrok tunnel running.
4. In Claude, add the public `/mcp` URL and enter the existing Auth0 client ID and secret under Advanced settings. Do not put the secret in this repository.
5. Follow `docs/AUTH0_CLAUDE_LIVE_CHECK.md` and capture redacted evidence of sign-in, catalog search, missing-token rejection and insufficient-scope rejection.

Historical note: this applied to the earlier catalog-only milestone. The later sections below record the opt-in commerce demo and public UCP catalog routes.

## Earlier Phase 3 gate (superseded by the opt-in demo below)

The local catalog path and non-public commerce safety core were implemented. This was the gate before registering write tools:

- exercise real Auth0 commerce scopes and grant revocation across two users and two clients;
- expose only the finite MCP commerce operations after those gates pass; and
- run and record the actual Claude hosted-checkout journey.

Retailer idempotency, authoritative rereads, cancellation/recovery, ownership, hosted buyer confirmation and polling synchronization now exist locally. The remaining constraint is real identity/grant and external-client evidence, not another middleware order model.

## Guardrails

- Keep public startup fail-closed: `apps/api/main.ts` requires managed auth and an HTTPS origin.
- Keep the finite `retailer-rest-v1` mapping; do not add arbitrary transformation expressions.
- Preserve RLS and the separate retailer/middleware databases.
- Maintain the UCP lock under `packages/contracts/ucp/`; do not update schemas without explicitly re-locking a release and revisiting compatibility.
- The sample product and image URLs are placeholders.

## Continuation completed — 2026-09-27

Phase 2 local gaps were closed and the non-public Phase 3 hosted-checkout foundation was added.

- Catalog activation now declares `full_snapshot` or fixture-only `delta` semantics. Delta omission preserves existing rows, explicit tombstones are durable, stale rollback/replay is rejected, and any declared source other than `retailer-rest-v1` is rejected.
- C1–C10 behavior is covered in the PostgreSQL integration flow, including truncated traversal, activation fencing, quarantine expiry, delta omission, authority rejection, tombstones, stale rollback, notification coalescing/refetch and the 20 Vietnamese queries.
- `GET /admin/imports` now includes quarantined source IDs/reasons.
- The independent UCP client validates separately authored search/lookup/detail response fixtures. Its browser shows the fixed mapping and uses `apps/demo-client/product-placeholder.svg` instead of relying on the placeholder retailer image URL.
- The synthetic retailer now persists seven-day operation outcomes atomically with cart/voucher/initial-checkout effects. Same key/payload replays; changed payload conflicts; revisions protect writes; one active cart per owner and one checkout per cart are database constraints.
- A test-only commit-then-drop fault was recovered after restarting the retailer against the same database.
- The middleware now persists prepared intents before dispatch, scopes them to subject/client grants under RLS, records resource ownership, prevents changed pending payloads, reconciles unknown outcomes without redispatch, denies cached access after revocation and permits internal reconciliation after revocation. At that milestone, no commerce endpoint/tool was registered.
- Hosted checkout continuation is now single-use and expiry-bound, authenticates the original buyer, uses secure session cookies and CSRF protection, and creates exactly one retailer order on repeated confirmation.
- Middleware polling can reread retailer checkout/order truth and bind the resulting order to the original owner. A delayed retailer commit that initially returns not-found remains unknown and is recovered later without redispatch.

Verification performed:

- `pnpm check` passed after all edits.
- Contract hashes/fixtures passed via the same `tsx` code path using a temporary ignored launch shim.
- Nine non-database tests passed.
- All 15 PostgreSQL integration subtests passed. The managed Windows host then hung inside the embedded dependency's `taskkill`-based teardown, so the runner was interrupted after the subtest evidence; the test-owned PostgreSQL processes were stopped and the pre-existing live PostgreSQL process group was left untouched.
- The user supplied a browser screenshot confirming the updated port-3200 UI: Vietnamese results, mapping-derived prices/availability and the bundled shirt image all render correctly.

### Actions to take after returning

1. Rerun unshimmed `pnpm contracts:check` and `pnpm test` after the Windows `uv_os_get_passwd`/memory condition clears. Confirm the embedded PostgreSQL teardown exits normally; do not stop an unrelated live cluster merely to make the test green.
2. See the newer opt-in MCP commerce test below for current Auth0/Claude setup. The live runner now seeds one configured synthetic buyer.
3. Keep UCP write capabilities disabled until its separate phase is implemented and verified.

## UCP two-route startup correction — 2026-09-29

`pnpm dev:live` validates `UCP_PLATFORM_PROFILE_URL` before enabling the public UCP route. The configured `scolding-nullify-galvanize.ngrok-free.dev` client tunnel was unreachable, so startup correctly stopped; this is separate from Auth0 and MCP configuration. The API and demo client were both stopped locally during diagnosis.

- Start public tunnels for ports 3100 and 3200 first, record their current HTTPS origins, then update `PUBLIC_ORIGIN`, `CLIENT_ORIGIN`, `BUSINESS_PROFILE_URL`, and `UCP_PLATFORM_PROFILE_URL` without leading spaces.
- Start `pnpm dev:ucp-client`, verify its public `/.well-known/ucp` returns HTTP 200 JSON, then start `pnpm dev:live`. The full ordered procedure is in `docs/UCP_CLIENT_SETUP.md`.
- Startup now trims configured profile URLs, validates the remote platform profile before booting local PostgreSQL, and reports the exact profile origin plus response/connection reason if it is unavailable.
- On this managed Windows host only, `tsx` can fail before startup with `uv_os_get_passwd ENOMEM`. A temporary ignored preload shim was used for focused verification and removed; do not commit it or add it to production startup.

### Actions to take for two-route verification

1. Install or restore the HTTPS tunnel client if needed; `ngrok` was not available on this machine's PATH during diagnosis.
2. Create two live tunnels (3100 API, 3200 client), replace stale tunnel origins in `.env`, and follow the UCP setup order.
3. Verify `/.well-known/ucp` returns 200 JSON through both origins; verify unauthenticated `/mcp` returns 401 with its protected-resource challenge.
4. If the Windows `tsx` error remains, resolve the host account/memory condition before relying on an unshimmed local process.

## Phase 3 MCP commerce interface — 2026-09-29 (historical state)

The synthetic commerce core is now wired to the actual MCP transport behind `MCP_COMMERCE_DEMO=enabled`. The default startup still advertises only the two catalog tools. A valid Auth0 token with `catalog:read` and `commerce:write` exposes seven finite commerce tools only when its subject matches the configured synthetic buyer. The token provisions its `(subject, client)` local grant without undoing a locally revoked grant.

- `prepare_mutation` accepts canonical catalog variant UUIDs and creates a durable intent without retailer effects. `execute_mutation`, `recover_mutation`, `get_operation`, `recent_operations`, `get_cart` and `get_checkout` complete the bounded workflow.
- The live synthetic retailer binds to port 3101 in commerce mode and returns a checkout URL on `RETAILER_HOSTED_ORIGIN`. It seeds one buyer from `DEMO_BUYER_SUBJECT` and `DEMO_BUYER_SECRET`; the secret is not returned to MCP.
- The MCP integration test now traverses cart preparation/execution, voucher feedback, hosted buyer confirmation and retailer-confirmed order polling. A catalog-only client and a commerce-scoped but unconfigured subject both see only the catalog tools.
- Final verification: `pnpm check` passed; `pnpm contracts:check` passed with the temporary Windows `tsx` account-lookup shim; all 16 PostgreSQL integration subtests passed, including the new MCP commerce test. The embedded database teardown again hung after passing subtests, so the runner was interrupted. The temporary shim was removed afterward. Unshimmed `tsx` still reports `uv_os_get_passwd ENOMEM` on this host.
- At this point, UCP commerce was the next phase and live Claude hosted checkout was still pending. The 2026-10-02 section below supersedes the checkout status; no real retailer or payment integration is claimed.

### Setup actions recorded at that time (now completed)

1. Follow `docs/MCP_COMMERCE_TEST.md`: add `commerce:write` to the existing Auth0 API/Claude app, assign the demo role to one test user, and copy that user's exact Auth0 User ID into the ignored `.env` file.
2. Generate the local buyer secret, add a third HTTPS tunnel for retailer port 3101, set `MCP_COMMERCE_DEMO=enabled` and `RETAILER_HOSTED_ORIGIN`, then restart `dev:live` and reconnect Claude.
3. Test the seven commerce tools and browser confirmation in Claude; capture only redacted outcomes. Keep a second test user without the role to confirm the two catalog tools remain visible and commerce is absent.
4. After that actual-client evidence, assess remaining M/identity cases before declaring Phase 3 complete or starting UCP commerce.

## Phase 3 live permission diagnosis — 2026-10-02

Claude displayed only `catalog:read` because the running API itself advertised only that scope. The `.env` file had a bare dashed separator immediately before `MCP_COMMERCE_DEMO=enabled`; Node parsed both as one malformed variable name, leaving `MCP_COMMERCE_DEMO` undefined. The separator is now commented, and a direct `node --env-file=.env` check confirms the commerce flag and all required demo values load.

### Actions after this correction

1. Stop the existing `pnpm dev:live` process and start it once more so the corrected environment takes effect.
2. Confirm `/health` reports `commerce: "demo_enabled"` and `/.well-known/oauth-protected-resource/mcp` advertises both `catalog:read` and `commerce:write`.
3. Disconnect and reconnect the Claude connector to force a new authorization request. If it still displays only one permission after discovery is correct, inspect the Claude Auth0 application's user-delegated API grant and the new token claims next.

## Phase 3 cart/role check — 2026-10-02

The Claude tool-permission screenshot is consistent with the server contract: seven tools have read-only annotations, while `prepare_mutation` and `execute_mutation` are writes; all nine are allowed in Claude. Seeing all nine tools also demonstrates that the live request passed the server's `commerce:write` scope/permission and configured buyer-subject checks. This Claude permission panel is per-tool consent, not the Auth0 role editor.

Current local `/health` reports `commerce: demo_enabled`, and protected-resource metadata advertises both `catalog:read` and `commerce:write`. The pasted cart ID `2a599610-77f2-47d5-9ff9-a90f11d1f722` was not present in the currently running synthetic databases; there are currently zero carts and zero middleware operation records. Each `dev:live` start creates new disposable databases, so a restart after cart creation makes an earlier cart ID stale. The transcript also says the operation was `unknown_outcome` while claiming a cart ID; the actual MCP tool contract returns no cart ID for that state, so that prose cannot be treated as confirmation. The exact historical failure cannot be established without the raw tool result or operation ID.

### Actions for a clean retry

1. Leave the current `dev:live` process running for the entire retry.
2. In Claude, create the cart, then use the operation ID returned by `execute_mutation`. Only continue when it says `succeeded` and includes `outcome.cart.id` and `outcome.cart.revision`.
3. Pass that exact cart ID and revision to `get_cart`, then prepare and execute `set_vouchers` with `SAVE10`; use the new revision returned by its outcome for checkout.
4. If execution says `unknown_outcome`, call `recent_operations`, then `recover_mutation` using the same operation ID. Do not use a cart ID Claude merely states in prose.
5. If a confirmed successful operation still gets `ownership_denied` in the same uninterrupted server run, capture the raw redacted MCP result and operation ID; that would indicate a real subject/client ownership mismatch to trace.

## Phase 3 live Claude checkout confirmed — 2026-10-02

The user completed a real Claude-to-ShowMeOut synthetic purchase journey: Claude found the shirt, created a cart, returned the one-time hosted checkout link, the buyer logged in with the configured synthetic retailer credentials, and the user confirmed the purchase. This is the first real Auth0/Claude hosted-checkout evidence; no real retailer, payment processor, or live funds are involved.

The voucher was reported as `SALE10` and rejected. The synthetic retailer accepts `SAVE10` (S-A-V-E), not `SALE10` (S-A-L-E). Retest with the exact supported spelling in a new cart if live voucher acceptance needs evidence. A new `dev:live` process starts a fresh disposable database, so the previous cart cannot be reused after a restart.

Phase 3 should now be treated as locally complete and live journey confirmed, with the broader identity matrix (separate subject/client denial and explicit revocation evidence) still open. The Claude tool panel showed all nine MCP tools; `prepare_mutation` and `execute_mutation` are the two write tools and were allowed. Keep this evidence distinct from Auth0 role editing: the panel is per-tool consent, while Auth0 RBAC plus the user-delegated API grant determine whether those commerce tools are exposed.

### Next chat: Phase 4 — UCP commerce

Start Phase 4 from section 9 of `SHOWMEOUT_PHASED_IMPLEMENTATION_PLAN.md`. UCP currently exposes only public catalog search/lookup/detail; no UCP cart, discount, or checkout capability is registered. Begin by translating the already locked UCP cart, discount, and checkout contracts into the existing retailer commerce operations. Keep MCP preparation fields out of standard UCP requests, preserve retailer-owned prices/revisions/voucher feedback, and expose only the minimal checkout outcome and hosted buyer handoff. Do not advertise the separate full Order capability.

Then add the UCP demo client's durable request/idempotency journal before dispatch, enabling restart recovery with the original key. Complete the UCP shopping flow, including cart edits, voucher feedback, authoritative price/stock changes, cancellation, hosted checkout, and status. Finish by testing commit-with-lost-response recovery across client/middleware restarts, cross-client ownership denial for the same subject, and equivalent MCP/UCP business scenarios with separately owned resources. Use the locked schema bundle and independent fixtures; do not claim certification beyond validation against that locked contract.

Remaining user/setup actions are optional for starting Phase 4: retest the exact `SAVE10` code if voucher proof is wanted, and later capture explicit Auth0 revocation and cross-client denial evidence. For that broader matrix, synthetic/mock clients are suitable; real product clients are not required yet.

## Phase 4 local implementation and testing interface — 2026-10-02

Implemented the next phase autonomously while the user was absent. Existing `.env`, managed accounts, tunnels and live services were preserved. No dependency was added, no production capability enabled, and no Git commit was created; repository files remain untracked.

### Work completed

- Added all nine locked UCP commerce REST operations: cart create/read/full replacement/cancel and checkout create/read/full replacement/complete/cancel. Business/platform profiles advertise cart, checkout and discount only in the opt-in demo; the independent full Order capability remains absent.
- Projected request schemas from the locked `ucp_request` annotations, including referenced types and composed quantity descriptors; validated response/discount schemas and separately authored cart/checkout fixtures. UCP payloads contain no MCP preparation fields. Discount totals use negative signed amounts, as the lock requires.
- Added `migrations/003-ucp-requests.sql`: forced-RLS, subject/client-scoped wire requests and replay responses. Deterministic operation IDs reuse the existing prepared-intent/recovery ledger, preserve original revisions, reject changed-key payloads and block foreign/revoked grants before cached access. Same-key concurrency handles an operation inserted by another request.
- Extended the synthetic retailer's existing cart operations to apply lines and voucher replacement together, and added revision-checked checkout edits. Empty carts and removing all lines are supported; empty purchases are rejected. Cart-to-checkout conversion ignores overlapping payload fields and uses saved cart truth.
- Fixed shared retailer safety gaps: checkout creation and hosted confirmation revalidate retailer stock/price; a checkout edit after buyer review requires fresh review; hosted confirmation enforces checkout expiry. Exactly-once order placement remains retailer-owned. Checkout reads include the retailer cart snapshot and recover the correct hosted session link, so an expired middleware cart lease does not invalidate owned order-status reads. Added actual synthetic privacy/terms pages and bounded checkout ownership reads.
- Added independent client SQLite persistence using Node's bundled `node:sqlite`: original method/path/body/key committed before dispatch, per-subject/client journal ownership, recovery with the original key, and one unresolved request per shopper. Sessions/tokens stay server-side. No middleware database credentials or private operation endpoint is used by the client.
- Added Auth0 authorization-code login with state, nonce, PKCE, ID-token verification and secure session cookies; CSRF/origin protections cover private forms. Login is configured only with `UCP_COMMERCE_DEMO=enabled`. Token expiry requires signing in again; provider revocation synchronization remains a separate gate.
- Completed browser controls for product-to-cart creation, adding another variant, quantity changes/removal, voucher feedback, cart/checkout cancellation, checkout edits, retailer handoff and status refresh. The recovery page keeps pending requests visible and the inspector redacts credentials/continuation query tokens.
- Added `UCP_COMMERCE_DEMO`, `UCP_CLIENT_ID`, `UCP_CLIENT_SECRET` examples and fail-closed startup validation. MCP commerce retains its own flag. Updated README, evidence and setup guides.
- Corrected Windows embedded-PostgreSQL shutdown using `pg_ctl stop` against only the instance's data directory. The earlier `taskkill` teardown hang is resolved. The account-lookup failure is specific to the restricted shell: unshimmed `tsx` works in the authorized unrestricted shell. The temporary ignored test shim was removed after verification.

### Verification completed

- `pnpm check`: passed.
- `pnpm contracts:check`: passed with all pinned artifact hashes intact, independent hosted/cart/discount fixtures and compiled mutation projections.
- `pnpm test`: 40 tests passed, zero failed/skipped, normal runner exit. Used normal Node 22/tsx without the account shim in the authorized unrestricted shell.
- `pnpm demo`: passed, normal shutdown; this remains a synthetic catalog/MCP smoke test, not Auth0 acceptance.
- New UCP checks cover all advertised operations, required headers, invalid/server-only fields, public/ private access separation, empty carts, discounts, ownership, local revocation, authoritative price/stock rejection, checkout expiry and review revision fencing. Every enabled UCP retailer write recovered a committed effect after losing its response. Client-journal and middleware restarts recovered one dropped UCP wire response and exactly one cart effect.
- Official MCP/UCP comparison uses separately owned resources and verifies equal retailer totals/completed states. Independent browser-server checks verify public profile/login, PKCE/state cookies, sign-in requirements and unsafe-origin denial. Real Auth0 token exchange and visual browser acceptance still need the user setup below.

### Actions to take after returning

1. Follow `docs/UCP_COMMERCE_TEST.md`: configure/reuse the separate Auth0 Regular Web Application, callback `${CLIENT_ORIGIN}/auth/callback`, delegated API permissions and the existing demo buyer role. Add the UCP client ID to `AUTH_CLIENT_IDS` and set its ID/secret plus `UCP_COMMERCE_DEMO=enabled` in the ignored `.env`.
2. Keep the existing three HTTPS tunnels. Restart the client first, verify its public profile, then restart the live stack before starting a new cart. This is the next testable interface requiring user setup; implementation stopped at that gate.
3. Run the documented browser journey including adding/removing variants, `SAVE10`/`SALE10`, pre-review completion denial, hosted confirmation, final status and cancellation. Report redacted outcomes and any control/usability problems.
4. Preserve `.cache/ucp-client/` for pending-request recovery. Restarting the client preserves its journal; restarting `dev:live` replaces its databases and is **not** a persistent middleware recovery run. Do not replay an old pending journal into freshly reset demo databases.
5. After live UCP acceptance, finish the provider revocation/cross-client evidence and Phase 5 TLS/deployment, load, restore and release checks. Local HTTP fixtures do not prove deployed TLS or certification. Do not declare capability set D complete yet.

## UCP Auth0 login exchange diagnosis — 2026-10-03

The user reported that the port-3200 UCP browser returned from Auth0 but displayed `login_exchange_failed_check_auth0_api_access`. The Auth0 portal separately displayed its Dev Keys warning. The updated diagnostic now reports `login_exchange_failed_access_denied_check_auth0_api_access`, confirming Auth0's `/oauth/token` endpoint refused the exchange. The exact Auth0 description is intentionally not displayed, and no dashboard/API access was available in this turn.

Follow-up clarification: the user says clicking **Sign in** now returns automatically without visibly showing the Auth0 login form. This does not rule out an Auth0 redirect: an existing Auth0 SSO session can skip the interactive form and immediately return an authorization code to `/auth/callback`. Rendering the `login_exchange_failed_access_denied...` page means the callback ran and the `/oauth/token` exchange was rejected. Auth0 logs confirmed a successful login (`type: s`) followed by failed authorization-code exchange (`type: feacft`, `Unauthorized`) for the same populated client ID/name. The implementation was sending this token request as JSON via the UCP helper; Auth0's authorization-code examples require `application/x-www-form-urlencoded`. The client now sends a form-encoded body through the existing HTTPS/DNS-pinned request path. The subsequent live retry disproved this as the login fix; the user later corrected an unspecified .env issue and confirmed successful login.

- The callback previously mapped every non-200 token response and malformed token response to the same generic error, hiding the actionable Auth0 `error` code.
- `apps/demo-client/auth.ts` now includes only a validated, lowercase Auth0 error code (or HTTP status fallback) in the callback message. It intentionally omits `error_description` and all credentials/token values.
- Added regression coverage in `tests/ucp-client.test.ts` for safe code extraction and rejection of unsafe details.
- Added form-encoding coverage for the Auth0 token exchange and changed the callback to use `application/x-www-form-urlencoded` as documented by Auth0. A subsequent live retry still failed, so this change was not established as the root-cause fix.
- Local `.env` shape checks passed without printing values: UCP commerce is enabled, required config values are present, the UCP client ID is in `AUTH_CLIENT_IDS`, the audience equals `${PUBLIC_ORIGIN}/mcp`, and the client origin is HTTPS.
- `pnpm check` passed. After changing the exchange body, `pnpm test` passed all 42 tests when run outside the restricted shell. The sandboxed test command alone fails before tests with the known Node `uv_os_get_passwd ENOMEM` host-account lookup issue.
- Auth0's Dev Keys banner concerns default social-provider test credentials and production readiness; it is separate from the app's authorization-code exchange failure.

### Actions for the next real login attempt

Further evidence on 2026-10-03: normal Chrome used the existing Auth0 session; incognito completed interactive Google login. Both then failed exchange. The client tunnel recorded `/login` 302 and `/auth/callback` 403. A controlled server-side probe with deliberately invalid authorization code returned HTTP 401, `access_denied`, `Unauthorized` using the configured client-secret Post method; a Basic-method comparison returned the same result. Only safe error categories were printed, no tokens could be issued, and no credentials were changed. The configured client ID matches the supplied log; secret shape checks found no outer whitespace, placeholder or environment-reference issue. These probes prioritize verifying the current Auth0 application credentials/method, but do not prove a secret mismatch because the test code is deliberately invalid. Ask for the Demo Client Credentials-tab authentication method and verify the current secret locally against `UCP_CLIENT_SECRET`; never request the secret in chat. The prior inference that JSON encoding was the root cause is superseded by the failed live retest.

1. Restart only `pnpm dev:ucp-client` so it serves the form-encoding fix. The API and UCP client ports were not listening at the end of diagnosis.
2. Retry **Sign in to shop**. If exchange still fails, inspect the matching `feacft` event and only share its redacted description; never send tokens, cookies, client secrets, authorization codes or callback URLs with query strings.
3. If it still reports `Unauthorized`, verify the UCP app's client ID/secret pair and confidential-client token endpoint authentication method. If Auth0 returns a more specific code, also check API access policy, user-delegated scopes, and exact callback URI.
4. The Auth0 Dev Keys warning can remain for development testing. Before production, replace the affected social connection's Auth0-provided test keys with keys owned by the application operator.

## UCP browser account/session and form fixes — 2026-10-03

The user corrected an .env issue and confirmed Auth0 login now succeeds. They then reported unclear account identity, silent reuse of Auth0 sessions after restarts, misleading signed-out navigation on the search page, and `Origin denied` on cart creation.

### Work completed and evidence

- Root cause for browser form rejection: the client supplied `Referrer-Policy: no-referrer`, which makes HTML form POSTs use `Origin: null`; the origin guard correctly refused it. The client now supplies `same-origin`, preserving its exact Host/origin and CSRF checks. Foreign and null origins remain denied; retailer continuation links retain `rel=noreferrer`.
- All HTML pages now show current verified account identity and session-aware navigation/sign-out. Previously the search page always displayed Sign in even when authenticated; it did not itself terminate the session. ID-token email/name scopes are requested and stored as a display label, with subject fallback and HTML escaping. Credentials/tokens remain hidden.
- Sign-in now requests `prompt=login` rather than silently accepting Auth0's existing SSO session. Local demo sessions expire after at most 30 minutes, or earlier ID/access-token expiry. Client startup clears sessions and pending login transactions; request journals and shopper ownership remain intact for recovery after reauthentication. Restarting only the API does not restart the separate demo client.
- Existing SQLite journals gain an account-label column in place. No cache, .env value, managed account or running service was deleted or changed.
- Added `tests/ucp-browser-session.test.ts`. Both new tests first failed on the original behavior, then passed after the fixes. They cover signed-in account display on search/shopping pages, absence of token leakage, reauthentication parameters, same-origin logout success, foreign/null-origin rejection, and clearing login sessions while retaining pending request records on client startup.
- `pnpm check` passed. The full suite passed all 44 tests with zero failures/skips, using the authorized unrestricted runner required by this host's Node account-lookup limitation. Updated UCP acceptance/setup notes with the new session behavior. Real browser/Auth0/cart acceptance after these changes still requires the user's retry.

### Actions for the user

1. Restart only `pnpm dev:ucp-client`, reload the client page, and sign in. The Auth0 authentication prompt should appear and every HTML page should show Signed in as with the account label.
2. Follow Search products → search áo thun → product variant → Create cart. The origin error should be resolved. Retest Sign out and sign in as the intended buyer.
3. Keep the API/retailer services running for the existing synthetic run; do not restart dev:live or erase the client journal merely to retest this UI change. Continue the documented voucher/checkout journey if cart creation succeeds.

### Live verification result

The user restarted the UCP client and confirmed the fixes worked. Treat real Auth0 login, explicit account/session UI, search navigation, same-origin form submission and cart creation as live browser-verified. The full voucher, hosted checkout, completion, cancellation and restart-recovery checklist was not reported in this chat; complete those remaining items before declaring all Phase 4 live acceptance finished. After that, begin Phase 5 from section 10 of `SHOWMEOUT_PHASED_IMPLEMENTATION_PLAN.md`.

## Phase 5 independent implementation and release checks — 2026-10-03

The user authorized autonomous implementation/testing while absent, with external setup/testing blockers recorded rather than stopping independent modules. The remaining live UCP journey still needs the user, so the local Phase 5 checks were completed independently. No account settings, `.env`, tunnels, dependencies, production flags or unrelated live services were changed. No commit/push/deployment was made; the project remains untracked.

### Work completed

- Added migration `004-commerce-controls.sql` and the shared `commerce-controls` module. Persistent tenant/environment-scoped cart and checkout switches fence new preparation and previously prepared dispatch in the shared operation core. Reads, cached outcomes and lookup-only recovery survive shutdown; internal reconciliation does not undo grant revocation. A claim already dispatched or a retailer-hosted handoff is not canceled by a middleware switch.
- Added authenticated `GET`/`PUT /admin/commerce-controls` with strict input and `catalog:write` operator permission. `GET /admin/capabilities` includes the controls. Forced-RLS `commerce_control_events` preserves append-only operator audit; cart and checkout shutdown remain independent.
- Added `tests/release.test.ts` and `pnpm release:verify`. Two API instances converge concurrent original-key requests to one effect and share PostgreSQL rate limits. Tests cover operator denial, immutable audit, pooled/runtime-role RLS, prepared dispatch shutdown and independent checkout/cart controls.
- Extended the development PostgreSQL helper to restore a cold snapshot into a new directory/port and refuse a running snapshot. The release drill freezes both write capabilities, stops only its own services/cluster, backs up both databases together, restores an independent copy and reconciles the pending UCP request without any new dispatch. It retains retailer uniqueness, catalog UUIDs, grants/control state and job leases; stale worker leases resume safely. Prepared cart/checkout effects stay blocked after restore.
- Added `CommerceJournal.backupRequests` and `pnpm release:journal-backup --output <new-private-file>`. It copies original request/replay records without login sessions, access tokens or PKCE verifiers; existing destinations are refused. Continuation references and physical synthetic database backups remain private under ignored `.cache` paths.
- Added `pnpm release:load`: declared ten-shopper/ten-minute synthetic workload, fixed pacing, background catalog refresh, real loopback UCP requests/retailer confirmation, response schema checks, totals/order-count assertions and p95/error JSON output. Fixed the runner's failure exit status after embedded PostgreSQL's zero-valued `beforeExit` hook; an over-budget negative run now fails with 429/exit 1.
- Improved browser pending/error/keyboard behavior: recovery notice on signed-in pages, disabled shopping forms while uncertainty exists, skip link, visible focus and a focused error heading. Raw validation/network details are hidden behind safe error categories. Automated session/browser tests cover notices, recovery accessibility, origin/CSRF, error status and credential redaction; actual rendering/keyboard acceptance remains a user gate.
- Corrected separate retailer startup to seed hosted buyer prerequisites for either UCP or MCP commerce. UCP-only startup no longer depends on the MCP flag; the new child-process regression proves its fail-closed setup check. Shared startup diagnostics now name commerce rather than only MCP.
- Added `docs/RELEASE_RUNBOOK.md`, `docs/RELEASE_EVIDENCE.md` and the raw load/source-hash artifacts under `docs/evidence/`. Updated README, implementation status and browser acceptance instructions. No full Order capability, callback inbox, production activation or new library was added.
- Rechecked planning-file provenance. The current production plan hashes to `C0CBB042FB4ABB8AFDE19B6EF083943E516EB2B738418E68F7CD2ED67F94674B`, different from the older recorded `FBBCF5F...` hash even after newline normalization. It was not edited here; it already includes later public-catalog/polling scope text. The exact historical delta lacks a Git baseline. The discrepancy is recorded, not silently corrected in historical evidence.

### Verification completed

- `pnpm check`: passed.
- `pnpm contracts:check`: passed; immutable 69-artifact UCP lock preserved, manifest SHA-256 `49EC35EB6ECBD8C8DD5B23B2BDBF371F2489F816E902DFBB92B38D386991895E`.
- `pnpm test`: **53 passed, zero failures/skips**, normal exit, including all earlier MCP/UCP/identity/catalog cases and the new release tests.
- `pnpm demo`: passed, normal shutdown.
- `pnpm audit --prod --audit-level high`: no known vulnerabilities found.
- `pnpm release:journal-backup`: command smoke passed against the isolated fixture; request-only backup created at `.cache/release/cli-journal-backup.sqlite`. All 133 recorded source-file hashes matched the final local source snapshot.
- The default `pnpm release:load` completed 600 seconds, ten shoppers, 700 API requests, **100 confirmed purchases / exactly 100 orders / zero errors**, with a five-minute background import. Catalog p95 **6.10 ms**; authenticated checkout poll p95 **48.93 ms**. Raw result: `docs/evidence/2026-10-03-load.json`. These are paced loopback/injected-identity measurements, not deployed TLS, provider login or callback-processing evidence.
- The quick smoke passed. The deliberately over-budget negative run recorded 429s and exit 1; its private result is `.cache/release/load-rejected.json`. It did not overwrite the default load evidence.
- Node/tsx/database checks ran unshimmed in the authorized normal shell. The initial restricted-shell contract command hit the known `uv_os_get_passwd ENOMEM`; no shim was added. All test-owned services/PG clusters stopped. At the final port check, 3100/3101/3200 were not listening; no public stack was started or stopped by this turn.

### Actions to take after returning

1. Start/verify the existing three HTTPS tunnels and current origins. Start the client first, verify its public profile, then start a **new** `pnpm dev:live` stack so migration 004 loads, and start a new cart. For separately provisioned persistent services use `pnpm db:migrate` before restarting the API. Preserve `.env`; existing Auth0 login setup is already confirmed. Never replay an old pending journal against newly reset disposable databases.
2. Finish `docs/UCP_COMMERCE_TEST.md` steps 2–7: `SAVE10` acceptance / `SALE10` rejection, edits/removal, pre-review completion denial, hosted login/confirmation, final order status, cancellation and restarting only the client. Also verify keyboard focus, skip link, error focus and disabled shopping controls during an unresolved request. Capture only redacted totals/status/screenshots. This is the immediate testable interface that now needs your real browser verification.
3. If testing operator shutdown, use a separately authorized token with `catalog:write` and signed permission; a shopper's `commerce:write` is insufficient. Follow the runbook's control/restore semantics. Existing in-flight/hosted purchases can still finish; stopping those requires quiescing the retailer too.
4. Preserve private `.cache/ucp-client` requests and any needed `.cache/release/<uuid>` cold snapshots. Use the request-only backup command before a client restore; do not publish private backups or assume sessions survive restore.
5. Capture the actual provider revocation/two-user/two-client evidence and provision a persistent HTTPS deployment before release sign-off. Provider JWT revocation synchronization, externally deployed isolation/TLS/restore and live UCP completion remain open. Polling is the chosen status mechanism; callback latency/signature-inbox claims are not supported.
6. Reconcile the plan's older recorded hash with its current scope amendments, then create a real release commit and run CI when hosting is available. The evidence index records this local source snapshot instead of claiming an immutable revision. **Do not declare D complete yet.**

## Guest-shopping product direction and abuse design — 2026-10-03

The user wants cart creation/editing without a pre-authorized ShowMeOut account or shopper permission. Identity or retailer-required guest information should be collected at retailer-hosted checkout; the user asked how this can resist DDoS/abuse.

### Work completed

- Read the current account/grant/cart/hosted continuation logic and checked OWASP DoS/resource-consumption/bot guidance.
- Recorded the accepted direction in ADR 0008 and updated the glossary to separate guest cart ownership from retailer buyer identity and scoped checkout handoff.
- Added `docs/GUEST_SHOPPING_DESIGN.md`: private guest/client sessions, late retailer identification, minimal anonymous status, edge protection, independent quotas, bounded guest/limiter/retailer resources, expiry, conditional browser challenges and protection of the retailer origin.
- Recorded the current gaps: anonymous requests fail before the existing database limiter; proxy IPs share one fixed budget; ownership, client journal and retailer buyer equality are currently Auth0-bound. Removing only login checks is insufficient. MCP connector/operator authorization remains separate from a buyer-role requirement.
- No runtime, schemas, account settings, dependencies or deployment controls were changed in this design discussion. No new runtime tests were claimed; the earlier 53 passing tests/load result concern the older implementation.

### Actions to take next

1. Implement guest session ownership/admission quotas before opening cart creation, retaining durable idempotency/recovery and client separation.
2. Change the synthetic retailer to establish its buyer at hosted checkout and offer retailer-required guest information plus account login as alternatives. Real third-party/retailer APIs require their actual contracts/configuration.
3. Test no-login cart/checkout, ownership isolation, resource/traffic bounds, continuation late binding, order privacy and restart recovery as specified in the guest design.
4. Provision managed edge protection and trusted origin ingress before public anonymous activation. User acceptance then shifts to the no-login shopping → retailer checkout interface; prior role-based browser instructions describe the old flow.

## Implemented guest shopping for UCP and MCP — 2026-10-03

The user approved anonymous cart creation/editing with retailer identification only at hosted checkout. Implementation was completed sequentially: shared ownership/admission first, UCP and independent browser next, then MCP. Both existing commerce flags now select guest mode in the normal service entry points. Previous account-bound constructor mode remains for regression fixtures; older setup sections in this file are historical.

### Work completed

- Added middleware migration 005 for forced-RLS guest sessions and quota buckets, and retailer migration 003 for required guest information, cart expiry and hosted-origin quota records. Updated the migration runner. Session capabilities are opaque, scoped and hashed; expiry/revocation is enforced by the shared core.
- Added independent IP/session/protocol-client/tenant/mint/write budgets, bounded process admission before pool work, bounded retained histories and shared dispatch leases. Limits return 429/backoff before resource effects. Existing audited cart/checkout switches still fence guest dispatch. Admin OAuth challenges remain separate from guest errors. Added aggregate operator shopping status.
- Implemented UCP guest bootstrap/header transport without altering pinned UCP payloads/profiles. The browser automatically uses a Secure/HttpOnly guest cookie, keeps only hashed cookie/CSRF metadata in SQLite, persists it across restart and backup, preserves original pending requests and redacts proofs/continuations. Its normal startup no longer needs UCP Auth0 login credentials.
- Implemented MCP anonymous session issuance and required session proof in all commerce tool schemas. Stable preparation operation IDs, exactly-once retailer execution, lookup-only recovery and protocol/client ownership use the existing operation ledger. Verified through the official SDK without buyer login/roles.
- Implemented retailer guest recipient name/phone/address validation as an alternative to the optional seeded retailer account. Continuations bind/redeem atomically only after POST; GET previews do not redeem. Explicit review, revision, expiry, price/stock checks and unique order confirmation remain enforced. Buyer information stays on the retailer and never appears in guest middleware outcomes. No real third-party identity/payment endpoints were invented.
- Updated startup/config examples, current README, ADR 0008, guest design, backup/restore runbook and historical-guide pointers. Added GUEST_SHOPPING_TEST.md and GUEST_RELEASE_EVIDENCE.md. Preserved earlier release artifacts/hashes as historical evidence.

### Verification completed

Final pnpm check, pnpm contracts:check, pnpm demo and the full pnpm test passed. The suite reports 65 tests, zero failures/skips. Guest acceptance covers no-login shopping, foreign/missing/expired/protocol-mismatched proof, replay/changed keys, vouchers, API/browser restart and lost replies, retained-cookie SQLite restore, atomic one-use late binding, required guest fields, separate retailer account, one order under concurrent confirmation, minimal outcomes, shutdown/revocation, shared quotas, spoofed forwarded IP, dispatch saturation and retained session/intent/limiter caps with scope isolation.

The extended pnpm release:verify cold-restores both databases and an uncertain guest journal with hashed browser metadata. Guest ownership survives the restore; both write switches remain off and recovery creates zero new dispatches. The ten-minute guest load declared ten paced shoppers, 30 products/60 variants, one API/worker/retailer and loopback HTTP. It completed 710 middleware requests, 100 journeys, 100 orders, two imports and zero errors; catalog p95 6.66 ms, polling p95 55.41 ms. After additional cart-expiry/capacity/migration hardening, a sixty-second smoke completed 80 requests, 10 journeys, 10 orders and zero errors. The final operator-challenge fix is covered by the final full suite. Hosted injection timings exclude browser/TLS and do not demonstrate DDoS resistance.

Evidence is in docs/evidence/2026-10-03-guest-load.json, guest-final-smoke.json and guest-source-hashes.json. No immutable release commit/remote CI exists. Earlier planning-document hash provenance remains unresolved and the plan was not edited. No .env values, Auth0 accounts, tunnels or user services were changed; no approval request remains pending.

### Actions to take next

1. Follow docs/GUEST_SHOPPING_TEST.md: enable the two private commerce flags, check the three HTTPS origins/profile URLs and start the guest browser before the live stack. For persistent services, apply both new migrations and preserve the databases/SQLite/browser cookie. dev:live remains disposable.
2. User verifies real UCP browser no-login cart/vouchers → retailer guest form/account → review/confirmation → completed outcome, keyboard/mobile usability, continuation behavior, restart/recovery with retained cookie. User also refreshes/reconnects Claude and tests the new start_shopping_session/commerce tool contract; official SDK evidence is local, not a real Claude result.
3. Operator provisions edge DDoS/WAF and restricted origin ingress for all public origins, monitoring/alerts and tuned shared-proxy quotas; configure conditional challenges where appropriate. Forwarded headers remain untrusted. Application limits alone cannot absorb a volumetric attack.
4. Before continuous operation beyond the pilot retained-history ceilings, implement audited retention/archive and reconcile uncertainty. The caps intentionally stop growth without deleting idempotency evidence. Retailer ledger capacity can leave a dispatch uncertain; lookup-only recovery must remain in force.
5. Real retailer APIs/third-party identities, payment and required shipping/account contracts need actual provider configuration/adapters. Complete immutable release/CI and deployed isolation/restore/load evidence when that setup exists.

The current implementation is now at a testable interface that needs the user's live setup and verification. D remains incomplete; further unrelated implementation is not required to demonstrate this guest journey.

## Public MCP login removal correction — 2026-10-03

The user reported that MCP still showed the Auth0 login portal. The prior guest implementation had left two connection-level leftovers: catalog-only mode still required a bearer token, and root/MCP OAuth discovery still advertised Auth0 even in guest mode. These were implementation omissions; the earlier official SDK guest test did not cover catalog-only/discovery-driven connection behavior.

Removed MCP bearer authentication and the legacy account-owned MCP branch entirely. Anyone can connect/list/search regardless of commerce enablement; enabling commerce adds guest-capability tools. Public root/MCP OAuth discovery now returns 404. Admin discovery/challenges use the admin resource and admin authentication remains enforced. MCP query strings cannot accidentally fall back to bearer gating. Shared admission/process bounds apply to public MCP even with commerce disabled; guest ownership, expiry, revocation and retailer confirmation remain enforced. Health now reports mcpAuth=none.

Updated the official SDK catalog/commerce/route-comparison tests and runnable demo to connect without credentials; a stale bearer does not gate discovery. Added discovery/no-challenge/query-string regression checks and retained admin challenge checks. Final pnpm check, pnpm test (66 passed, zero failures/skips) and pnpm demo passed. UCP behavior/contracts were unchanged. Updated README, guest acceptance/design and Auth0 guide scope. This follow-up source snapshot is recorded separately in docs/evidence/2026-10-03-public-mcp-source-hashes.json; earlier guest/load artifacts remain historical.

Actions: restart the running API to load the change and align its configured public Host/origin with the private .env. A read-only loopback health check using the current .env Host returned 403 origin_denied, so the running service could not be certified as this version. No user service/data was stopped or reset. After restart, confirm health mcpAuth=none, remove the connector's old saved OAuth configuration, and re-add using the MCP URL only with no OAuth ID/secret. Test actual Claude connection and guest shopping. The disposable dev:live stack loses its generated data on restart; preserve any needed evidence first. No .env or external Auth0 account was changed and no approval request is pending.

## GitHub publishing preparation — 2026-10-03

Checked all 174 Git-visible candidate files against three nonempty private environment secret values and common provider credential/private-key patterns; no matches were found. This was a targeted local check, not a guarantee against every possible secret format. The Git index currently contains no tracked files.

Expanded .gitignore to exclude local logs, SQLite/database files and sidecars, PostgreSQL dumps/compressed SQL backups, backup directories, credential/key files, AWS local configuration and OS metadata. Existing environment/dependency/cache/build exclusions remain. Kept .env.example, the lockfile, workflow, migrations, pinned UCP contracts and sanitized evidence eligible for commit.

Updated README to describe public MCP and guest carts/retailer checkout, scope Auth0 to operators, point live setup and acceptance to the current guest guide, document admin-only OAuth discovery, correct guest journal backup contents and retain the outstanding live/deployed validation boundaries.

Verification: 29 positive/negative Git ignore assertions passed; all 11 relative README links resolve. No runtime code changed, so runtime tests were not repeated. No private environment, service or external account was changed. No commit or push was performed.

Actions: review and stage the intended source/docs, create the release commit and push to GitHub. Observe the first remote CI run; it has not been verified locally as a remote run. Complete live guest browser/Claude setup and acceptance as recorded above and in docs/GUEST_SHOPPING_TEST.md.

## Scope audit and revised implementation plan — 2026-10-03

The user's pasted request authorized an evidence-based implementation audit and planning/document changes only. No functional features, migrations, dependencies, private configuration or services were changed or deployed. No AGENTS.md/CLAUDE.md was found in the repository/ancestors.

Work completed:

- Read existing plans/README/context/ADRs/contracts/setup/status/release documents; inspected frontend, backend, MCP tools, UCP profiles/endpoints, shared operations/ownership, retailer adapter/business rules, journal, order state and tests.
- Used the research skill's background agent to verify official Shopify Agentic Plan/Storefronts, UCP, Google cart/native integration and MCP Apps/host/SDK sources. Findings and verification date/version boundaries are in docs/PROTOCOL_RESEARCH_2026-10-03.md.
- Rewrote RETAIL_COMMERCE_MIDDLEWARE_PRODUCTION_PLAN.md as revision 4 and SHOWMEOUT_PHASED_IMPLEMENTATION_PLAN.md as dependency-based M1–M6. The demo is an AI platform simulation, distinct from the retailer; shared core/retailer authority is retained. Both basket transfer/handoff and native sandbox checkout are target journeys.
- Added docs/IMPLEMENTATION_AUDIT_2026-10-03.md with 38 seven-column capability rows and exact file/symbol/endpoint/test evidence: 11 aligned, 14 partial, 8 missing, 4 conflicting and 1 unverified. Added intent-specific SHOPPING_AGENT_RESPONSE_GUIDELINES.md and scope ADR 0009.
- Updated README, glossary, current retailer contract and UCP setup; marked conflicting historical review/status/Auth0/guest/runbook/ADR sections explicitly superseded. Preserved previous production/phased plans byte-for-byte in docs/history with their measured hashes. Older unexplained baseline hash provenance remains unresolved, not silently repaired.

Significant findings: current code supports public catalog, scoped guest carts/vouchers, retailer-hosted confirmation/minimal order status and durable retry/recovery, but no native fulfillment/payment handler, platform-local basket/integrated chat or MCP Apps. Full UCP cart operations are not Google's create-only transfer support. Local UCP 2026-08-25 and current Google profile 2026-04-08 remain separate targets. Incomplete-checkout reuse conflicts with the pinned contract/current 409 test; receipt delivery is missing. Claude interactive connectors currently exclude purchases/financial transactions, so Apps final confirmation uses retailer handoff. Exact Shopify checkout-auth docs conflict and inaccessible Google newer-profile support are unverified.

Checks: pnpm check, contracts:check, test (66 passed, zero failed/skipped, 11,753.7528 ms), and demo passed. Restricted-shell tsx failed before execution with uv_os_get_passwd ENOMEM; unmodified commands passed in authorized normal shell. The full suite includes ownership, lost replies, delayed commit, two instances, shutdown/quota and isolated cold restore. No fresh model/provider call, actual Apps/Claude/browser journey, remote CI, deployment or load run is claimed. All 138 runtime/contract/migration/test/config source hashes match the pre-edit snapshot; both archives match their original bytes. Current document links and matrix shape/status were checked. Evidence: docs/evidence/2026-10-03-scope-audit.json.

Actions next: implementation begins at M1 only when requested—extend existing retailer/shared contracts for fulfillment, native confirmation, sandbox payment/order/receipt semantics, checkout reuse, ownership and verified protocol/UI seams; then M2 mock lifecycle, M3 UCP, M4 integrated platform, M5 Apps/fallback and M6 real host/browser/release acceptance. External setup (provider/retailer credentials, model choice, Apps host, Google admission, edge ingress, persistent deployment/CI) is recorded separately; continue unaffected synthetic modules if unavailable. This audit stops at the revised plan, as requested. No approval request is pending; no commit/push was performed.

Final documentation verification: 25 current documents checked, 131 relative links resolve, all 38 audit rows have seven columns and valid status values; 138 source hashes are unchanged and both original plan archives match byte-for-byte. Revised plan hashes are recorded in the audit evidence JSON.

## Revision 4.1 planning and second-developer preparation — 2026-10-03

The follow-up request covers planning/onboarding/cleanup assessment only. No runtime feature/refactor, migration, dependency, private configuration, user service, deployment or Git commit/push was changed. Earlier work and historical evidence remain preserved.

Work completed:

- Inspected instructions, branch/status/index/worktrees and active chat inventory before edits. Git has no commits: master is unborn, all project files are untracked, the index is empty and one worktree exists. No usable tested baseline commit can be shared yet. Source and both revision 4 plan hashes matched the prior audit before editing; no overlapping runtime changes were observed or overwritten.
- Rechecked actual public MCP/guest ownership, shared core, bounded retailer HTTP/results, conversion/cart uniqueness, hosted no-payment orders/polling, UCP translation, browser entry/legacy reachability, CLI agent and service setup. A static relative-import scan of 44 files found no cycles after excluding type-only edges; existing cross-app infrastructure imports do not bypass retailer authority. Central demo-client/main.ts is the concrete parallel-edit obstacle.
- Research follow-up verified immutable UCP cart/index.md at commit cd78fb38e819de77d9b527d110476eccb876f1bd, exact normative incomplete-checkout conversion paragraph, separate status and payload-matching definitions with blob/byte hashes. Rechecked Google's create-only transfer/profile, compatible Apps candidate peer range versus unverified runtime, Claude purchase restriction and Google production webhook distinction.
- Revised both plans to 4.1: M1 targeted metadata/reuse/result/no-payment corrections; M2 current-commerce UCP chat/product/cart/voucher/handoff; M3a early pinned Apps/session spike then M3b catalog/cart assistance; M4 minimal native fulfillment/review/deterministic payment/order; M5 separate local basket and optional smallest explicit Google wire translator; M6 distinct local/host/public/real-provider gates. Direct retailer carts, custom MCP tools, polling and legitimate unpaid placement remain.
- Added CONTRIBUTING.md, docs/PLAN_DECISIONS_AND_ONBOARDING.md, docs/DEVELOPER_OWNERSHIP.md, docs/UI_CONTRACTS.md and two documentation-only fixture examples derived from existing independent fixtures. These contain the decision matrix, source revalidation, exact cleanup candidates/priorities/checks, reproducible commands/environment/ports, readiness assessment and one bounded pure-product presentation assignment. Actual cart action/revision token and Apps private bridge remain planned; no invented UCP revision field is claimed.
- Aligned current README/audit dependencies/retailer contract/status/UCP setup/response guidelines/runbook/ADR 0009. Historical plans/evidence and frozen upstream artifacts remain unchanged. Runtime cleanup candidates are documented only.

Verification: Node 22.14.0/pnpm 11.19.0; pnpm check, contracts:check and demo passed; pnpm test passed 66 tests, zero failures/skips, 15,466.2176 ms. Existing installed dependencies were used. The established restricted Windows tsx limitation was handled by authorized normal-shell execution without source shims. Documentation examples matched original independent fixtures and passed four pinned wire-schema validations. Final source/link/matrix/hash results are in docs/evidence/2026-10-03-onboarding-review.json. Fresh-machine dependency installation, persistent Docker/HTTPS sequence, actual rendered browser/Apps/Claude/model/provider, remote CI/load/deployed checks were not run; read-only Docker daemon access failed in this shell. No approval request is pending.

Actions next:

1. Repository owner reviews intended source/docs/lockfile/migrations/contracts, excludes private files and creates an initial baseline commit; record its actual SHA and baseline checks. No commit was created on the owner's behalf in this planning task.
2. Existing developer owns core/session/retailer/UCP/controller, central main.ts, shared schemas, lockfile and migration sequence. Publish the narrow product adapter/type and missing/unavailable fixtures in a scoped commit. New developer takes separate branch/worktree from the reviewed baseline for pure product carousel/detail/known-variant selection/fallback, with new presentation/test files only. Integrate contract → presentation → controller; no full independence is claimed for unresolved commerce/Apps seams.
3. When implementation is authorized, begin M1 targeted safety/conformance corrections, then M2 shopping on working commerce. Test the pinned Apps candidate/session/resource bridge early; unavailable Claude/model/HTTPS setup remains an explicit acceptance gap while independent synthetic/presentation work continues.
4. Native sandbox payment and fulfillment follow their affected M4 contracts/tests. Keep server authority, duplicate/failure/lost-reply/pending reconciliation; mock polling/lookup need not force a webhook/inbox. M5 adds separate transfer; real Google wire compatibility needs an actual bridge/profile, not changed date strings.
5. Complete fresh checkout installation and real browser/host acceptance before claiming their gates. Public edge/ingress/retention/deployed security and real merchant/provider admission are later distinct requirements.

Readiness outcome: not yet ready for clone-based second-developer contribution because there is no shared commit. The minimum next action is a reviewed tested initial baseline, followed by the small product-contract commit and bounded presentation task; broad refactoring, full payment design and production setup are not prerequisites for that task.

## Checkout scope simplified — revision 4.2, 2026-10-03

Applied the user's current decision: MCP and MCP Apps use retailer-hosted checkout/handoff; UCP offers retailer-hosted checkout/handoff or native sandbox checkout. Removed Google-reference transfer, the separate platform-local basket requirement and planned Google-specific wire translator from the delivery scope. Product selection still precedes explicit add-to-retailer-cart actions.

Updated the production/phased plans, README, contribution guide, glossary, UI contracts, developer ownership, decision/cleanup/readiness assessment, retailer/UCP setup documents, response guidelines, implementation audit/status, release runbook and ADR 0009. Marked protocol research as historical reference where it describes removed scope. Removed the transfer milestone; current phases are M1 targeted corrections, M2 UCP shopping/handoff, M3 Apps spike/UI with hosted handoff, M4 UCP native sandbox checkout, M5 browser/host acceptance and subsequent release gates. No developer is assigned transfer or Google wire work.

Verification: checked current document links/milestone references and runtime source hashes against the preceding audit. Runtime tests were not repeated for this documentation-only scope change; the preceding 66-test result remains dated baseline evidence. No runtime feature, dependency, migration, configuration, commit or deployment change was made. Scope-check evidence is docs/evidence/2026-10-03-checkout-scope.json.

Actions next: use revision 4.2 for implementation and developer assignments. Prepare the reviewed baseline commit and bounded product-presentation contract as previously recorded, then implement M1 corrections and the retained hosted checkout journey. Native sandbox checkout belongs only to the UCP platform in M4. Google transfer/compatibility setup is no longer a prerequisite or pending task.
