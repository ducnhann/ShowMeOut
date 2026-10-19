# Guest shopping setup and acceptance — 2026-10-03

> **Scope/status notice — 2026-10-03:** This guide tests the current guest/retailer-hosted interface. Future MCP Apps, integrated chat and native sandbox payment have separate [revision 4 milestones](../SHOWMEOUT_PHASED_IMPLEMENTATION_PLAN.md); they are not enabled by the existing commerce flags.

Both synthetic commerce routes now support shopping without a buyer login or assigned Auth0 shopper role. UCP uses a browser guest cookie and MCP uses a private tool capability. The retailer collects its required shipping information or authenticates its own account only after checkout handoff. No payment is collected.

## Setup that needs the operator

Keep the three existing HTTPS origins/tunnels for the middleware (3100), independent browser (3200) and retailer (3101). Do not publish PostgreSQL or internal retailer commerce APIs. Preserve each public Host header. Forwarded IP headers remain untrusted; local proxy users share the IP budget.

1. Set `MCP_COMMERCE_DEMO=enabled` and `UCP_COMMERCE_DEMO=enabled` in the private `.env`. Both remain disabled in `.env.example` by default.
2. Set `PUBLIC_ORIGIN`, `CLIENT_ORIGIN`, `RETAILER_HOSTED_ORIGIN`, `UCP_PLATFORM_PROFILE_URL=<CLIENT_ORIGIN>/.well-known/ucp` and `BUSINESS_PROFILE_URL=<PUBLIC_ORIGIN>/.well-known/ucp` consistently. HTTPS origins must be real reachable domains for live testing.
3. Keep the managed Auth0 configuration for **operator/admin** access. Guest shoppers do not need `commerce:write`, `UCP_CLIENT_ID`, `UCP_CLIENT_SECRET` or a preapproved buyer account.
4. `DEMO_BUYER_SUBJECT` and `DEMO_BUYER_SECRET` are optional: configure both only to test the synthetic retailer-account alternative. Guest-information checkout needs neither. Use synthetic information and test credentials.
5. Start `pnpm dev:ucp-client` first, so its public platform profile is reachable. Then start `pnpm dev:live`. The live stack creates fresh isolated development databases and applies migrations automatically. It is disposable; restarting it loses that stack's data. For the persistent separate-services path, run `pnpm db:migrate` for both databases before starting API/retailer/worker; retain their data for restart/restore testing.
6. Before inviting public traffic, provision managed edge DDoS/WAF protection for **all three origins**, restrict origin ingress to that path and tune quotas to the declared workload. A tunnel and the application limiter alone do not establish DDoS protection. Conditional challenges and real retailer identity-provider integrations remain setup/adapter work.

This implementation session did not change `.env`, Auth0 accounts, tunnels or running user services. No approval request was left pending.

## UCP browser check

1. Open the browser origin in a fresh browser session. It should say “Guest shopping” and offer product search without a sign-in link or redirect.
2. Search `áo thun`, open a product and create a cart. Add another product, change quantity and apply `SAVE10`. Check that `SALE10` shows rejected feedback and cannot lower the total. Read the cart in a second browser/device without its cookie: ownership must be denied.
3. Continue to checkout. Open the retailer link. Its guest form requires recipient name, phone and address; the account alternative appears on the same page. Merely opening or previewing the link must not place an order or redeem it.
4. Submit **synthetic** guest information, review the retailer's total and confirm. Double-submit/refresh must show one order. Return to the client, refresh checkout status and verify `completed` plus the minimal order reference, with no recipient/account details.
5. Repeat with the optional seeded retailer account. This account can differ from any middleware identity. A mistyped account/secret must fail, without consuming the continuation.
6. On the persistent-services setup, interrupt a cart request/reply, then restart only the client and middleware, preserving SQLite/PostgreSQL and the browser cookie. The client should show the pending original request and recover it without another retailer effect. Use `pnpm release:journal-backup --output .cache/backups/guest-client.sqlite` with a new private filename, following [the release runbook](RELEASE_RUNBOOK.md). Guest backup now retains hashed cookie/CSRF metadata, never the raw guest cookie. Restore into an isolated stack and retain the original browser cookie; losing the cookie removes that ownership proof.
7. Check keyboard operation, visible focus, error messages, cookie persistence, retailer navigation and mobile layout. The automated HTML tests do not replace these browser checks.

Keep continuation query strings, cookies, capabilities and full private SQLite journals out of screenshots/public evidence. Record redacted status, totals and order counts instead.

## UCP session transport

The locked `2026-08-25` UCP payloads and profiles are unchanged. Guest bootstrap is a ShowMeOut transport endpoint, not an added official UCP capability or buyer payload field. A UCP client backend generates 32 cryptographically random bytes encoded as 43 base64url characters, persists that secret in its private session, and sends `POST /ucp/shopping-sessions` with `{}`, `UCP-Agent: profile="<configured platform profile URL>"` and `X-Shopping-Session: <secret>`. The endpoint returns `expiresAt`; replaying the same secret/profile reuses the owner and cannot reactivate expired or revoked access. Every commerce request then includes that session header plus the existing UCP request/idempotency headers. Keep it out of protocol inspectors/logs. The platform profile URL negotiates the registered protocol client; it does not identify a person or prove human activity.

## MCP / Claude check

Restart the API with the updated code, then remove the old OAuth-configured connector and add `<PUBLIC_ORIGIN>/mcp` using only its URL, with no OAuth client ID/secret. `/health` should report `mcpAuth: "none"`. Both catalog-only and commerce MCP are public; the public OAuth discovery routes return 404, and only `/admin` retains Auth0 discovery/authentication. Actual Claude behavior after clearing its saved OAuth settings needs live verification; official SDK acceptance already passes locally.

1. Search using `search_products` and retain the canonical variant UUID.
2. Call `start_shopping_session` with `{}`. Keep its `shoppingSession` private; use the same capability for subsequent commerce tools and reconnect/recovery. It ends after `GUEST_IDLE_MINUTES` (default 30) minutes without a tool call; each call extends it.
3. Call `prepare_mutation` with `shoppingSession`, a stable UUID `operationId`, `type: "create_cart"`, and `items: [{variantId, quantity: 1}]`. Use that same operation ID to retry preparation if its response is lost. Call `execute_mutation` with `shoppingSession` and `id` from preparation.
4. Read/edit the cart using the returned revision. Prepare/execute `set_vouchers` with `codes: ["SAVE10"]`, then `create_checkout` with the current `cartId` and `expectedRevision`. The bill is split per seller: a cart with several sellers' lines is checked out once per seller with `sellerId` (each checkout has its own retailer page, branded with that shop).
5. Open the private `continueUrl`, complete the retailer form/account flow and explicit confirmation. Poll `get_checkout` using the same shopping session. Verify the same authoritative totals as UCP and one order.
6. On `unknown_outcome`, call `recover_mutation` for the original ID, or `recent_operations`; do not generate another ID to bypass uncertainty. A different session, a UCP cookie proof, a cart UUID alone or expired proof must not authorize reads/writes.

## Operational limits and remaining work

The shared PostgreSQL limiter independently budgets IP, tenant, protocol client, session, minting and writes. Requests and tool work have separate counters, so MCP batching cannot avoid tool budgets. Hosted checkout has its own shared retailer-database budgets. Process admission bounds concurrent HTTP work before the pool; the shared operation ledger permits at most 12 dispatch leases per scope. Body sizes, line counts and quantities are bounded. Carts never reserve stock or send OTP/SMS/email in this synthetic adapter.

Pilot defaults per minute: middleware IP 120 requests, tenant 1200 requests, protocol client 600 requests; mint IP 10, tenant 100, client 60; guest work 60/session, tenant 900, client 600; writes 20/session, tenant 300, client 150. Hosted IP 120, global 1200; hosted POST IP 30, global 300. HTTP admission caps 24 in-flight requests/process and bounded address maps. Values must be tuned for shared proxies/NAT and legitimate agent clients.

Records are bounded independently of rate: 10,000 retained guest sessions/scope, 50,000 retained intents and UCP requests/scope, 4,096 middleware limiter buckets; retailer 10,000 retained carts, 50,000 operation records, 2,048 hosted limiter buckets; browser 1,000 active guest metadata rows. Guest sessions are idle-timed (`GUEST_IDLE_MINUTES`, default 30, sliding on every request); the web agent's guest cookie is a browser-session cookie with the same idle deadline. When a guest session goes idle, minting the next session deletes its owned carts/checkouts, settled operations and UCP request ledger (uncertain operations and a one-day session tombstone are kept, so an expired proof never becomes a fresh owner). Retailer carts still expire after 24 hours and handoff/buyer sessions after 30 minutes. Historical-record caps intentionally fail closed rather than deleting recovery evidence. Reaching the retailer ledger cap can leave a dispatch uncertain; recovery must remain lookup-only. Before operating continuously beyond these pilot ceilings, implement an audited retention/archive policy and reconcile all uncertainty. This is a remaining production gate, not an automatic cleanup job.

`GET /admin/shopping-status` requires `catalog:write` and reports aggregate session/operation/admission counts without capabilities or buyer data. Use `/admin/commerce-controls` to stop cart or checkout writes independently while preserving reads/recovery. Deploy monitoring and alerting for saturation, rate rejections, unknown outcomes and retailer latency. Real retailer OAuth/third-party identification, payment, edge ingress rules and conditional challenges require their actual provider contracts/configuration; no provider endpoints are fabricated here.
