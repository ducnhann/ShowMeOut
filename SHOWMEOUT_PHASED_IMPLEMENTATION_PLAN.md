# ShowMeOut phased implementation plan — revision 4.2

**Updated:** 2026-10-03  
**Scope:** Refines [revision 4](RETAIL_COMMERCE_MIDDLEWARE_PRODUCTION_PLAN.md); planning only. Existing behavior is retained.  
**Status:** Baseline commit f43032a matches the passing source snapshot; none of the new feature milestones below is complete. See [onboarding readiness](docs/PLAN_DECISIONS_AND_ONBOARDING.md).
**History:** [Revision 3](docs/history/SHOWMEOUT_PHASED_IMPLEMENTATION_PLAN_REVISION_3.md) is preserved byte-for-byte; historical phase completion does not satisfy the expanded scope.

Use the [implementation audit](docs/IMPLEMENTATION_AUDIT_2026-10-03.md), [immutable protocol research](docs/PROTOCOL_RESEARCH_2026-10-03.md), [response guidelines](docs/SHOPPING_AGENT_RESPONSE_GUIDELINES.md), [contribution guide](CONTRIBUTING.md), [UI contracts](docs/UI_CONTRACTS.md), and [developer ownership plan](docs/DEVELOPER_OWNERSHIP.md).

## Delivery sequence

**Checkout scope:** MCP/MCP Apps uses retailer-hosted checkout/handoff. UCP supports either retailer-hosted checkout/handoff or native sandbox checkout. Google-reference basket transfer is removed.

Retain public catalog access, private guest ownership, the common MCP/UCP operations, independent retailer HTTP, durable idempotency/recovery, client journal, hosted checkout, authenticated polling and server-rendered HTML. Keep custom MCP prepare/execute/recover tools. A controller can combine their steps without replacing the core or requiring UCP-over-MCP.

| Milestone | Incremental result | Dependencies and scope |
|---|---|---|
| M0 preparation | Reviewed, committed, tested baseline; bounded presentation contract and ownership | Baseline commit exists; narrow presentation adapter and second-machine setup remain outstanding |
| M1 targeted corrections | Accurate metadata/no-payment claims, qualified checkout reuse and strict consumed retailer results | Existing core; meaningful regression/invalid-result fixtures before affected changes |
| M2 UCP web journey | Chat, product carousel/detail/variant selection, existing retailer cart, vouchers and hosted handoff | M1 for new mutation UI; pure product presentation can proceed against the catalog contract after M0 |
| M3a early Apps spike | One resource renders; authorized model/widget private state sharing and fallback work | Existing SDK plus pinned compatible Apps candidate; test host first, intended Claude client next; before a large Apps UI investment |
| M3b Apps shopping UI | Catalog, selection, cart/voucher assistance, recovery/status and checkout handoff | Successful M3a for the supported host; M1 safety corrections; reuse suitable M2 presentation |
| M4 native sandbox checkout | Minimal fulfillment, retailer totals, explicit review, deterministic payment and confirmed order | Existing M2 journey; pin affected fulfillment/payment contracts and fixtures immediately before this feature |
| M5 acceptance and release gates | Rendered browser/host acceptance, then public release, then real merchant/provider readiness | Distinct gate levels below; external setup cannot be replaced by local fixtures |

This is an incremental sequence, not a requirement to design every future payment or production system before M2. The early M3a spike may run during M2 once its small session/resource contract is fixed. Parallel work follows explicit file ownership rather than having both developers edit the central controller.

## M1 — targeted existing-core corrections

**Status — 2026-10-03:** implemented locally in the uncommitted code cleanup. Full suite: 68 passed; final edits: typecheck and 20 affected tests passed. See [current audit](docs/IMPLEMENTATION_AUDIT_2026-10-03.md) and [verification sequence](docs/evidence/2026-10-03-codebase-cleanup.json). Requirements below remain the maintenance/acceptance contract. M2–M5 remain planned.

**Deliver:** bounded corrections to current behavior, not a rewrite or payment subsystem.

- Correct application-owned metadata in `packages/contracts/ucp/manifest.json` and misleading current claims. Preserve all locked upstream artifact bytes/hashes. Mark `/ucp/shopping-sessions` and `X-Shopping-Session` as ShowMeOut extensions. Public MCP/catalog remains anonymous; carts remain privately owned. A Google ownership bridge is future explicit work.
- Separate matching-key/body replay from conversion using another key. At the immutable UCP commit, cart conversion requires reuse of an existing incomplete checkout; see the exact source/status qualifications in [research](docs/PROTOCOL_RESEARCH_2026-10-03.md). Keep the unique checkout/cart relationship. Define literal incomplete and the demo's handoff-escalation eligibility explicitly; do not generalize to every nonterminal status. Canceled, expired, completed, foreign-owned, changed-input and pending-conversion cases have distinct fixtures/policies.
- Validate all consumed retailer outcomes/reads at the HTTP boundary: requested identity/linkage, known status, safe revision/expiry, integer money/currency, lines/quantities, totals and allowed continuation origin. Malformed data must not become a successful commerce result. A malformed response after dispatch may conceal a committed effect: preserve unknown-outcome recovery instead of declaring safe failure/retrying with a new key.
- Keep the valid synthetic no-payment order flow. Label order placement separately from payment; unpaid/deferred orders are not automatically defects. Native payment and stricter complete-contract conformance are separate work/claims.

**Acceptance:** existing guest/admin separation, foreign/expired denials, original-key recovery, MCP/UCP totals, polling, one checkout/order constraints and all unaffected tests pass. New tests cover eligible conversion under another key, same-key changed body, terminal/foreign cases, ignored overlapping cart fields, invalid retailer responses and no false paid claim. No new capability is advertised prematurely.

## M2 — working UCP web shopping journey on current commerce

**Deliver:** an end-to-end UCP web journey before native payment.

Reuse `apps/demo-client` HTTP negotiation/validators, guest cookie/CSRF, SQLite request journal, current cards/forms, retailer cart/voucher/checkout dispatcher and redacted inspector. Integrate a controlled shopping conversation, current product/variant IDs, a carousel/detail picker, explicit add action, direct retailer-cart editing, voucher feedback and hosted checkout link. One mock retailer is sufficient; identify it explicitly. Retain the bundled image fallback; add only approved fixture images. Display structured options only when supplied; do not parse titles into invented commercial attributes.

Buttons and model actions use one server-owned session/controller. Selection does not mutate a cart. Controller orchestration retains prepare/execute/recover and stable keys. Confirmed edits refresh both UI and model context; unknown outcome blocks conflicting fresh mutations. Enforce structured arguments, turn/spend limits and a verified configured model server-side. Deterministic scripted/injected-model checks support offline development; they do not prove provider availability.

**Acceptance:** real middleware/UCP traffic for search/detail → selected current variant → cart edit → valid/invalid voucher → authoritative totals → retailer guest/account handoff → unpaid placed order/status. Foreign ownership, stale state and lost reply remain safe. Chat facts match tools; Developer view is redacted. Keyboard/mobile rendered acceptance is recorded later in M5. Add a minimal admin form over existing protected APIs with the current environment/bootstrap supplying credentials; an adapter registry/secret-management portal is not a prerequisite.

## M3 — early MCP Apps spike, then shopping UI

**M3a:** test pinned `@modelcontextprotocol/ext-apps@1.7.5` with installed MCP SDK `1.30.0` before considering migration. Its peer range is only a reason to test. Pin any actual dependency/lockfile change in a separate implementation commit; none was installed during this review.

Prove one `ui://` HTML resource, `_meta.ui.resourceUri` association, structured results/output schema and useful text fallback in a test host. Check CSP/rendering/bridge, denied capabilities, reload, authorized widget/model private-session sharing and cross-owner rejection. Then run the same bounded spike in the intended Claude client and record actual host/negotiated versions. Do not assume iframe access to browser cookies or use structured results as a secret channel. If Claude setup is unavailable, keep the real-host result unverified and continue unrelated UCP presentation.

**M3b:** build catalog carousel/detail/variant selection, checkboxes plus Add selected products, cart editor, voucher feedback, recovery/status and checkout handoff against the proven bridge. Keep custom commerce tools and text/link fallback; no UCP-over-MCP requirement. Claude interactive connectors exclude purchases/financial transactions: final order/payment confirmation stays on the retailer website or separate UCP platform.

**Acceptance:** real server tools/resources, confirmed state shared between model and widget, safe reload/uncertainty, unsupported-host fallback, no secret leaks and no promised in-Claude purchase. A browser form alone is not Apps evidence.

## M4 — native sandbox checkout

**Deliver:** native checkout in our UCP platform with the smallest retailer-owned lifecycle.

Immediately before implementation, pin the applicable fulfillment/payment artifacts and independent valid/invalid fixtures. Define a finite shipping-choice/fee policy, required buyer fields, integer totals/currency, revision-bound final review and deterministic mock payment methods. Keep boolean synthetic inventory with clear labels; a reservation/decrement system is not required. No promotion engine, global buyer account, refunds/settlement product or universal compensation framework is required.

The retailer/mock handler verifies payment server-side. Persist stable payment/order references before effects; duplicate completion, lost reply, failure and restart converge without another charge/order. Pending payment or order uncertainty remains pending reconciliation; never repair it with a fresh charge. Define a bounded manual reconciliation outcome for unrecoverable mock cases. Polling/server lookup is sufficient when authoritative; add a webhook/inbox only if the selected provider requires it. Google production order-update webhook requirements remain an external gate.

Render backend fulfillment choices/recomputed totals, explicit final confirmation, separate payment/order status and an inspectable synthetic receipt/outbox. This representation does not prove real email delivery or full UCP conformance. Keep the existing no-payment hosted option where appropriate and its truthful label.

**Acceptance:** UCP platform → middleware → retailer/handler → authoritative payment/order result. Invalid fulfillment/voucher, stock/price change, stale review, expiry, payment rejection, timeout, committed lost reply, concurrent completion, duplicate delivery and restart preserve declared effect counts. Raw card data never enters chat. A return page/model response does not prove payment.

## M5 — separate acceptance and readiness levels

| Gate | Required evidence | What it does not establish |
|---|---|---|
| Local demo acceptance | Passed affected/full tests, actual local HTTP/protocol traffic, deterministic model/payment fixtures, effect counts and rendered browser/keyboard/mobile journeys | Real Claude Apps, live model/provider, Google admission or production readiness |
| External-host acceptance | Intended Claude Apps spike/UI/fallback and session behavior; configured model; actual browser hosted/native journeys, revisions and redacted observations | Public ingress safety or real merchant/payment eligibility |
| Public synthetic release | Reviewed immutable commit, remote CI, safe deployment config, managed edge/ingress, tuned quotas, monitoring, retention/recovery, deployed RLS/TLS/restore/load evidence | Real funds, merchant/provider contracts or full UCP conformance |
| Real merchant/provider readiness | Verified actual APIs/identity/signatures/ownership bridge, required webhooks/receipts, markets/admission, live capability/effect guarantees and operator setup | Achieved by publishing a demo endpoint or synthetic receipt |

Record unexecuted setup honestly and continue independent modules when an external dependency is unavailable. Each milestone records source commit/hashes, versions, executed checks, authoritative effect counts, redacted traces and remaining human actions. Expanded demo scope stays incomplete until its UI/journey acceptance exists; production gates are subsequent work.
