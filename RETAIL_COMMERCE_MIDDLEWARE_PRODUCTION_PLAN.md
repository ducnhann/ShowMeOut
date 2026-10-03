# ShowMeOut — retailer middleware and AI shopping delivery plan

**Revision:** 4.2  
**Verified/revised:** 2026-10-03  
**Status:** Audited planning baseline; revised features are not implemented.  
**Scope:** One mock retailer, public MCP for Claude, and our own UCP-speaking AI shopping platform. This document does not authorize production deployment.

This revision supersedes revision 3's required shopper OAuth and handoff-only demo scope. It adds MCP Apps on supported hosts and native sandbox checkout in our demo platform while retaining retailer-hosted handoff. The [revision 3 archive](docs/history/RETAIL_COMMERCE_MIDDLEWARE_PRODUCTION_PLAN_REVISION_3.md) preserves the previous file byte-for-byte. Measured pre-audit hashes and fresh verification are in [audit evidence](docs/evidence/2026-10-03-scope-audit.json); the older claimed baseline hash has an unresolved provenance gap and is not retrospectively certified here.

The [audit matrix](docs/IMPLEMENTATION_AUDIT_2026-10-03.md), [official protocol research](docs/PROTOCOL_RESEARCH_2026-10-03.md), [phased plan](SHOWMEOUT_PHASED_IMPLEMENTATION_PLAN.md) and [Shopping Agent Response Guidelines](docs/SHOPPING_AGENT_RESPONSE_GUIDELINES.md) are parts of this plan. Revision 4.2 applies the current checkout scope: MCP and MCP Apps use retailer-hosted checkout/handoff; UCP supports retailer-hosted checkout/handoff or native sandbox checkout. Google-reference basket transfer and a Google-specific wire translator are removed from delivery scope. See [decision/cleanup/readiness assessment](docs/PLAN_DECISIONS_AND_ONBOARDING.md), [contribution guide](CONTRIBUTING.md) and [two-developer ownership](docs/DEVELOPER_OWNERSHIP.md). Target requirements and executed evidence are separate.

## 1. Product scope and responsibilities

Connect retailers' approved catalogs and selected commerce capabilities to AI channels without replacing their commerce systems. Shopify Agentic Plan/Agentic Storefronts is a reference for merchants retaining their existing systems and connecting to AI channels. Shopify is not a dependency; retailers need not migrate to it. [Official Agentic plan](https://help.shopify.com/en/manual/intro-to-shopify/pricing-plans/plans-features/shopify-agentic-plan), [Agentic Storefronts](https://help.shopify.com/en/manual/online-sales-channels/agentic-storefronts).

| Component | Responsibility | Boundary |
|---|---|---|
| Middleware | Normalize approved data, expose capabilities, enforce access, orchestrate/recover requests, translate through adapters | No global buyer accounts, card vault, independent commerce rules/order truth, or checkout-hosting product for every retailer |
| Retailer commerce backend | Authoritative products/variants, current prices/inventory, vouchers, shipping/tax/fees/totals, carts/checkouts, orders and fulfillment | Mock retailer is this authority for the MVP; real adapters need validated contracts |
| AI platform | Conversation, discovery/selection, retailer-cart UI and UCP native sandbox checkout UI | Its login does not authorize access to a retailer buyer account |
| Payment provider/handler | Sandbox processing and server-verifiable payment outcome | Browser return URLs and model statements do not prove payment |
| Demo web app | Our AI platform simulation, structured agent controller, UCP backend, UI, private journal, redacted Developer view | It is not the retailer website; shopping uses UCP middleware, never retailer APIs/commerce databases directly |
| Mock retailer website | Guest/retailer-account flow and explicit purchase confirmation for handoff | Logically distinct even when sharing local deployment infrastructure |
| Minimal admin surface | Small form over current protected mapping/import/capability/shutdown APIs; environment/bootstrap supplies adapter endpoints and secrets | No full onboarding portal, generic workflow builder or new credential registry prerequisite |

**In scope:** public product search/listing/details, variant selection, retailer cart, vouchers, both checkout journeys, explicit confirmation, clearly labeled sandbox payment, minimal retailer-confirmed order status, MCP Apps plus text/link fallback, integrated UCP chat/shopping UI, and ownership/recovery/abuse protection.

**Out of scope:** real funds, raw card storage/collection by agents, middleware buyer accounts, account access by email, full financial/fulfillment/returns products, cross-retailer payment/settlement, guaranteed Gemini discovery/approval, exact Gemini UI replication, mandatory Shopify adoption, generic mapping/workflow builders, analytics/feed/crawler automation and production activation. Additional retailers can come later; carts/checkouts/credentials/orders remain separate per retailer. No cross-retailer charge is implied.

## 2. Audit baseline and explicit conflicts

Actual stack: strict TypeScript, Fastify, PostgreSQL, pnpm, server-rendered HTML, Node SQLite client journal, and an optional Gemini REST function-calling CLI. No React/Next.js stack is assumed. MCP SDK is `1.30.0`; there are no MCP Apps dependencies/resources. UCP is pinned to `v2026-08-25`, commit `cd78fb38e819de77d9b527d110476eccb876f1bd`, with 69 hashed artifacts.

On 2026-10-03, `pnpm check`, `pnpm contracts:check`, `pnpm test` (66 passed; zero failed/skipped) and `pnpm demo` passed. The restricted Windows shell could not launch tsx (`uv_os_get_passwd ENOMEM`); unmodified commands passed in the authorized normal shell. Tests use real local PostgreSQL/HTTP and injected model/browser/fault seams. They do not establish actual Apps rendering, current Claude guest acceptance, deployed TLS, provider payment, Google admission or full UCP conformance. Historical load results were not rerun.

Follow-up checks passed again (66 tests). Git is an unborn `master`, with an empty index, all project files untracked and one worktree. There is **no tested baseline commit** to give another developer. Source hashes match the earlier audit; this documentation review adds no runtime changes. A reviewed initial commit with recorded checks is an onboarding prerequisite; no commit is made during this task.

The seven-column [audit matrix](docs/IMPLEMENTATION_AUDIT_2026-10-03.md) records old requirements, actual symbols/endpoints/tests, status, changes and dependencies. Material conflicts:

| Documentation/code conflict | Revised treatment |
|---|---|
| Revision 3 §§8/10 and old phase gates require shopper OAuth; normal code uses public MCP and guest UCP | Public approved catalog plus scoped guest ownership; operator, service and buyer identities remain separate |
| Revision 3 §12 / ADR 0007 permit only retailer-hosted completion | Retain handoff; add platform-native sandbox UI using retailer-authorized completion |
| Revision 3 §12 says simulated payment controls exist; retailer says no payment is collected | Preserve valid unpaid placement; correct claims. Native sandbox payment is new functionality, not a reason to invalidate every unpaid/deferred order |
| Original phases require callbacks/inbox; code uses authenticated polling | Polling is acceptable for order/checkout status. Payment still needs verified server/handler evidence |
| Lock manifest says registered OAuth; normal entry points select guest mode | Authentication metadata is stale. Correct application metadata in M1 while preserving upstream schema bytes in this audit |
| Full UCP cart editing versus Google transfer-only support | Existing edit/cancel is a demo capability, not Google synchronization |
| UCP cart requires incomplete-checkout reuse; mock `create_checkout` and test expect conflict on another key | Separate conversion from request replay; define eligible status/owner/input cases and preserve uniqueness. The immutable prose does not enumerate every eligible status |
| UCP checkout requires confirmation email; no retailer receipt/outbox exists | Track conformance gap; add inspectable synthetic receipt behavior, no real messages required for demo |
| CLI has hardcoded default model; requested agent requires a verified configured model | Plan explicit model/provider configuration and controlled fallback; no model availability checked here |
| Old D criteria omit new Apps/chat/native-payment scope | Revision 4 D stays incomplete until its milestone evidence exists |

Old plans are archived; related historical documents are explicitly superseded where they conflict. Passing historical evidence remains valid for its own scope.

## 3. Architecture and sources of truth

```mermaid
flowchart LR
  Claude[Claude agent and supported Apps UI] --> MCP[MCP tools and UI resources]
  Demo[Demo chat and shopping UI] --> Client[Session controller and UCP client backend]
  Client --> UCP[UCP REST adapter]
  MCP --> Core[Shared ownership, catalog and commerce operations]
  UCP --> Core
  Core --> Catalog[Approved canonical catalog snapshots]
  Core --> Adapter[Configured retailer adapter]
  Adapter --> Retailer[Retailer commerce backend]
  Retailer --> Pay[Sandbox payment handler/provider]
  Buyer[Buyer on retailer website] --> Retailer
```

Both routes use the same ownership, operation and retailer seams. MCP UI does not bypass tools/access checks. The demo backend uses UCP HTTP, not middleware-domain imports, retailer calls or commerce DB access. Frozen schemas/validators can be shared.

| Area | Authority | Interpretation |
|---|---|---|
| Product/variant facts and source IDs | Configured retailer catalog source | Approved normalization, stable IDs and provenance; titles are not identity |
| Browsing price/stock | Timestamped canonical snapshot | Show currency/freshness, not a live-stock promise |
| Current price, stock and vouchers | Retailer commerce backend | Revalidate at relevant operations and final confirmation; ignore LLM/frontend amounts |
| Product selection | Platform session | Selection is not a mutation; Add selected products creates/updates the retailer cart through the controller |
| Retailer cart/checkout | Retailer state/revision | Map owned references; show confirmed outcomes and uncertainty |
| Shipping/tax/fees/totals | Retailer backend | Render offered choices/returned totals; undetermined fees remain undetermined |
| Guest ownership | Private capability plus active server authorization record | Session/profile/resource IDs alone are not proof |
| Buyer account/recipient | Retailer's validated account or guest requirements | Guest recipient data does not verify an existing account |
| Payment | Verified handler/provider server outcome | Checkout completion or page navigation is insufficient |
| Order/minimal status | Retailer checkout-to-order evidence | Order placed and payment confirmed are separate; no arbitrary history lookup |

Retain source authority, snapshot completeness/revision fences, quarantine, tombstones, stable IDs, safe rollback, 15-minute commercial expiry, 24-hour descriptive expiry and five-minute refresh. UI work must preserve those boundaries.

## 4. State, ownership and authentication

Distinguish three identity types:

1. **Retailer/admin credentials:** operator authorization for integration configuration; retailer backend credentials belong to that integration and stay server-side. Current admin requires verified issuer/audience/client/expiry, scope and signed permission. The legacy `/mcp` audience identifier does not require shopper login.
2. **Platform/service authentication:** authenticate AI callers only where the actual integration requires it. A UCP profile/`UCP-Agent` negotiates capabilities, not identity. Google documents optional service authentication; signed webhook/platform requirements must follow the selected contract, not a global assumption. A shared service credential cannot authorize arbitrary carts.
3. **Buyer authentication/authorization:** guest resource capability or validated buyer grant for private resources; retailer identity linking only for personal/account-linked capabilities. AI-platform login is not retailer login. No existing profile may be linked solely by an email string.

Approved public catalogs remain anonymous. Private cart/checkout reads/writes require the correct capability/grant, tenant, environment, protocol client, active access and resource validity. MCP transport session IDs, UCP profile URLs, cart UUIDs and trace IDs grant no ownership.

Current guest proof is 32 random bytes/43 base64url characters, hashed server-side and scoped, expiring after 24 hours. UCP browser proof uses Secure/HttpOnly/SameSite cookie plus CSRF; SQLite retains hashed identity/CSRF metadata, never raw cookie. MCP commerce requires private `shoppingSession`. Possession is delegation; losing the proof does not permit access as another owner. Hosted continuation expires after 30 minutes and redeems once after validated POST; GET previews do not place/redeem an order. Identified retailer buyers remain separate from guest cart owners.

UI and chat within one platform share one server-controlled resource/session context. Load confirmed state before mutations; serialize conflicting changes; retain stable operation/request keys and invalidate stale revisions. Apps widgets must receive/use ownership proof through supported authorized communication, not assumed iframe cookies. Verify reload, model/UI sharing and unsupported-host fallback in the early M3a spike before the full Apps UI. No automatic cross-protocol/cross-retailer resource transfer is implied. Guest lifetime limits public order access even where internal mappings retain seven-day history.

Retain body/process bounds, independent IP/session/client/tenant/mint/write quotas, shared dispatch limits, expiry, retained-history caps, audited shutdown, forced RLS and redaction. Edge DDoS/WAF and restricted origin ingress are external deployment gates. Retention/archive must preserve idempotency and uncertain history; caps cannot justify deletion or unsafe retries.

## 5. Minimum retailer adapter contract

Extend existing `RetailerCommerce` and finite `RetailerOperationSchema`; avoid a new generic SDK. These are **proposed internal obligations**, not invented UCP fields or universal retailer URL paths. Pasting a checkout API URL alone is not integration.

| Area | Minimum obligation | Existing / required extension |
|---|---|---|
| Identification | Stable retailer/product/variant IDs, explicit options, currency/minor units and provenance | Fixed source/IDs exist; options/specifications and explicit retailer labeling are incomplete |
| Price/availability | Validate variant/quantity against current authority; definitive stock/price conflict | Mock `priceLines` exists; inventory is boolean, not stock reservation/decrement |
| Retailer cart mapping | Preserve retailer/variants/quantities; return owned ID/revision/expiry and confirmed lines | Existing direct retailer-cart lifecycle is retained |
| Voucher | Accepted/rejected codes, backend reason, discount and totals | SAVE10 fixture exists; reasons generic, no temporal/eligibility rule model |
| Checkout creation/recovery | Stable key, atomic uniqueness, linkage/reuse, outcome lookup | Existing safety reusable; incomplete-checkout reuse needs correction |
| Checkout update | Validate revision/lines/codes/required fields/fulfillment; recompute totals | Lines/codes only now; shipping/tax/native information missing |
| Handoff | Allowed destination, expiry, safe redemption, purchase preservation/status | Existing hosted flow reusable; live browser acceptance open |
| Native completion | Revision-bound explicit confirmation, valid fulfillment, opaque verified payment reference and final validation | Missing; current UCP complete only reads/escalates |
| Order/status | Unique checkout mapping, minimal status, separate payment state | Placement/status exists; payment and later fulfillment absent |
| Retry/status channel | Declared guarantees/retention/deadlines; same-key changed-body conflict; delayed-commit-safe lookup; authenticated poll or verified callbacks | Durable mock uniqueness/polling exists; added payment needs authoritative handler/lookup; provider callbacks only when required |
| Configuration/capabilities | Named adapter/version, allowed URLs, secret reference, operation constraints and enabled/blocked reasons | Environment/admin JSON exists; minimal form planned, persisted onboarding registry deferred |

Retain immutable operation states `prepared → executing → succeeded / failed_confirmed / unknown_outcome`, expiry before dispatch, changed-input conflicts and lookup-only uncertain recovery. Not-found is not failure while delayed commitment is possible. Existing unique operation/checkout/order constraints protect existing effects; they do not prove future payment uniqueness.

Fulfillment and payment additions belong to retailer authority and the shared core, not UI/channel calculation. In M1, strictly validate currently consumed outcomes/reads before expanded mutation UI: requested identity/linkage, money/currency, known status/revision/expiry, lines/quantities/totals and allowed continuation URLs. Current passthrough/object checks are insufficient. Reject malformed results without inventing facts; a bad post-dispatch reply may mean unknown outcome and must not justify fresh-key redispatch. Tenant/retailer routing and credentials come from trusted configuration, never LLM arguments or arbitrary executable forms. Future payment/fulfillment contracts belong immediately before M4, rather than blocking M2 on their complete design.

For cart conversion, verify [the immutable normative sources](docs/PROTOCOL_RESEARCH_2026-10-03.md). Reuse only an owned eligible existing incomplete checkout; the current handoff-escalation mapping needs an explicit tested policy. Same request key with changed body still conflicts. Under a new conversion request, overlapping cart fields are ignored as required; different cart/owner, canceled/expired/completed checkout and changed stored cart snapshot are separate cases. Keep one-checkout-per-cart uniqueness; do not reopen terminal resources or create another effect.

## 6. Verified protocols and compatibility targets

Verified **2026-10-03**. Claim-specific official links, unavailable checks and conflicts are in [protocol research](docs/PROTOCOL_RESEARCH_2026-10-03.md). Pin artifacts; do not load caller-selected/mutable remote schemas at runtime.

| Layer | Version/reference | Planning consequence |
|---|---|---|
| UCP local specification/lock | `2026-08-25`, immutable commit above, 69 artifact hashes | Catalog/cart/checkout/discount fixtures pass; not full behavioral conformance, full Order, fulfillment or payment support |
| Google UCP profile/guides | Public standard and dated profile advertise `2026-04-08`; older `2026-01-23` guides retained | Historical reference only; Google compatibility is outside current scope |
| Google native checkout | Dated create/update/complete plus get/cancel/fulfillment/payment guides | Reference for platform UI simulation; quantity adjustment on Google surfaces is still described as forthcoming |
| MCP base / installed SDK | SDK `1.30.0`, latest supported wire `2025-11-25`; also 2025-06-18/2025-03-26/2024-11-05/2024-10-07 | Streamable HTTP/text tools pass; record actual host negotiated version in acceptance |
| MCP Apps | SEP-1865 `2026-01-26`, `io.modelcontextprotocol/ui` | UI resource/tool association, bridge, structured results and fallback are missing locally |
| Apps dependency candidate | ext-apps `1.7.5` peers SDK ^1.29.0 and compatible Zod; current `2.0.3` needs split SDK 2 packages | Pin compatible candidate and test, or explicitly migrate; no unpinned latest installation |
| Shopify Agentic reference | Current official help/developer docs | Existing-system model only. Checkout-auth pages conflict; exact reference behavior remains unverified |

**UCP-defined** is broader than **Google-supported**. **Demo-specific** full-cart editing, custom guest bootstrap and mock handlers must be labeled. **Shopify reference behavior** is not an integration contract for our retailers.

Local service inventory under `/ucp`: `POST /catalog/search`, `/catalog/lookup`, `/catalog/product`; `POST /carts`, `GET/PUT /carts/{id}`, `POST /carts/{id}/cancel`; `POST /checkout-sessions`, `GET/PUT /checkout-sessions/{id}`, `POST /checkout-sessions/{id}/complete` and `/cancel`. Discount is negotiated, not a fabricated `/voucher` endpoint. `POST /ucp/shopping-sessions` and `X-Shopping-Session` are ShowMeOut transport extensions; do not assume Google sends them. A future Google adapter needs an actual ownership bridge without undocumented caller requirements. Full Order capability is not advertised.

Pin affected official fulfillment/payment artifacts and independent fixtures before native capability claims in M4. Retain local 2026-08-25 unless a concrete incompatibility justifies migration. The demo uses the current UCP contract for hosted handoff and native sandbox checkout. Google-specific transfer, wire compatibility and admission are outside the current delivery scope. The demo controls product discovery through configured retailers. Google catalog/feed/identifier matching and program admission are separate; UCP search alone is not Google's discovery architecture.

Describe the app as **“a UCP shopping demo with retailer-hosted and native sandbox checkout.”** Endpoint publication does not grant Gemini discovery, approval, traffic or exact UI equivalence. Google admission, markets/payment eligibility and actual host/provider checks remain external gates.

## 7. Both checkout journeys

### A. Retailer-hosted checkout/handoff — MCP, MCP Apps and UCP

1. Browse/select known variants. Checkboxes select only; explicit Add selected products creates or updates the retailer cart through the channel controller and shared core.
2. Edit retailer-cart quantities and vouchers; render authoritative returned lines, totals and messages.
3. Request checkout using durable keys. The retailer creates or reuses an eligible owned incomplete checkout and returns its continuation URL/expiry.
4. Open the retailer website for required guest information or retailer login, review and explicit confirmation. Preserve the labeled no-payment placement path; sandbox payment additions remain separate M4 work.
5. Obtain minimal retailer-confirmed checkout/order status through authenticated polling and display payment separately.

This is the checkout path for MCP and MCP Apps. UCP offers this path alongside native sandbox checkout. Keep direct retailer-cart editing and original-key recovery; product selection does not require a separate platform basket or Google Cart Transfer flow.

### B. Platform-native sandbox checkout simulation

1. Start checkout in shopping UI. The demo backend calls verified UCP checkout endpoints; the adapter asks the retailer for authoritative session state.
2. Render returned lines, currency, discounts, totals, required information and fulfillment/shipping choices in the **demo platform** panel.
3. Send choices through UCP updates and render revised retailer totals. Undetermined fees stay undetermined until returned; the LLM invents no choices/rates.
4. Use a clearly identified sandbox/mock payment handler. Chat must not collect raw card data. Use sandbox selections or opaque provider references. A hosted provider payment page is a demo method, not an exact Google Pay replica.
5. Present final authoritative revision/total and require explicit buyer confirmation. Structured agent suggestions alone do not authorize completion. Validate ownership, expiry, review binding, current price/stock, fulfillment and payment reference server-side.
6. The retailer and handler establish payment/order outcome through server verification and durable uniqueness/reconciliation. UCP status reflects that authority; a success return page has none.

This journey is missing. Current `/complete` returns handoff escalation until retailer-hosted confirmation. Retain it for handoff mode; enable native completion only after contract/failure evidence exists. Purpose-limited native buyer data forwarding is minimized/redacted, not a middleware customer profile or card vault. Platform UI ownership does not relocate retailer commerce authority.

## 8. Sandbox payment/order lifecycle and failure handling

Current `completed` means a synthetic order was placed with **no payment collected**. Preserve that legitimate path where appropriate: unpaid/deferred orders are not automatically business defects. Exact pinned complete-request/payment-field conformance is separate from business validity. The new handler must be deterministic, labeled synthetic and incapable of real charges unless separately replaced by an authorized PSP sandbox.

Proposed internal payment states: `not_started`, `pending`, `confirmed`, `failed_confirmed`, `unknown_outcome` (internal names, not UCP wire enums). Keep retailer order placement/status separate. Sandbox payment confirmation is not a live payment. Authoritative mock-handler/server lookup can suffice. Add provider-specific webhook/inbox only when required; never trust redirect parameters. Google production order-update webhooks belong to real integration readiness.

Persist stable checkout/payment/order references and hashes before effects. One intended charge/order per confirmed revision must converge under duplicate completion/callbacks/restarts. Changed amounts/revisions require new review. Payment committed with order uncertain, or order placed with payment unknown, remains pending reconciliation; a new charge cannot repair uncertainty. Define bounded manual reconciliation for the mock. A full refund, settlement or compensation product is not a deterministic-demo prerequisite; do not claim a distributed transaction.

Cover invalid vouchers, changed prices, out-of-stock, invalid fulfillment, expiry, stale review, payment rejection/timeout, lost replies, duplicate/out-of-order events and concurrent two-instance calls. Browser/model claims must not change backend state. Use an inspectable synthetic receipt outbox for required retailer confirmations; no real email is needed for the demo, and neither actual email delivery nor full conformance is proved by that representation. Selected, added, checkout created, order placed and payment confirmed remain distinct.

## 9. MCP Apps and UCP platform UI

### MCP route

Plan product carousel (images/names/prices/currencies/retailer/availability/freshness), details/variant picker, selection checkboxes plus **Add selected products to cart**, cart editor, voucher feedback, checkout actions/links and minimal order status. Mutation success follows backend confirmation only.

Claude's official interactive-connector guidance excludes purchases/financial transactions in those connectors. Final payment/order confirmation stays on the retailer website or our separate UCP sandbox platform; do not promise buying inside Claude Apps. [Claude interactive connectors](https://support.claude.com/en/articles/13454812-use-interactive-connectors-in-claude).

Use verified `_meta.ui.resourceUri` association to a `ui://` resource with `text/html;profile=mcp-app`, resource CSP/permissions, validated `outputSchema`/`structuredContent` and meaningful text `content`. The App bridge provides `connect`, tool input/results, `callServerTool`, `readServerResource`, `updateModelContext`, `sendMessage` and `openLink`; these have distinct purposes. Do not invent window messages or fetch retailer APIs directly. Host may deny links; keep link/text fallback.

First run an early resource/rendering and authorized session-sharing spike with pinned ext-apps 1.7.5 and SDK 1.30.0 in a test host, then intended Claude. Peer range compatibility is not runtime proof. Test negotiated extension support, sandbox/CSP, proof sharing, lifecycle/reload and model/UI consistency before a large UI investment. Structured results/tool visibility are not secret or ownership boundaries. Apps iframe cannot assume access to host cookies/storage. UI-only tools still require the same session/access checks and shared core. Unsupported hosts receive facts, confirmed totals, recovery instructions and retailer links.

### UCP demo platform

Reuse current independent HTTP negotiation/client, validators, guest cookie/CSRF, SQLite journal, redaction, HTML cards and cart/voucher controls. In M2 add integrated natural-language chat with validated structured function calls, carousel/details/known variant selection, direct retailer cart, vouchers and hosted handoff/status. M4 adds UCP native sandbox panel/fulfillment/payment; hosted checkout remains an available UCP mode. Keep one mock retailer with explicit labels. Do not use MCP Apps mechanisms in this route.

The collapsible **Developer view** shows offered/negotiated capabilities, versions, redacted request/response, nonsecret current resource/revision/pending state and correlations. No raw guest proof/continuation/payment credential or buyer data. Show actual UCP failures, not hidden fallback commerce data.

Buttons/forms can skip an LLM turn, but use the same session controller/UCP dispatcher as chat. Refresh confirmed state after edits; agent must not act on remembered stale totals. Keep model/provider key server-side and enforce spend/turn/request limits. Configure a currently verified model; current hardcoded default is an audit gap. Deterministic scripted actions remain for repeatable tests. Model choice is not Google shopping-product approval.

[Shopping Agent Response Guidelines](docs/SHOPPING_AGENT_RESPONSE_GUIDELINES.md) govern our controlled instructions and response rendering. External agents receive advisory tool/resource guidance; backend rules enforce authorization/correctness.

## 10. Implementation to retain, modify, add or retire

| Action | Scope |
|---|---|
| Retain | Catalog/import/search/RLS; retailer HTTP seam; guest ownership; durable intent/idempotency/lookup recovery; journal; handoff/status polling; admission/shutdown; locked UCP artifacts and historical evidence |
| Modify | Shared/retailer contracts for fulfillment/native completion/payment; response validation; capability/config admin; options/images/specifications; versioned UCP translation; browser state/UI; read-only CLI into integrated structured agent controller; stale metadata |
| Add | Sandbox handler, confirmation/reconciliation/receipt tests; minimal admin configuration UI; MCP Apps resources/structured results/fallback; chat/UI synchronization; Developer view |
| Retire after replacement | Hardcoded unverified model fallback, stale current shopper OAuth instructions and false paid/Google-sync claims; preserve useful historical account-bound tests |

Retain useful legacy account-bound safety fixtures until justified to remove; do not discard tests merely for tidiness. No generic SDK/workflow engine or wholesale core rewrite is justified by this audit.

## 11. Milestones and external dependencies

The [phased plan](SHOWMEOUT_PHASED_IMPLEMENTATION_PLAN.md) defines incremental delivery: **M1 targeted existing-core corrections → M2 working UCP chat/products/cart/vouchers/handoff → M3 early Apps compatibility/session spike, then catalog/cart UI → M4 native sandbox checkout → M5 actual browser/host acceptance, followed by public release and real-provider gates**. Existing passing commerce is the foundation.

Next implementation is M1: accurate application metadata/no-payment claims, qualified checkout reuse and strict consumed retailer results with meaningful fixtures. Do not require every payment or production contract before shopping UI. The early M3a spike can run during M2 after its small resource/session seam is fixed. Keep custom MCP tools; controller orchestration may reduce user steps without replacing prepare/execute/recover or requiring UCP-over-MCP.

MVP stays bounded: one mock retailer, existing variant IDs and supplied structured facts, approved fixture images/fallback, finite retailer voucher/shipping rules, labeled synthetic inventory, minimal order status, deterministic payment and a small form over protected admin APIs. No promotion engine, reservations, global buyer accounts, full portal, settlement/refund product or generic workflow builder is required.

External dependencies: intended Claude host/session checks; configured current model/provider and private key; real retailer/third-party identities; persistent HTTPS setup, managed edge ingress, monitoring, deployed isolation/restore/load and remote CI. They remain unverified where setup is absent; continue unrelated synthetic modules. Authenticated polling remains the demo status channel; add callbacks only for a selected contract that requires them.

[Onboarding](CONTRIBUTING.md) requires a reviewed tested baseline commit, which does not yet exist. [Ownership](docs/DEVELOPER_OWNERSHIP.md) separates pure product presentation from common contract/controller/session changes; lockfile and migration sequence have one owner. Each milestone records commit/hashes, versions, executed checks, effect counts, redacted traffic, actual host/browser observations and remaining setup. Separate local demo, external-host, public synthetic release and real merchant/provider readiness. No production activation is authorized by this plan.
