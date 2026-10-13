# ShowMeOut — current handoff

Updated 2026-10-12. Read this file first, then load only the reference needed for the task. [Archived log](docs/history/HANDOFF_THROUGH_REVISION_4_2.md) contains earlier progress; it is not current instructions.

## Current scope

- **MCP and MCP Apps:** public catalog, privately owned guest cart/vouchers, retailer-hosted checkout/handoff and confirmed status.
- **UCP:** the same shopping core, with retailer-hosted checkout/handoff **or native sandbox checkout**.
- One mock retailer. The MCP Apps view (product cards, cart, retailer checkout handoff) is implemented and passed a first live Claude web run on 2026-10-12 ([Claude acceptance](docs/CLAUDE_APPS_ACCEPTANCE.md)). Native sandbox checkout and integrated shopping chat are planned, not implemented. Google-reference transfer/local basket and Google wire integration are outside scope.

The current plans are revision 4.2. [Phased plan](SHOWMEOUT_PHASED_IMPLEMENTATION_PLAN.md) defines delivery/acceptance; [architecture plan](RETAIL_COMMERCE_MIDDLEWARE_PRODUCTION_PLAN.md) defines product boundaries.

## What works

Anonymous MCP/catalog access; guest-owned MCP/UCP carts, SAVE10 voucher and hosted checkout; retailer guest recipient form or optional retailer account; explicit retailer review; one synthetic order; authenticated status polling. SALE10 is rejected. Completion means **order placed with no payment collected**.

Both protocols use the common operations/ownership core and independent retailer HTTP adapter. Preserve retailer-authoritative prices/stock/totals, forced RLS, durable idempotency, lookup-only unknown-outcome recovery, client journal, expiry/CSRF, quotas and operator shutdown controls. Operator Auth0 remains protected; shoppers do not need Auth0. Private resource IDs/profile URLs do not prove ownership.

## Next implementation

1. **M1 completed locally:** qualified checkout reuse, strict retailer HTTP result validation, accurate guest metadata/extensions and no-payment labels. Duplicate voucher logic and the CLI model default were removed. [Current audit](docs/IMPLEMENTATION_AUDIT_2026-10-03.md) records behavior and checks; cleanup is now committed as daf4819.
2. **M2:** integrated UCP chat/products/known variants/retailer cart/vouchers/hosted handoff on current commerce.
3. **M3:** Apps view for catalog/cart assistance and hosted handoff is done (`df6a662`, `5377c14`); the view never holds the shopping session, changes go through Claude's tool calls. Since then: view tools declare an `outputSchema` (the SDK validates every display result), all tools carry titles/annotations, the view shows loading, cancelled and readable error states, and the API writes one secret-filtered JSON log line per request (route pattern, status, ms, request ID, MCP method/tool name, error codes; never arguments, queries or credentials). One session keeps one cart (2026-10-13): catalog tools take the optional session, `get_active_cart` reads the open cart, MCP `create_cart` is refused with `active_cart_exists` while one is open, and `search_products` takes up to 5 `queries` in one grouped result ([Claude acceptance, lượt 3](docs/CLAUDE_APPS_ACCEPTANCE.md)); tested locally, not yet on Claude. Synthetic marketplace data (G2): 2-3 sellers per product as separate offers, explicit size/colour, delivery estimates, retailer-side bundle promotions (`promotions` on the cart, included in the discount; shipping is not in totals), public synthetic product illustrations; see [retailer contract](docs/RETAILER_CONTRACT.md). The view was then redesigned as a shopping-app card (swipeable product rows, detail screen with size/colour/seller, seller-grouped cart with pictures, "order placed" screen, locally drawn illustrations; [Claude acceptance, lượt 5](docs/CLAUDE_APPS_ACCEPTANCE.md)); tested with a fake host and in Chromium, not yet on Claude. The look was then redone (ink-and-yellow palette, plain size buttons, receipt-style cart, "Quay lại cửa hàng" on the order-placed screen) and all view-to-host traffic was split into `notification` / `tool_call` / `prompt` events; `pnpm dev:view` runs a local sandboxed host with an event log ([UI notes](docs/MCP_APP_UI.md), [lượt 6](docs/CLAUDE_APPS_ACCEPTANCE.md)); search now matches word starts only (`packages/contracts/search.ts`; a seller code inside a variant id used to make "ao" match every offer of Tiệm Áo Phố), the view has its own search box and shop page so one frame does the work, an empty search stops (hint to the model, no retry) and every screen has "Quay lại cửa hàng"; the `@modelcontextprotocol/ext-apps` package is not adopted yet (reasons in the UI notes). Remaining: stable hosting per the [deployment plan](docs/CLAUDE_MCP_DEPLOYMENT_PLAN_2026-10-10.md), a route-filtered retailer tunnel/gateway, and a second Claude run to confirm the new states. Claude purchases are outside this path.
4. **M4:** UCP native sandbox fulfillment/totals, explicit review, deterministic server-verified payment and order; preserve duplicate/lost-reply/pending reconciliation.
5. **M5:** actual browser/host acceptance, then separate public-release and real-provider gates.

Existing developer owns core/session/controller/shared contracts, main.ts, dependencies and migrations. Second developer's bounded first task is pure product presentation/variant selection/fallback after the narrow type/fixtures are published. See [ownership](docs/DEVELOPER_OWNERSHIP.md) and [UI contracts](docs/UI_CONTRACTS.md).

## Baseline and verification

Current committed cleanup: `daf4819ac01ddd66774482be54118b01a5692142`; UCP byte-preservation fix: `ff20fdb`. Original baseline `f43032aa5fd915974386517318acc5f4df2c0753` retains the earlier 138-file snapshot.

The committed `.gitattributes` fix preserves all 69 locked artifact files verbatim without changing their manifest hashes. The Git staging/LF/CRLF round-trip regression passes; see [checkout requirements](CONTRIBUTING.md).

Subsequent CI failures are fixed locally: operation preparation and execution acquire the shopping advisory lock before row locks, eliminating a reproduced concurrency deadlock; cold PostgreSQL restore creates only the destination parent before copying, avoiding `ERR_FS_CP_EEXIST`; the release suite disposes each resource once and stops dependent tests after failed restore setup; journal close is idempotent. Added deterministic lock-overlap and repeated-close regressions. `pnpm check`, `pnpm contracts:check`, `pnpm test` (**70 passed; zero failed/skipped**) and `pnpm audit --prod --audit-level high` (no known vulnerabilities) pass on Windows Node 22.14.0. These changes are uncommitted; a remote Linux CI rerun remains pending.

The committed baseline passed 66 tests; [baseline evidence](docs/evidence/2026-10-03-onboarding-review.json) retains that snapshot. The uncommitted code cleanup passed `pnpm check`, `pnpm contracts:check`, `pnpm test` (**68 passed; zero failed/skipped**) and `pnpm demo`. After final conversion-field/model/message edits, typecheck and 20 affected tests passed again. [Code cleanup evidence](docs/evidence/2026-10-03-codebase-cleanup.json) records the exact verification sequence and final source hashes. Tests use local PostgreSQL/HTTP and injected browser/model seams; actual browser/Claude/provider acceptance remains unverified. Node 22.14.0/pnpm 11.19.0 were used; Windows tsx checks required the authorized normal shell because the restricted shell failed with `uv_os_get_passwd ENOMEM`.

## Setup and human checks still needed

Fresh-checkout installation/remote CI, persistent Docker/HTTPS setup, current guest browser acceptance and live configured model remain unverified. Claude web catalog/cart/voucher/checkout/status and Apps rendering passed once over temporary tunnels (`pnpm dev:claude`); stable hosting, two-guest isolation and recovery on real Claude are not yet verified. Follow [guest acceptance](docs/GUEST_SHOPPING_TEST.md). UCP browser starts before API/live stack so its profile is reachable; ports are API 3100, retailer 3101, browser 3200. `dev:live` replaces disposable databases; persistent restart acceptance uses retained services.

Public traffic needs managed edge/ingress protection, monitoring, tuned quotas and retention/recovery. Application rate limits do not establish DDoS readiness. Real retailer identities/payment/admission need actual contracts and setup. Record blocked setup precisely and continue independent authorized work; preserve pending approvals and user services/configuration.

## Read only when needed

| Task | Reference |
|---|---|
| Install/run/environment/DB | [CONTRIBUTING](CONTRIBUTING.md) |
| Completed core corrections and remaining gaps | [implementation audit](docs/IMPLEMENTATION_AUDIT_2026-10-03.md) |
| Retailer operations/authority | [retailer contract](docs/RETAILER_CONTRACT.md) |
| Protocol/reuse/Apps compatibility | [protocol notes](docs/PROTOCOL_RESEARCH_2026-10-03.md) |
| Agent/controller responses | [response guidelines](docs/SHOPPING_AGENT_RESPONSE_GUIDELINES.md) |
| Restore/shutdown/public release | [runbook](docs/RELEASE_RUNBOOK.md) |
| Domain terms | [glossary](CONTEXT.md) |

## Latest documentation maintenance

Recorded the subsequent code cleanup in current status, plans, retailer contract and model setup. The earlier documentation-only cleanup and archives remain in [documentation cleanup evidence](docs/evidence/2026-10-03-documentation-cleanup.json); that record predates the runtime changes.

Next action: decide on stable hosting for the Claude connector (deployment plan step 4); before public use restrict the public retailer tunnel to checkout/order/policy routes. Rerun remote CI. When feature work is requested, publish the small presentation adapter/fixtures before M2. M3/M4 remain planned. Keep future handoff updates in these current sections; place long chronological evidence in history.
