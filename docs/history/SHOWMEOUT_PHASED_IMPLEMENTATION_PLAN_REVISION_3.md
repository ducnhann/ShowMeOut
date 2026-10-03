# ShowMeOut phased implementation plan

Date: 2026-09-18  
Baseline: `RETAIL_COMMERCE_MIDDLEWARE_PRODUCTION_PLAN.md`, revision 3  
Baseline SHA-256: `FBBCF5F310147443A589A7D73C92DCEB1D66C316BC80EF4E78B6BC46F86F9E93`  
Review decision: **Agree with revision 3 for capability set D; proceed with implementation planning.**  
Execution status: **Planned; no application code or runtime validation completed by this document.**

## 1. Re-evaluation and approval

Revision 3 is a feasible, coherent baseline for one shared middleware, a personally usable Claude MCP connector, and an independent UCP demo client backed by a separate synthetic retailer. I have no remaining architectural objection to that selected scope. The contract/authentication validation gate is part of the approved work, rather than an assumption that compatibility has already been demonstrated.

This decision supersedes the revision-2 hold in `SHOWMEOUT_PLAN_REVIEW_AND_AGENT_NOTES.md` for capability set D. The earlier review remains historical context. Live-retailer commerce, real payments, and Google admission retain revision 3's separate eligibility gates.

| Previous concern | Revision 3 resolution | Implementation evidence still required |
|---|---|---|
| R1: ambiguous mutations and duplicate effects | Retailer-enforced uniqueness; prepared MCP intents; deterministic UCP keys; unknown outcomes block unsafe resubmission | Concurrent and crash/recovery tests for every enabled write |
| R2: shopper ownership | Verified per-user principal, separate client grants, revocation policy, authenticated retailer handoff | Real auth integration and same-tenant, different-user/client denial tests |
| R3: catalog ordering and rollback | Explicit source authority, snapshot completeness, comparable revisions, activation fences, expiry and tombstones | C1–C10 fixtures from baseline Section 18.1 |
| R4: inconsistent scope/gates | One synthetic retailer and one REST profile; explicit D/L-read/L-commerce/G capability sets | D completion requires both real protocol routes; deferred work stays deferred |
| R5: internal versus provider freshness | Internal timestamps and expiry; provider publication deferred | Internal freshness tests now; provider-specific tests only when selected later |

The changed UCP decision is reasonable: implementing a protocol and obtaining Google's distribution access are separate activities. Google's guide still describes an onboarding/waitlist route. [Google UCP guide](https://developers.google.com/merchant/ucp/).

I checked the official UCP overview, catalog/cart/checkout bindings, discount extension, and checkout handoff behavior. The documentation supports the broad route design, including buyer escalation with a continuation URL. This does not replace locking artifacts and validating concrete messages. [UCP overview](https://ucp.dev/2026-08-25/specification/overview/), [checkout behavior](https://ucp.dev/specification/shopping/checkout/).

## 2. Deliverable and operating rules

The finished demo must show the same retailer-backed journey through two independently exercised routes:

`custom retailer JSON -> approved mapping -> canonical catalog -> search/detail -> cart/voucher -> hosted checkout -> retailer-confirmed status`

- Route A: the user's actual Claude account uses application-specific MCP tools.
- Route B: a separate demo client discovers the business profile and makes negotiated UCP HTTP requests.
- The synthetic retailer owns prices, stock, discounts, checkout, simulated order placement, and outcome persistence.
- Tenant/environment and principal/client/grant isolation apply from the first persisted slice.
- An optional LLM planner is not required. Begin with deterministic conversation actions backed by real UCP calls.

Use a working demo vertical of ordinary apparel/accessories, Vietnamese text, VND, and ultimately 30 products/60 variants. This is a replaceable fixture choice, not a retailer commitment. Start with one product/two variants to prove the first slice. Use local assets with documented usage rights.

Do not add CSV, analytics, tracking, Merchant Center, crawler tooling, native payments, a general connector SDK, or additional platform integrations to D. Do not choose a launch date until Phase 0 exposes actual setup dependencies and delivery capacity.

For every step, add only the persistence and tests needed by that behavior. A step is complete when its exit evidence exists, not when its folders exist. No live write capability is enabled by default.

## 3. Module responsibilities and interfaces

These are logical modules, not a requirement for separate packages or deployments. Keep shared decisions in the module that owns them; both channel adapters use the same application behavior.

| Module | Interface and responsibility | What stays inside its implementation |
|---|---|---|
| Access and capabilities | Resolve trusted request context; authorize an action/resource; report eligibility | Token validation, grant lifecycle, tenant resolution, scope/TTL checks, capability reasons |
| Catalog ingestion | Preview, approve, import, activate, and safely restore a mapping/catalog version | Finite transforms, source traversal, provenance, quarantine, authority and activation fences |
| Catalog query | Search and retrieve canonical product/variant observations | Vietnamese search normalization, stable-ID resolution, freshness filtering and pagination |
| Commerce and operation recovery | Prepare/execute/read/recover an immutable intent; read owned cart/checkout/status | Pending-intent rules, resource authorization, dispatch fencing, request hashes, outcome reconciliation |
| Retailer adapter | The catalog/commerce interfaces in baseline Section 5 | Source-field translation, authenticated HTTP, retailer revisions, error interpretation and declared retry guarantees |
| MCP adapter | Official MCP transport and finite tool schemas | Tool argument/result translation and protocol error handling |
| UCP business adapter | Discovered, negotiated, schema-valid UCP HTTP operations | Profile negotiation, composed schemas, wire errors, operation-key translation |
| Demo UCP client | Discover, query, mutate, recover and read status over HTTP | Persistent request/key journal, per-user client sessions, scripted planner and transport trace |
| Synthetic retailer | External source/commerce interfaces and hosted checkout | Business rules, independent durable state, atomic effects, continuation redemption and test-only faults |
| Durable work and diagnostics | Run bounded jobs; inspect progress/outcomes and safe traces | Job leases, retries, inbox/outbox delivery, cleanup, audit and redaction |

The demo client may share frozen protocol artifacts but must not import server translators, application services, or server-derived expected responses. Tests cross the same interfaces as callers. Fault injection belongs at the synthetic retailer/network seam, so tests can lose a response after a real committed effect.

Use the baseline's small workspace shape. Place the UCP lock under `packages/contracts/ucp/manifest.json` and refer to that single location consistently. Create `test-support` only when fixtures are actually shared. Keep retailer and middleware databases/roles separate, even when they share a development PostgreSQL instance. The demo client has no middleware database credentials.

## 4. Phase sequence

| Phase | Visible result | Depends on | Release boundary |
|---|---|---|---|
| 0. Validate contracts and access | Exact wire/auth/source contracts and executable feasibility evidence | Revision 3 | No capability advertised on assumptions |
| 1. First catalog slice through Claude | One imported product searchable in the user's Claude account | Phase 0 | Read-only connector |
| 2. Independent UCP catalog route | Demo client searches/details through negotiated HTTP | Phase 1 | Both read routes work |
| 3. Safe commerce through Claude | Cart, voucher, hosted checkout, and minimal status | Phase 2 | MCP commerce with proven recovery |
| 4. UCP commerce journey | Full demo conversation and genuine UCP trace | Phase 3 | Both commerce routes work |
| 5. Complete D and hand off | Reproducible deployment, safety evidence, recovery and setup guides | Phase 4 | D accepted; live capabilities remain separate |

Follow this sequence by default. Keep each numbered step reviewable; do not combine a new protocol, new business behavior, and unrelated infrastructure in one change. Security needed by an earlier slice is implemented in that slice, even if Phase 5 repeats it as a release check.

## 5. Phase 0 — validate contracts and access

**Purpose:** settle the few unknowns that could invalidate downstream work before building the application around them.

### 0.1 Lock protocol artifacts and capability coverage

- Resolve the selected UCP release to immutable upstream artifacts, including transitive schema references, service bindings, capability dependencies and licenses. Store hashes and version provenance. Do not infer every capability version from the overview date.
- Build a method/capability matrix from that lock: catalog search/lookup, cart operations, checkout operations, and discount extension. Include every mandatory operation of an advertised capability.
- Record required headers, transport security, error bodies, message/state semantics, and schema composition. Keep current web examples separate from immutable contract fixtures.
- Pin the MCP SDK/protocol combination and document its supported authorization flow. Record compatibility decisions rather than inventing precise package versions in this planning document.

**Check:** an offline validation command loads the archived schemas and accepts/rejects independently authored examples. Missing or incompatible artifacts keep the affected capability blocked.

### 0.2 Prove the hosted-checkout representation

- Construct valid examples for creating a checkout requiring buyer handoff, attempting completion before buyer review, cancellation, expiry, and completed retailer checkout with order reference.
- Verify required links/containers/payment configuration against the locked schemas and behavioral requirements. Do not invent a payment handler to satisfy an example.
- Specify how buyer review on the retailer UI changes authoritative status and how the protocol read exposes it. Model simulated receipt delivery using a test outbox wherever required by the locked contract.

**Check:** schema and transition fixtures pass; the pre-review complete request cannot place an order. Failure blocks checkout implementation until the contract choice is resolved.

### 0.3 Prove managed identity and grant lifecycle

- Select one managed provider based on a working MCP flow, not merely generic OIDC support. Register separate Claude, demo-platform, and retailer-browser clients as required by the provider.
- Establish audience/issuer validation, a stable per-user subject, independent client grants, refresh, revocation and renewed-consent behavior. Many access tokens do not contain a usable grant ID: specify the provider-backed mapping/introspection/event mechanism and revocation freshness policy explicitly.
- Verify browser identity binding, including pairwise subjects, without email matching. Keep credentials in server-side stores.
- Prove the user's Claude client can authenticate against a minimal public TLS MCP endpoint. Domain/account setup is external work only if unavailable to the implementing agent; report that exact dependency without substituting a local mock as proof.

**Check:** two test users are distinct, client grants do not share resources, revocation invalidates access under the documented policy, and browser handoff can identify the original principal. No private commerce proceeds on a shared service identity.

### 0.4 Lock the synthetic retailer contract and defaults

- Define `retailer-rest-v1`, customized field samples, complete snapshot evidence, revisions and explicit tombstones.
- Define mutation uniqueness scope, atomic operation/effect storage, outcome lookup, cart-to-checkout reuse, revision conflicts and callback signatures.
- Retain the baseline's defaults: 5-minute polling, 15-minute commercial expiry, 24-hour descriptive stale limit, cart 24 hours, checkout 30 minutes, order-status access 7 days, operation retention at least 7 days and retry window no more than 24 hours. Shorter backend validity always wins.
- Set a finite prepared-intent expiry and a cancellation mechanism for unsent intents. Distinguish business rejection, confirmed no-dispatch, unknown outcome, expiry and cancellation in the internal contract; map only valid values onto each protocol.
- Write the seven short decision records requested by baseline Section 20.1. Link to contracts rather than duplicating their full contents.

**Phase exit:** protocol fixtures, real auth evidence, retailer contracts and declared defaults exist. Each unresolved item has an explicit capability consequence. No production-readiness claim is made.

## 6. Phase 1 — first catalog slice through Claude

### 1.1 Bootstrap only the running slice

Create strict TypeScript workspace scripts, API/worker entry points, synthetic retailer, migrations and the smallest contract-validation/test setup. Pin runtime/dependencies and lockfile after checking compatibility. Use one selected HTTP framework; do not build framework-neutral wrappers around it.

Use PostgreSQL for durable jobs and state. Separate migration/runtime roles; establish tenant/environment composite relationships and transaction-local RLS context. Add request validation, secret references, safe traces, readiness and basic bounded request handling before publishing the endpoint. Add CI typecheck, contract/tests and secret/dependency checks appropriate to this code.

**Check:** clean setup and migrations succeed; two tenants and reused pooled connections remain isolated using the runtime role; a worker restarts and resumes a job without duplicating its effect.

### 1.2 Build the independent retailer catalog and approved mapping

Implement snapshot pages/current-item lookup with one product and two variants in the retailer's own state. Add finite field/enum/money transforms, sample preview, approval record, stable identity mappings, quarantine, complete-snapshot activation and a generation compare-and-set.

Start with an authenticated minimal form/config workflow. Preserve the active catalog when import fails. Do not add CSV or an arbitrary transform language. Schedule safe refresh below commercial expiry.

**Check:** repeat imports preserve IDs/content; truncated traversal cannot activate as complete or delete items; malformed data cannot replace valid data; a stale generation loses activation. Include VND integer conversion and invalid-money cases.

### 1.3 Query the catalog through the actual MCP client

Implement bounded search/detail with explicit snapshot age and stable variant IDs. Expose only the two catalog tools initially. Deploy a protected synthetic endpoint using the proven auth configuration and connect the user's Claude account.

**Check:** a Vietnamese query in Claude returns the imported product; detail traces to its source ID, mapping version and catalog generation. A denied tenant/token and an expired commercial snapshot produce the intended results. Record a redacted actual-client transcript and versions.

**Phase exit:** one product travels from customized retailer JSON to canonical catalog to the user's Claude. A local MCP test client is useful automation but does not satisfy this exit.

## 7. Phase 2 — independent UCP catalog route

### 2.1 Implement profiles, negotiation and UCP reads

Publish business/platform profiles. Implement only the locked catalog operations and advertise only their supported capabilities. Generic synthetic catalog reads are public, bounded, and rate-limited; the configured platform profile is negotiation metadata, not caller authentication. Keep MCP/admin authorization separate and require proper ownership before future private commerce. Validate negotiation, input and output against locally pinned schemas.

Profile fetches use the configured allowlist, bounded HTTPS requests, endpoint validation and SSRF protections. Enforce the locked transport minimum. For local integration tests, use trusted development TLS rather than claiming plain HTTP demonstrates transport compliance. [UCP cart REST transport requirements](https://ucp.dev/specification/shopping/cart/rest/).

**Check:** valid discovery/search/lookup/detail work; malformed profiles, unsupported versions/capabilities, foreign profile identities and unsafe URLs fail with protocol-valid errors.

### 2.2 Build the HTTP-only client and first demo screens

The independent web backend discovers the configured merchant, negotiates and makes public catalog UCP requests without shopper login. Add deterministic Vietnamese prompts/actions, product cards/detail, mapping preview and a redacted protocol inspector. A separate local model-driven agent may use the same UCP HTTP client; do not expose its paid model key through the public browser demo. Keep future commerce tokens and request journals out of browser storage.

**Check:** browser search produces observable UCP HTTP traffic. Prevent imports of server implementation modules and run the client without server database credentials. A middleware outage gives an actual error, not fallback synthetic results hidden in the UI. Independently authored response fixtures verify the client without copying server translation code.

### 2.3 Expand and verify catalog behavior

Seed the representative 30-product/60-variant catalog. Add 20 annotated search queries and complete C1–C10 coverage, including delta semantics through fixtures rather than a second connector. Exercise authority conflicts, reordered activation, tombstones, expiry, safe rollback and unordered-notification refetch behavior.

**Phase exit:** both read routes use the same canonical catalog; actual UCP discovery/HTTP exchange and Vietnamese relevance evidence are visible. Catalog safety is established before writes depend on these identifiers.

## 8. Phase 3 — shared safe commerce through Claude

### 3.1 Implement synthetic retailer writes and outcomes

Implement cart create/read/replace/cancel, voucher replacement, checkout create/read/update/cancel, operation lookup and minimal status. Retailer transactions own prices, inventory validation, discount rules, revisions, one-active-checkout linkage and durable operation outcomes.

Add deterministic business rejection and fault cases, especially commit-then-drop-response, delayed commit and concurrent revision changes. Test-only fault controls require test configuration and are unavailable in live adapters.

**Check:** each enabled write passes retailer-level M1–M6 and M10. Restart the retailer between dispatch and recovery. A lookup returning not-found while commitment remains possible is not final non-commit evidence.

### 3.2 Implement authorization and the shared operation module

Persist owned resource mappings and immutable operation intents before external effects. Add scoped preparation slots, request hashes, lease fencing, one unresolved mutation per resource, definitive failures and unknown-outcome recovery.

Recheck capability, grant, resource validity and expected retailer revision at execution, not only at preparation. Record terminal no-dispatch failures so abandoned intents do not hold a slot forever. Permit an explicit new lifecycle after completion/cancellation/expiry while retaining old operation evidence and never silently recreating expired resources.

Enforce the baseline's revoked-grant rule: reconciliation may read the outcome, but cannot redispatch a write that could create a new effect. A capability kill switch likewise blocks new writes while preserving permitted recovery. Cached operation results do not bypass current access checks.

**Check:** concurrency, changed payload, restart, stale lease, retry/TTL expiry, revoked grant and lost-result tests pass through the shared interface. Repeated preparations converge or conflict; a later intentional identical purchase remains possible.

### 3.3 Complete the hosted retailer flow and status synchronization

Implement the separate retailer checkout UI with original-user authentication, a short-lived single-use continuation reference and HttpOnly session. Do not redeem on link preview/GET alone; redeem after the authorized browser flow. Use CSRF protection and safe redirects; redact continuation values from logs, referrers and the protocol inspector.

Simulated buyer confirmation creates the order only inside the retailer. Signed callbacks enter a durable inbox before acknowledgement; a worker applies comparable revisions and binds checkout to order. Add authenticated polling for missed callbacks and uncertain outcomes. Report order placement separately from simulated payment/COD state.

**Check:** wrong user, copied/expired/replayed references, duplicate/out-of-order callbacks, invalid signatures, missed callbacks and browser claims cannot grant access or fabricate a completed purchase. A retailer test outbox records required simulated receipts without sending real messages.

### 3.4 Expose MCP commerce and finish the Claude journey

Add the baseline's finite `prepare_mutation`, `execute_mutation`, recovery and owned-resource tools. Provide concise tool instructions for checking pending/recent operations after lost responses. No free-form backend command or client-supplied authoritative totals are accepted.

Run the real Claude sequence: search, variant, cart, quantity change, valid/invalid voucher, hosted checkout, buyer confirmation, minimal status, reconnect and recovery. Keep commerce enabled only for the tested synthetic backend/grants.

**Phase exit:** Claude completes the retailer-backed journey and M1–M10 plus the identity/handoff matrix pass. An attractive tool transcript cannot substitute for durable effect counts and recovery evidence.

## 9. Phase 4 — UCP commerce and complete demo journey

### 4.1 Translate the locked cart, discount and checkout contracts

Implement every mandatory operation for the advertised capability set, routing writes into the existing operation module and retailer adapter. Translate UCP idempotency semantics without introducing MCP preparation fields into standard payloads. Keep protocol errors distinct from business outcomes.

Compose discount schemas only where negotiated. Reuse the retailer's cart-to-checkout linkage and revision handling. Cover checkout completion before buyer review, hosted handoff, cancellation and terminal result. Expose minimal outcome through the selected checkout contract; do not advertise the separate full Order capability.

**Check:** archived schemas and independent request/response fixtures pass in both directions, including required headers and unsupported states. A complete request before retailer buyer confirmation cannot create an order.

### 4.2 Add durable client execution and shopping UI

Persist the original UCP request and idempotency key in the demo client's own durable journal before network dispatch. Scope it to its user/client session. After reload/restart, recover the original request/result; do not mint a new key for uncertainty. Use standard resource reads when the resource ID is known, and only the locked retry rules otherwise.

Complete cart editing, voucher feedback, authoritative price changes, stock loss, cancellation, hosted checkout and status in the scripted conversation. Display internal recovery diagnostics separately from actual sanitized UCP messages. The demo client never queries private middleware operation tables/endpoints to supply shopping answers.

**Check:** drop a UCP response after retailer commit, restart both client and middleware, then recover one effect. Verify different-key duplicate checkout attempts still respect retailer linkage. Prove another client grant cannot reuse the owner's resource even for the same subject.

### 4.3 Compare both routes and finish presentation

Run equivalent business scenarios through MCP and UCP using their separately owned resources. Compare retailer-authoritative totals, validation and final states rather than requiring equal opaque IDs. Finish capability status, backend labeling, source transformation and trace inspection.

**Phase exit:** both complete journeys pass. Record exactly which protocol release, schemas, operations and failure fixtures were exercised. Use “validated against the locked contract” rather than an unsupported certification claim.

## 10. Phase 5 — release checks, reproducibility and handoff

### 5.1 Finish cross-cutting release checks

Run the complete baseline acceptance matrix against the release candidate. Include runtime-role RLS, pooled connections, workers, cross-client ownership, schema validation, SSRF, raw-body signatures, revocation, redaction, expiry and capability switches. UI basics include keyboard access, labels, focus after errors and explicit pending/disabled states.

Exercise two API instances for shared limits and concurrent writes if that deployment shape is used. A single-instance demo must declare that topology, but cannot depend on in-memory operation/job state for correctness. Implement shared limits using an existing deployment control or a bounded PostgreSQL mechanism; do not add Redis solely for a speculative cache.

### 5.2 Prove recovery and measure declared load

Test worker/API/retailer/client restarts, callback outage, dead-letter inspection, bounded replay and database restore. Restore into an isolated environment with dispatch disabled; reconcile persisted intents against retailer truth before permitting writes. Include the client journal and retailer uniqueness records in the recovery exercise.

Declare fixture data, hardware, concurrency and duration before measuring. Working D test workload: 10 concurrent scripted shoppers for 10 minutes with a background catalog refresh; revise if actual intended demo usage is higher. Report catalog p95 against the proposed 500 ms target and accepted callback processing against 60 seconds under that load. Report errors and recovery lag; do not turn these results into a production SLA.

### 5.3 Deliver the usable demo and evidence

Provide reproducible local setup, required environment-variable names without values, database/migration/seed commands, test commands, HTTPS deployment notes, actual Claude connection instructions and a Vietnamese demo script. Document fault controls, capability shutdown, unknown-operation recovery, restore and limitations.

Include an evidence index with release revision, lock hashes, test run results, redacted Claude transcript, UCP trace, fixture IDs, measured load and restore result. Screenshots supplement executable evidence. Mark external account setup or actual-client checks incomplete when not performed; never silently replace them with mocks.

**Phase exit:** every D criterion in baseline Section 19.1 has evidence. No unresolved security defect undermines a claimed guarantee. Live capabilities remain disabled until separately validated.

## 11. Acceptance coverage and execution status

Implementation has started with a local catalog slice. See [implementation status and evidence](docs/IMPLEMENTATION_STATUS.md) for completed work and outstanding gates. The table below defines acceptance requirements; it does not mark them complete.

| Baseline requirement | First implemented | Final evidence |
|---|---|---|
| Exact protocol/auth/retailer contracts | Phase 0 | Immutable lock, valid fixtures, actual auth smoke test |
| C1–C5 import consistency | Phase 1 | Repeat/import-failure/activation tests |
| C6–C10 deletion, authority, rollback, unordered data, Vietnamese search | Phase 2 | Catalog integration and relevance fixtures |
| M1–M6, M10 durable write safety | Phase 3 | Retailer and middleware crash/concurrency tests per write |
| M7–M9 prepared-intent recovery/new lifecycle | Phase 3 | Operation tests and real Claude recovery evidence |
| Principal/grant and hosted handoff matrix | Phases 0/3 | Two-user/two-client/revocation/continuation tests |
| Independent UCP profiles and catalog | Phase 2 | HTTP trace, schema fixtures, import/dependency restrictions |
| All selected UCP commerce operations | Phase 4 | Wire/state/error tests and persistent-client recovery |
| Same retailer truth across both routes | Phase 4 | Equivalent business scenarios with independent resource ownership |
| Deployed isolation, limits, recovery and usability | Starts Phase 1; release check Phase 5 | Runtime-role tests, restore, load results, setup guide |
| Complete D | Phase 5 | Both actual journeys plus the full evidence index |

Do not delay a security or correctness check until Phase 5 if its capability is already exposed. Retest shared operation behavior after protocol translation changes, but do not duplicate every domain test separately inside each adapter.

## 12. Instructions for the implementing agent

Read revision 3 and this plan together. The baseline defines product semantics; this file supplies execution order and acceptance evidence. If the baseline changes materially, reassess affected steps rather than quietly applying an old plan.

Begin with **0.1–0.4**, then deliver **1.1–1.3** as the first usable slice. Do not scaffold all modules or integrate an LLM before a real product can be found through Claude.

When a step finishes, report the visible result, checks run, evidence location, and next dependency. If an external prerequisite is unavailable, keep its dependent capability blocked and continue independent local checks. Never declare D complete without the user's actual Claude connection and the independent UCP journey.

The source plan is unchanged. Local implementation now exists as recorded in the evidence index. Hosting, managed accounts, real retailer contracts, the actual Claude connection and complete D acceptance remain pending.
