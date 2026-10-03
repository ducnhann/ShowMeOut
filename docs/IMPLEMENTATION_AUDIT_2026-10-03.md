# Current implementation audit — 2026-10-03

Scope: revision 4.2. This is the actionable summary; [full dated audit](history/IMPLEMENTATION_AUDIT_FULL_2026-10-03.md) preserves the detailed matrix. [HANDOFF](../HANDOFF.md) owns current status; [phased plan](../SHOWMEOUT_PHASED_IMPLEMENTATION_PLAN.md) owns delivery criteria.

## M1 corrections completed locally

| Corrected behavior | Source evidence | Verified boundary |
|---|---|---|
| Another conversion key reuses an owned, unexpired, consistent requires_buyer checkout | apps/mock-retailer/commerce.ts; tests/ucp-commerce.test.ts; tests/guest-shopping.test.ts | Current cart revision is checked; one checkout/cart remains atomic. Same-key changed bodies conflict. Overlapping cart fields are ignored. Foreign/terminal/expired/inconsistent cases are denied; pending conversion recovers its original key. Reuse preserves expiry/continuation |
| Strict consumed retailer outcomes and reads | packages/contracts/commerce.ts; apps/api/retailer.ts; apps/api/operations.ts; tests/retailer.test.ts | Validate resource identity/linkage, status/revision/timestamps, safe integer VND money, quantities/totals and configured HTTPS handoff origin. Checkout update outcomes may omit the URL; create/read handoffs require it. Malformed post-commit replies stay unknown and recover through lookup without redispatch |
| Guest metadata and extension labels corrected | packages/contracts/ucp/manifest.json; scripts/lock-ucp.ts | Anonymous catalog/private guest commerce; Auth0 protects operators. Shopping-session bootstrap/header are application extensions; upstream artifact hashes unchanged |
| Placement explicitly distinguished from payment | apps/mock-retailer/hosted.ts; apps/api/ucp-commerce.ts; apps/demo-client/main.ts | Hosted review/order pages and UCP messages say no payment is collected or processed; valid unpaid placement retained. Native sandbox payment remains M4 |
| Duplicate voucher logic and assumed model default removed | apps/mock-retailer/commerce.ts; apps/demo-client/agent.ts; .env.example; scripts/demo.ts | Voucher replacement reuses existing discount logic; CLI requires explicit GEMINI_MODEL. Provider availability remains unverified; demo output describes its catalog-only scope |

This implements the selected demo policy in [protocol notes](PROTOCOL_RESEARCH_2026-10-03.md), not universal reuse of unfinished UCP statuses. Literal wire incomplete currently represents an expired handoff and is ineligible. No active literal-incomplete mock lifecycle, Apps resource, integrated chat or native payment was added.

## Retain

Public catalog, scoped guest ownership/admin separation, common apps/api/operations.ts, independent retailer HTTP, retailer price/voucher/stock authority, durable operation ledger/journal, hosted confirmation/polling, server-rendered HTML and meaningful safety fixtures.

No static runtime-import cycle was found across the inspected 44 app/package/script files; type-only references were excluded. Worker/mock reuse API infrastructure utilities without direct retailer-authority bypass. The actual parallel-edit obstacle is apps/demo-client/main.ts combining routes/controller/HTML: one developer owns integration. Normal guest CLI does not register legacy login; explicit account-bound options/tests remain useful.

## Planned scope gaps

M2 integrated UCP shopping chat/current product presentation/shared controller; M3 Apps resource/structured-result/private bridge and intended-host acceptance; M4 minimal native fulfillment/payment/review/receipt. Google Cart Transfer/local basket and Google-specific wire translation are not current gaps.

Product selection uses current known variant IDs and explicit add action. Cart totals stay backend-owned. Retailer revision remains internal; current UCP wire has no exposed retailer revision field. UI's proposed opaque state token is a future controller seam, not an existing wire field. Synthetic receipt is not actual email/full conformance. Polling or authoritative mock lookup is sufficient unless the selected provider demands callbacks.

## Evidence and remaining verification

Committed baseline f43032a matches the earlier 138-file/66-test snapshot. Cleanup changes remain uncommitted. Typecheck/contracts/demo and the full suite (68 passed, zero failed/skipped) passed; final conversion-field/model/message edits were followed by typecheck and 20 passing affected tests. [Cleanup evidence](evidence/2026-10-03-codebase-cleanup.json) records sequence and final source hashes; [baseline evidence](evidence/2026-10-03-onboarding-review.json) remains historical. Fresh install/remote CI, rendered browser/Claude Apps/private bridge, live model/provider and deployed safety acceptance remain unverified. [Guest acceptance](GUEST_SHOPPING_TEST.md) and [runbook](RELEASE_RUNBOOK.md) own those checklists.
