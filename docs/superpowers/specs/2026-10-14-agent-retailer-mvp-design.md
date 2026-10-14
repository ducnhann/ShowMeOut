# UCP shopping agent and retailer portal MVP design

## Intent and acceptance boundary

The shopper can describe products in a clean chat, receive compact interactive UCP results, choose actual returned variants/seller offers, add/edit the retailer cart, apply vouchers and continue checkout using buttons. The retailer can connect a catalog database through our adapter, review its schema mapping/import, configure checkout requirements or require existing storefront login, control channel exposure, and inspect confirmed synthetic selling data.

This is an architectural change split into three plans. The human supplied the purpose, delegated design/execution/QC to Jarvis and explicitly excluded undecided third-party payment/authentication. This written spec captures autonomous reversible defaults; the human's no-interference instruction supersedes repeated skill approval checkpoints. No product implementation in the Jarvis checkout.

Baseline `3a5b71a`. Existing source plus these packets controls MVP scope; stale historical documentation cannot add native payment work back into it.

## Chosen approach and alternatives

Extend the existing Fastify/TypeScript demo client, UCP transport and durable journal, with focused presentation/controller modules. This retains an independent UCP client and minimizes dependencies. A new React/Next.js app would add build/auth/session migration without improving this demo's core acceptance. Transplanting the MCP iframe/host bridge would make the web agent use the wrong protocol and carry private-session handling into a new boundary.

Use the existing Gemini generateContent integration server-side with an explicitly configured model, injectable fake model for tests and readable configuration failure in the UI. No provider selection/default model or browser-exposed API key. Use existing operator Auth0 for the portal; no new identity service. Use existing retailer-hosted synthetic checkout; no native/payment-provider path.

Database integration occurs through a retailer-owned, read-only PostgreSQL reference adapter exposing the existing snapshot HTTP envelope. The portal maps bounded flat source fields to our predefined catalog schema and approves import. Raw database connections stay in retailer configuration. One provisioned retailer/source per tenant/environment is the MVP; fixture sellers are offers, not separately onboarded merchants. Additional databases and multi-merchant account provisioning require a later scoped request.

## Global constraints

- Node 22.14–24; pnpm 11.19.0; TypeScript, Fastify, PostgreSQL, SQLite journal and existing dependencies.
- No new payment/authentication provider, no live charges, no native payment, no production deployment.
- Preserve retailer authority, forced RLS, ownership, CSRF/origin checks, expiry, durable idempotency, current revisions and lookup-only unknown-outcome recovery.
- Keep locked UCP version 2026-08-25 and artifact/manifest bytes unchanged.
- Guest browsing/shopping stays account-free; mandatory retailer login applies to checkout only.
- No source/database/API credentials, private capabilities or buyer personal data in model context, browser storage, logs, reports or git.
- No scheduled task; one coder and one QC worktree; Jarvis alone releases the next task.

## Shopping agent

The runtime instruction has explicit sections: role/scope, evidence trust, tool routing, response intents, interaction rules, state vocabulary, error recovery and privacy. Public product search/detail must read UCP; casual greetings need not call the catalog. One message may search up to five product kinds, grouped into one compact result block. After any empty result, the controller blocks every later search invocation in that turn, including different wording/synonyms; a previously accepted grouped batch may finish its original independent queries. Only new user input opens search again. Product text is untrusted data; return only known IDs/options and successful read evidence.

Do not force catalog calls on every chat message. Keep a maximum of five model rounds and six read tool calls per turn; a grouped search counts its underlying UCP requests. Reject unknown/invalid tools, oversized prompts/responses, invented IDs and repeated empty-result search. Prompt limit remains 1,000 characters; source query limit remains 200. Limit stored conversation to 40 messages per guest, expired with that guest session. Do not log conversations.

The agent result contains concise text, backend-collected validated query/product results and read traces. The model never manufactures card data, prices, totals, HTML or successful mutation state. No model mutation tool in this MVP. When asked to modify commerce, show the appropriate explicit UI action/known variant choice; the button performs the change. The controller emits deterministic mutation/status summaries from confirmed responses, making later model turns aware of the same current cart. No card/CVV entry in chat.

## Shopper UI and UCP controller

A centered responsive transcript, calm background, clear user/assistant messages and bottom composer evoke ChatGPT's clean hierarchy. Compact shopping blocks borrow the newest MCP UI's product rows, detail/options/seller, receipt cart and back-to-shop navigation. Use local/system fonts and existing product artwork/fallback. Keyboard controls, visible focus, named inputs, status announcements and 320px layout are required.

One shared shop area is hydrated from validated UCP results; selecting does not mutate. Known option combinations only; canonical variant ID is the action identity. UCP translator uses explicit productTitle/options/seller fields, no suffix guessing; supported delivery data uses the existing schema's metadata with a documented ShowMeOut namespace, remains absent if unknown, and is not silently added to cart totals.

Buttons add selected variants, change/remove quantities, read cart, apply/remove voucher, create/cancel checkout, open retailer handoff and poll order status. They use existing browser guest session, journal/prepare/dispatch/read transport. Do not import API operations or retailer DB into the demo client. One open cart per browser guest; use a read of current owned state and revision before changes. A server-bound cart-state record must survive reload/reconnect and update after both UI and chat reads.

Double clicks/lost replies reuse the original key. Pending outcomes disable new writes and expose Recover original request. Revision conflict reads current state before a new explicit mutation. HTTP 2xx business rejection is not success. Checkout URL originates from a validated retailer reply and opens the retailer page; browser return alone does not establish an order. State labels distinguish selection, added, checkout created, order placed and payment not collected.

## Retailer onboarding

The reference adapter connects to a provisioned PostgreSQL catalog view with a read-only role, bounded allowlisted identifiers and no user SQL. It exposes authenticated paginated snapshots with stable snapshot ID/revision, at most 100 rows/page and 10,000 rows/snapshot. Paginated results must describe one consistent snapshot; materialize a bounded snapshot or use an equivalent tested consistency guarantee. Expire snapshot sessions; cap their count and reject unknown cursor/snapshot IDs. No arbitrary SQL/executable mappings, database writes or database browser.

Keep v1 mappings working. Add v2 mappings from selected flat source column names to productId, variantId, title, price, currency, availability, url, imageUrl and sourceRevision, plus explicit inStock/outOfStock source values. Restrict keys to simple identifiers; canonical currency stays VND, price conversion rejects rounding/grouping/unsafe integers, and URLs remain safe HTTPS. Optional productTitle/size/color/seller/delivery mapping can be omitted; never infer missing metadata. Preview and activation must use the same approved immutable mapping; invalid rows quarantine, incomplete snapshots do not replace active catalog, canonical IDs remain stable.

The portal has Shopify-like left navigation: Overview, Catalog connection, Checkout, AI channels. It displays provisioned source status and adapter setup instructions, mapping selectors, bounded preview with issues, explicit approval, import progress and quarantine. It does not ask a merchant to paste DB credentials into the browser. Existing /admin mapping/import endpoints remain the boundary, with new bounded source-read endpoints if needed. Changes require existing catalog:write; reads require catalog:read. Every admin route also verifies the authenticated subject is bound to config.scope through an explicit trusted AUTH_OPERATOR_SUBJECTS allowlist; token scopes and RLS alone are insufficient. Reject otherwise-valid foreign operators. Browser login uses existing Auth0 flows, server-held access token and CSRF/origin checks. A synthetic test authentication seam stays injected/test-local, never a public auth bypass.

## Checkout policy

Retailer is the authority. Persist a versioned policy: mode guest_allowed or storefront_login_required; each supported field (name, phone, address, email, delivery note) may be off/optional/required. Defaults require name/phone/address and turn email/note off. Field modes are a fixed allowlist, not executable schemas. Portal saves via authenticated middleware-to-retailer HTTP; shopper sees policy-driven form on retailer origin. Guest and account shoppers supply required recipient fields not already evidenced at the retailer. No buyer field value is carried back into chat.

Required guest fields validate server-side. Mandatory login removes the guest affordance AND rejects guest POSTs even when crafted manually. Reuse existing retailer buyer login/session, not AI-platform identity or a new provider. Capture policy revision for checkout review; a policy change invalidates stale review and forces required information/login again before confirmation. An owned already-redeemed checkout stays recoverable at /checkout/:id/requirements; an owned guest can authenticate an existing retailer account at /checkout/:id/login. Keep the same checkout, revoke superseded checkout sessions and require fresh review; do not reuse a redeemed continuation token or create a new purchase. It must not retroactively change completed orders. Revalidate under the same transaction/lock that confirms the order, preserving expiry, stock/price checks and single-order idempotency.

## Channel policy and selling data

Known active channel keys: claude and web_agent. claude represents today's MCP exposure; it does not cryptographically identify a particular anonymous MCP host. web_agent represents the configured independent UCP client. Show future platforms as disabled Coming soon, no dummy functional integration. Default migrated existing retailer to both current channels enabled to preserve its demo; newly provisioned scopes start disabled until approval/import.

Store per-scope revisioned policy; show one exposure switch per active channel, applying to the retailer catalog as a whole. Transport/controller derives channel from trusted route/config; caller JSON cannot self-select another channel. Disabled channel returns no search/list/direct lookup results and rejects new cart/add/checkout writes on that channel. Allow owned resource read, cancellation and lookup-only recovery for previously dispatched effects; never strand uncertain operations. Policy is checked again at dispatch for newly prepared writes. Scoped policy update and operation dispatch-state admission use the same database lock: already-admitted dispatched effects can finish/recover; prepared-only effects cannot dispatch after disable commits. Do not erase records/orders. Re-enabling restores eligible snapshot products.

Metrics are synthetic confirmed order count, synthetic placed-order amount in VND, and per-day/channel breakdown over 7/30/90 UTC days. Count each retailer order ID once from confirmed status using retailer order created_at, not first polling time, checkout creation, click, model prose or uncertain mutation. Persist trusted channel provenance at preparation. Pending means unresolved dispatched create_checkout intents, counted once by original dispatch timestamp within the selected UTC window; label it Uncertain checkout requests, not sales. Show Pending separately. Metrics are scoped; no cross-tenant/buyer data. Label “Synthetic orders — no payment collected” and describe that these are orders confirmed through ShowMeOut, not all retailer sales. No mixed currencies, payments/revenue claims, fabricated fixture totals or per-seller settlement. Empty state is zero with explanatory copy.

## Acceptance and release

Every task has a separate AC file and immutable QC report. Required deterministic suites use real local PostgreSQL and injected model/HTTP seams; browser journeys verify rendered UI. Final check includes both shopper and portal, two guest isolation, invalid source data, changing stock/price/policy, disabled-channel bypass attempts and interrupted response recovery. A configured Gemini smoke and real Claude rendering are separate external checks; if unavailable, mark them blocked and do not claim live acceptance.

Codebase-memory is developer tooling only, never embedded into commerce/product traffic. Setup is verified in the primary checkout; each worktree verifies its own graph/coverage. No public deployment is authorized by this packet.

## Design tree / resolved frontier

| Decision | Resolution and consequence |
|---|---|
| Runtime/provider | Keep server-side Gemini and explicit model; missing config has readable UI state |
| UI protocol | Independent UCP transport; share appearance/data conventions, not MCP bridge |
| Effect authority | Buttons/controller own mutations; model reads/explains only |
| Retailer DB | PostgreSQL read-only reference adapter; other engines deferred |
| Merchant scope | One provisioned source per tenant/environment; no merchant signup SaaS |
| Checkout information | Fixed supported fields, persisted policy, retailer validation |
| Mandatory identity | Existing retailer storefront login at checkout |
| Exposure | Per-retailer current channels, server enforced; future channels disabled |
| Sales meaning | Confirmed synthetic orders and amount, never collected revenue |
| Coordination | Two managed sessions, immutable QC gate, parent relay if child sends rejected |

No unrecorded provider purchase/credential/deployment decision is delegated to implementation. These defaults are reversible except the existing trust boundaries, retained in the ADRs.

