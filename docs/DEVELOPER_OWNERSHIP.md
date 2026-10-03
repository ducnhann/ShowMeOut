# Two-developer ownership and integration plan

**Reviewed:** 2026-10-03. This is an assignment proposal against the inspected source, not a claim that two developer branches or stable cart/Apps interfaces already exist. Follow [contribution setup](../CONTRIBUTING.md), [UI contracts](UI_CONTRACTS.md) and [readiness/cleanup](PLAN_DECISIONS_AND_ONBOARDING.md).

## Actual module boundaries

| Responsibility | Current files | Dependency boundary / observation |
|---|---|---|
| Shared executable contracts | `packages/contracts/catalog.ts`, `commerce.ts`, `errors.ts`, `admission.ts`; `packages/contracts/ucp/{commerce,validate,remote,fixtures}.ts`, manifest/artifacts | Finite internal commands and pinned wire schemas; no new presentation/payment runtime types exist yet |
| Shared commerce/session core | `apps/api/operations.ts`, `guest-shopping.ts`, `commerce-controls.ts`, `db.ts` | Both protocol routes call common prepare/execute/read/recover; core owns scope, grants/ledger/dispatch. Guest module's reference back to operation owner is type-only, not a runtime cycle |
| Retailer adapter | `apps/api/retailer.ts` | Authenticated bounded HTTP to independent retailer; result validation needs M1 correction; no direct retailer table reads |
| Mock retailer/hosted authority | `apps/mock-retailer/{commerce,hosted,server,admission,main}.ts`; retailer migrations | Owns prices/boolean stock/vouchers/cart/checkout/order and guest/buyer info. Its main entry imports the API's DB-pool utility, not commerce authority |
| MCP tools/transport | `apps/api/server.ts`, `mcp-commerce.ts` | Catalog public; optional guest tools use common core. Apps/resource presentation is absent; planned seam must not bypass ownership |
| UCP protocol | `apps/api/ucp.ts`, `ucp-commerce.ts` | Profile/negotiation/catalog + nine commerce operations; frozen artifact validation and common core. Custom bootstrap/header is separate |
| Demo controller/UCP client | `apps/demo-client/{main,ucp,commerce,guest,journal,auth,agent}.ts` | Independent HTTP/validator boundary, own SQLite journal and guest cookie; no imports of API commerce or retailer DB. CLI agent is currently read-only |
| Demo shopping/native UI | `apps/demo-client/main.ts`, `product-placeholder.svg` | Existing HTML/cards/forms/styles and routes in one central file; native UI and separate reusable presentation directory are absent |
| Catalog import | `apps/worker/{jobs,main}.ts`; middleware migrations | Worker uses API DB/catalog/retailer utilities; API server imports job enqueue. No static runtime import cycle was found |

A static relative-import scan covered 44 app/package/script TypeScript files, excluded type-only edges, and found no cycles. Dynamic reads were inspected: demo loads the same DB utility; local-postgres loads the platform dependency. This is a bounded source inspection, not proof against every possible runtime dependency. Cross-directory utility reuse is real but does not obstruct the proposed pure-presentation assignment; moving it for aesthetics is deferred.

The concrete coupling obstacle is `apps/demo-client/main.ts`: it currently owns routes, session use, commerce action handling and HTML. Giving both developers that file would create conflicting work. Plan only a small renderer insertion during integration, owned by one developer; do not refactor the whole app first. Existing browser Auth0 routes register only with `options.login && !options.guestShopping`; normal CLI supplies guest configuration instead. Direct legacy options/tests remain legitimate reachable paths and are retained.

## Assignment

Choose UCP product presentation first for the new developer. It has an existing validated catalog shape and no unresolved Apps private bridge or native payment dependency. MCP Apps presentation is a later bounded assignment after M3a. This choice preserves the full Apps and native scope while reducing initial coupling.

| Owner | Exclusive implementation files | Responsibilities and limits |
|---|---|---|
| Existing/core developer A | `apps/api/**`, `apps/mock-retailer/**`, `apps/worker/**`, `packages/contracts/**`, `migrations/**`; `apps/demo-client/{main,commerce,ucp,guest,journal,auth,agent}.ts`; `package.json`, lock/workspace files | M1 fixes, product adapter/type, session/action controller, UCP chat integration, Apps spike/tool-resource wiring, native handler/fulfillment/payment, shared schema/migrations/dependencies. Own all central-file integration |
| New/presentation developer B | Proposed new `apps/demo-client/presentation/**` and `tests/product-presentation.test.ts`; approved new presentation assets under that directory | Pure product carousel/card/detail, known-variant selection, checkbox state, image fallback, accessible/escaped rendering against agreed props/examples. No DB/retailer/API/controller imports, proof handling, mutation or amount authority |
| Developer B after explicit later assignment | Proposed Apps view/assets/test files under an agreed isolated presentation directory | Catalog/cart/voucher UI only after A publishes the tested host/bridge/structured-result seam; do not independently edit server tools or install another SDK |

Proposed directories/test files above do not exist yet. Existing product placeholder remains usable; B should not edit the central `main.ts` or shared contract/schema to make a fixture work. Approved new imagery is bounded, with fallback. A remains responsible for publishing the actual narrow type adapter; `ValidatedCatalogProduct` in the planning document is not an exported type yet.

Shared coordination files: the two plans, `docs/UI_CONTRACTS.md`/fixtures, README/handoff/status, any existing test touched by both features and CI config. Coordinate the owning change before editing; A reviews contract/evidence updates and integrates B's renderer in `main.ts`. Package/lockfile, upstream artifacts and migration numbering always have one owner. Separate branches/worktrees do not make simultaneous shared-file edits safe.

## Bounded first task and independent verification

**Task:** render catalog product cards/carousel and detail/variant selection from validated catalog product props, preserving product/variant identity and returned price/currency/availability. Provide selected state and action intent output, escaping and approved-image fallback. No cart/network/session code.

**Inputs:** reviewed baseline SHA; documented product props/image policy; existing independent catalog fixture plus missing/unavailable/malicious-text cases; existing bundled placeholder. A commits the narrow actual product type adapter/fixture cases before integration. B may implement against the selected documentation shape while A prepares that seam; any local fixture-only type stays confined to B's tests and is reconciled at integration.

**Independent completion:** `pnpm check`, new focused render/selection tests (added within the task), and a disposable local HTML render/browser review of fixtures. Verify exact variant ID emission, selection has no side effect, unavailable/missing states, VND amount/currency, escaping, keyboard focus and image failure fallback. B does not need Auth0, Docker, model/PSP credentials, live retailer or cart proof. These checks establish component behavior only. A's integration check uses actual UCP product data and controller actions; M5 verifies rendered browser journeys.

## Start, dependency and merge order

1. Owner reviews the whole untracked tree, makes a scoped intentional initial baseline, records its SHA and reruns baseline checks. No usable shared checkout exists until this happens. Publish the docs/examples with it; isolate any newly active unfinished changes instead of committing them incidentally.
2. A publishes the chosen product adapter/type and missing/unavailable fixtures in a small contract commit. B branches from the tested baseline/contract commit. Keep contract changes separate from controller behavior.
3. A works M1 core corrections and M2 controller on the core branch. B completes pure product presentation independently; no native-payment design or Apps host is needed for that component.
4. Merge the contract first, then B's tested presentation, then A's central-controller integration; rerun typecheck/relevant/full tests and observe actual UCP data. Avoid making B repeatedly resolve central-file conflicts.
5. A runs M3a pinned compatibility/private-session spike; only then assign Apps cart presentation against its tested action bridge. A integrates tools/resources, B owns view files. M4 UCP native lifecycle follows its affected contract commits; no ownership transfer is implied.

**Can start now:** read verified source/docs, review the initial baseline candidate, design product rendering against the documentation examples. **Can start repository contributions after baseline:** bounded product presentation with its agreed props; it does not require future cart/payment/Apps decisions. **Must wait:** actual shared SHA for collaboration; executable cart state/action token and M1 safety fixes for mutation UI; M3a private-session bridge for Apps cart; affected M4 contract for native UI. Full developer independence is not claimed while these critical seams are unresolved.

If real-host/model/HTTPS setup is unavailable, B continues fixture-based product presentation and A can implement independent synthetic core work when separately authorized. Record the blocked acceptance exactly; do not cancel pending approvals or change user services. This planning task performs no such implementation.
