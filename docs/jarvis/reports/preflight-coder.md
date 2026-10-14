# Coder preflight — baseline 3a5b71a

Read-only preflight complete at clean HEAD 3a5b71ac97168d2ac1a5e3c505fe39062db4bf74. Read HANDOFF.md, CONTRIBUTING.md, docs/UI_CONTRACTS.md, docs/SHOPPING_AGENT_RESPONSE_GUIDELINES.md and relevant source. No product edits, installs, tests, services, secrets, or deployment.

Reusable UCP seams:
- apps/demo-client/agent.ts: runAgent has injected model/catalog functions, validated search/detail tools, bounded turns; Gemini remains existing provider. It is catalog-only, with no browser chat/conversation or commerce controller.
- apps/demo-client/ucp.ts: catalogCall, negotiate, platformProfile and injectable ClientTransport.
- apps/demo-client/main.ts: server-rendered search/detail/cart/voucher/handoff/read/recovery routes; apps/demo-client/guest.ts supplies HttpOnly guest session/CSRF.
- apps/demo-client/commerce.ts: bootstrapGuest, prepareCommerce, dispatchCommerce, readCommerce, validation/redaction. apps/demo-client/journal.ts: durable original request keys; blocks new requests while unresolved.
- apps/api/ucp-commerce.ts translates locked schemas through apps/api/operations.ts shared ownership, revision fencing, prepare/execute/recover, readCart/readActiveCart/syncCheckout; apps/api/retailer.ts validates independent HTTP responses.
Missing M2: integrated chat/controller, shared authoritative display/model state, typed local outcomes/state token, pure UCP product presentation seam. apps/api/ucp.ts currently drops explicit seller/options/delivery metadata from product translation and derives a product title by stripping M/L suffixes. MCP Apps has usable display schemas/builders in apps/api/mcp-app.ts and established presentation/bridge in apps/api/mcp-app-view.ts; avoid transplanting its private transport into UCP.

Adapter/admin:
- packages/contracts/catalog.ts: fixed predefined retailer-rest-v1 MappingSchema/defaultMapping/mapItem/SourcePageSchema; not arbitrary executable mappings.
- apps/api/retailer.ts fetchSnapshot: bounded HTTP pagination, snapshot consistency, safe target checks; apps/api/catalog.ts preview/approveMapping/activate: scoped approval, generation fencing/quarantine.
- apps/api/server.ts /admin/mappings/preview, /admin/mappings, /admin/imports GET/POST: authenticated operator seams. apps/worker/jobs.ts leases/import/retry; scripts/bootstrap.ts approves only local synthetic mapping.
Missing: onboarding portal and retailer/source registration/config flow. Current source origin/token are trusted startup configuration; no raw DB-credential portal exists or is needed for proposed HTTP MVP.

Checkout policy:
- apps/mock-retailer/hosted.ts: fixed name/phone/address guest form, optional existing retailer buyer login, continuation/CSRF/session expiry, reviewed_revision confirmation, stock/price recheck, one synthetic unpaid order.
- apps/mock-retailer/commerce.ts + packages/contracts/commerce.ts: retailer-authoritative lines/totals and revision contracts. apps/api/ucp-commerce.ts publishes /policies/privacy and /policies/terms; actual pages in hosted.ts are static demo text.
Missing: retailer-owned configurable supported fields and mandatory storefront-login policy. Native fulfillment/payment is absent; no new payment/auth provider needed.
Channel policy is absent. Enforcement must cover search AND direct lookup through apps/api/catalog.ts, MCP handlers apps/api/server.ts, UCP apps/api/ucp.ts, and mutation ID resolution in mcp-commerce.ts/ucp-commerce.ts; UI toggles alone cannot protect it.

Verification seams: tests/ucp-client.test.ts (agent/catalog), ucp-browser-session.test.ts, ucp-commerce.test.ts (HTTP/review/unknown recovery), retailer.test.ts (strict boundary/lock ordering), catalog.test.ts/integration.test.ts (mapping/import), mcp-app-view.test.ts and mcp-single-cart.test.ts.

Runtime: node v22.14.0, pnpm 11.19.0 match package.json; docker and rg executables present. No node_modules, tsx or tsc installed in this worktree. Daemon/network/live Gemini not checked. Frozen install/build and checks deferred to work packet. Preserve scoped DB/RLS (apps/api/db.ts, migrations), grants/CSRF/idempotency/lookup-only unknown recovery and controls. No codebase-memory-mcp gate run.

Docs risk: UI_CONTRACTS.md still says Apps resources/structured results do not exist, contradicting current source/HANDOFF; HANDOFF also has stale M3-planned/uncommitted-test statements. Treat source and future task/AC packet as current acceptance authority. Ready to implement after committed work packet and dependency setup authorization.

Reporting update: direct cross-thread delivery was rejected by automatic approval review. Jarvis subsequently confirmed receipt through read_thread/wait_threads and requested this committed report as the supported relay artifact. No dependency setup or product implementation is authorized by this preflight; await the committed implementation/AC packet.
