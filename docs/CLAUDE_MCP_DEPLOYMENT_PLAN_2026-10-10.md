# Plan to bring ShowMeOut MCP to Claude web — 2026-10-10

## Goal and scope

Put ShowMeOut's existing MCP on HTTPS, add it to Claude web by URL and prove that Claude calls the real backend. The user finds a product, picks a variant, creates/edits the cart, applies a voucher, gets a checkout link, confirms on the retailer website and comes back to Claude to read the status. The end result is a stable endpoint, always running on hosting, data that survives restarts and one full acceptance run in Claude web.

The user confirmed: Claude web, no VPS/hosting yet. Only the ShowMeOut project is used. The Claude plan and domain are not confirmed; the plan does not pick a provider or incur costs.

The initial backend is still the existing mock retailer: the server, HTTP, database and tool calls run for real; the catalog/orders are synthetic and no money is taken. Replacing it with a real shop and real payment is a later scope that needs a retailer API contract/credentials. The embedded MCP Apps UI is an extension after the connector tools run reliably.

Claude supports remote Streamable HTTP and custom connectors added by URL, without a Directory listing. The server needs a public URL because requests come from Anthropic's infrastructure. [Claude server docs](https://claude.com/docs/connectors/building), [real-client testing](https://claude.com/docs/connectors/building/testing).

## Existing foundation

| Part | Current code | Use in the deployment |
|---|---|---|
| Remote MCP | `apps/api/server.ts` | Keep the `/mcp` endpoint, SDK transport and JSON response |
| Catalog | `search_products`, `get_product` | Public catalog; returns freshness and canonical variant ID |
| Guest commerce | `apps/api/mcp-commerce.ts` | 8 tools: session, prepare/execute/recover, operation/recent, cart, checkout |
| Ownership and replay protection | `operations.ts`, `guest-shopping.ts`, migrations | Keep proofs, grants, RLS, durable ledger, revisions and lookup recovery |
| Retailer | `apps/mock-retailer/**`, `apps/api/retailer.ts` | Internal HTTP with a bearer credential; separate public checkout pages |
| Catalog refresh | `apps/worker/main.ts` | One worker re-imports every 5 minutes |
| Operator/admin | `apps/api/auth.ts`, `main.ts` | Keep Auth0 for administration; shoppers are not asked to log in with Auth0 |
| Check baseline | tests, `pnpm demo` | Previous run passed 70/70 tests, typecheck/contracts/demo; SDK 1.31.0 |

There is no app deploy configuration, process supervisor, reverse proxy or evidence of a real Claude connection yet. `/ready` only checks the database; whether the catalog was imported and the retailer works needs a separate check.

## Smallest target architecture

One Linux VPS, one PostgreSQL cluster holding two databases with separate roles, three Node processes: API, retailer and worker. The Node processes run on the host and keep the current loopback binding; a process supervisor starts/restarts them. An HTTPS gateway is the only way in.

```mermaid
flowchart LR
    C[Claude web] -->|HTTPS /mcp| G[HTTPS gateway]
    G --> A[API 127.0.0.1:3100]
    A -->|HTTP + retailer credential| R[Retailer 127.0.0.1:3101]
    B[Shopper in the browser] -->|HTTPS checkout| G
    G -->|checkout and order pages| R
    W[Import worker] --> R
    A --> D[(Middleware DB)]
    W --> D
    R --> E[(Retailer DB)]
```

Use two stable hostnames on the same domain: one for MCP/API, one for hosted checkout. The names `mcp.<domain>` and `checkout.<domain>` are placeholders, not provisioned domains.

The public MCP gateway allows `/mcp` and the necessary health checks; admin is reached through a restricted administration path and still needs a JWT. The public retailer gateway allows only `/checkout/*`, `/orders/*`, `/policies/*`. `/catalog/*`, `/commerce/*`, the app ports and PostgreSQL stay internal. The UCP client on port 3200 is not needed for this MCP scope.

## Deployment order

### 1. Prepare the build and configuration

**Work:**

- Settle a release with SDK 1.31.0/lockfile and the checks that passed; update the README/HANDOFF status to the current code. Do not commit private configuration files or databases.
- Check that the Claude account can add a custom connector. According to the current documentation, Free has one slot; Team/Enterprise have organization permission requirements. There is no need to buy a paid plan just to try one connector. [Claude custom connector guide](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp).
- Set up Auth0 for the operator as the existing code expects: issuer, audience equal to the public API origin plus `/mcp`, allowed client IDs and the `catalog:write` scope/permission to test admin. This audience is the current startup contract; it does not mean shopper MCP needs OAuth.
- Create a private `.env`, a tenant UUID and a random retailer token. Do not use a fake issuer or turn off admin auth to get past startup.
- Add minimal logging of request/tool name, error code, time and correlation ID. Do not log full requests/responses, `shoppingSession`, continuation queries, Authorization, cookies or recipient details. The API currently has `logger: false`.

**Done when:** the API starts with the right configuration, the catalog imports, all 10 tools are listed and every relevant check passes. If the Auth0/operator configuration is incomplete, record exactly what is missing; do not pretend it is deployed.

### 2. Temporary HTTPS to verify Claude web

**Work:**

- Run the synthetic stack on the current machine; `dev:live` is only for a controlled test session. Do not restart the stack during a checkout and do not use its data as long-term hosting data.
- Create two HTTPS tunnels through a route-filtering gateway: MCP and hosted checkout. Do not expose the whole retailer API directly. Put the two URLs into the configuration before running the journey.
- Cloudflare Quick Tunnel can be tried because there is no domain/hosting yet. It creates a temporary URL without an account/domain, but does not support SSE, the URL changes on restart and uptime is not guaranteed. [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/).
- The code currently uses JSON responses over Streamable HTTP, so Quick Tunnel is a candidate for a smoke test; this is an inference to verify with initialize/list/call and real Claude. If SSE is needed or transport errors appear, switch to a suitable tunnel instead of changing the protocol or turning off validation just to pass the test.
- Keep `Host` equal to `PUBLIC_ORIGIN` and do not cache MCP/checkout. Check the actual Origin from Claude; if the current strict check refuses a valid Origin, add a small tested allowlist and keep refusing other Origins. Do not use `*` or trust every forwarded header.
- Do not put an email/PIN/browser challenge in front of `/mcp`: a server-to-server client cannot complete that interactive step. Apply request/route limits at the gateway and keep ownership proofs for commerce.
- Check the public endpoint with the SDK smoke client or an Inspector with a compatible runtime. `GET /mcp` returning 405 can be valid when there is no GET stream; a health 200 does not prove MCP works. [MCP transport](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports).

**Done when:** an external endpoint goes through initialize → tools/list → tools/call and returns the right products; a fake Origin is refused and the internal retailer routes are not reachable through the gateway. This is a temporary connection, not always-on hosting.

### 3. Acceptance directly on Claude web

Add a custom connector under Customize/Settings → Connectors with the full MCP URL. Choose the no-login flow for the public guest endpoint; leave the shopper OAuth client ID/secret empty. If an old OAuth connector was saved, recreate it cleanly. No-auth is supported by Claude; access to private resources is still checked by ShowMeOut. [Claude authentication](https://claude.com/docs/connectors/building/authentication).

Check the Connected status, the list of 10 tools, enable the connector in the conversation and approve tool calls when Claude asks. Results must include both observations in Claude and server logs with secrets filtered; an answer written by the model itself is not evidence of the backend.

| Turn in Claude | What must be shown |
|---|---|
| "Use ShowMeOut to find a blue tee, and give me the price and stock status." | Claude calls `search_products`/`get_product`; it does not invent prices/variants |
| "Add one size M tee to the cart." | A session is created; prepare → execute; reading the cart shows the right variant, quantity, revision and total |
| "Apply SAVE10; try SALE10 and tell me the result." | A valid voucher has a retailer-confirmed total; a wrong voucher does not lower the price |
| "Give me the link to review and confirm the order." | A checkout is created with a URL on the right hosted origin; no order exists before confirmation |
| The user opens the link, uses synthetic details and confirms | Browser/CSRF/review work; resubmitting does not create a second order |
| "Check the status of that order." | Claude calls `get_checkout`; the right order reference and the "no money taken" label |

Also check two separate guests, denied access with a missing/wrong/expired proof, revision conflicts and recovery of the same operation ID. Use fault injection in separate tests; do not open an error route on the public server.

`shoppingSession` currently passes through tool results/arguments and Claude's context; it is not a secret hidden from the host/model. Do not export chat/tool dumps containing the proof as public evidence. If the user loses the proof after a context change/reconnect, try a new session for a new shopping trip; do not reassign access from a cart ID and do not promise recovery through a new conversation. Identity/private state for many users needs its own decision before scaling.

**Done when:** one full journey called for real by Claude web passes the steps above; a second test cannot read the first guest's resources. Record the source revision, the client version if observable, results, totals, order count and secret-filtered evidence. Do not claim hosting success at this step.

### 4. Move the accepted build to durable hosting

Only after step 3, choose/rent a VPS and domain within budget; check Linux and the provider's actual prices at the time of choosing. Do not fix the purchase configuration before measuring the workload.

**Work:**

- Prepare an immutable release, remote Linux CI and a frozen install on the server. The runtime is within the repo's engines; keep pnpm 11.19.0. Keep the Inspector tool's runtime separate if it needs a newer Node.
- Provision PostgreSQL with new credentials, two databases and a runtime role that is not a superuser and does not bypass RLS; apply the existing SQL migrations. `scripts/migrate.ts` and `compose.yaml` currently use fixed passwords for local development: do not take them as they are to a public deployment. Create deployment provisioning that reads secrets safely and reuses the SQL migrations; do not change the schema for looks.
- Create the tenant/approved mapping, seed the retailer once following the existing lifecycle and import the catalog. Do not initialise a new database every time a service starts.
- Run API/retailer/worker under a service supervisor with a restricted user, the right working directory, secrets outside Git and a restart policy. PostgreSQL/backups use durable storage.
- Set up HTTPS, DNS for the two hostnames, route filters, ingress limits and an origin firewall. Keep the Host/Origin checks; because `trustProxy: false`, measure quotas when requests all see the gateway IP, and do not turn on full trustProxy.
- Use the separate API/worker/retailer entry points, not `dev:live`, on the VPS. Keep `APP_ENVIRONMENT=demo` because the backend is still synthetic and startup currently blocks `production`; do not remove this gate just to call the deployment production.
- Move the Claude connector to the stable hostname; run acceptance again on the final endpoint. A changed URL can also make old checkout links invalid, so quiesce/finish the temporary test runs before switching.

**Done when:** with the personal machine turned off, Claude can still call it; restarting the API, retailer and the whole host keeps the catalog UUIDs, carts/ledger and still-valid checkouts; someone without a proof cannot read a cart.

### 5. Finish operations and hand over the pilot

- Monitor readiness, catalog freshness, worker errors/dead jobs, rate rejections, retailer latency, unknown outcomes and the existing row caps. Alert when nearing the session/operation storage limits; do not delete history with unknown outcomes to make room.
- Measure a small agreed pilot workload and tune quotas from the evidence. Do not call a local load test a measurement of the deployed topology.
- Back up both databases together at the same quiesced point; try a restore into a separate environment, keep IDs/idempotency and close the write switches while reconciling. Measure recovery time instead of guessing.
- Try shutdown through admin: cart/checkout writes are blocked but reads/recovery still work. If confirmation of already-issued links must stop, stop hosted confirmation separately; the middleware switch does not cancel those links.
- Hand over the connector URL, release SHA, secret-filtered configuration, start/stop/deploy/rollback commands, backup schedule, real Claude results and pilot limits. Do not put credentials in the report.

**Done when:** the user can use the connector after a restart without the developer keeping a terminal/personal machine running; there is a rehearsed path to turn off writes, restore and roll back to the previous build.

## Code areas and files to touch during deployment

| Area | Intended change |
|---|---|
| `apps/api/server.ts`, `mcp-commerce.ts` | Secret-filtered logging; change Origin/tool descriptions only when a Claude test shows it is needed |
| `tests/server.test.ts`, `guest-shopping.test.ts`, `integration.test.ts` | Regressions for Origin/log and changed host behaviour; keep the current commerce tests |
| `deploy/` (planned) | Gateway route config, service units, small provisioning/runbook for the chosen topology |
| `.env.example`/deployment example | Separate local and hosted config; no real secrets |
| README/HANDOFF/release evidence | Correct release status and verifiable Claude web results |
| package/lockfile | Keep SDK 1.31.0; add a dependency only when a step really needs it |

The `deploy/` paths are planned; there are no executable files yet. Do not change the core ledger, ownership, retailer price authority or UCP for the sake of deploying MCP.

## Required MCP-only configuration

| Variable | Value per deployment |
|---|---|
| `PUBLIC_ORIGIN` | The provisioned MCP/API HTTPS origin |
| `AUTH_ISSUER`, `AUTH_AUDIENCE`, `AUTH_CLIENT_IDS` | Real operator Auth0; audience per the current startup contract |
| `TENANT_ID`, `APP_ENVIRONMENT` | A fixed UUID for the pilot; `demo` |
| `DATABASE_URL`, `RETAILER_DATABASE_URL` | Two databases/runtime roles, new private credentials |
| `RETAILER_ORIGIN` | `http://127.0.0.1:3101` for the current same-host topology |
| `RETAILER_TOKEN` | A random secret of at least 32 characters, shared by retailer/API/worker |
| `RETAILER_HOSTED_ORIGIN` | A separate public HTTPS checkout origin |
| `MAPPING_ID` | The mapping actually approved/imported, kept durable |
| `MCP_COMMERCE_DEMO` | Turned on after the catalog/admin check; `enabled` for commerce acceptance |
| `UCP_COMMERCE_DEMO`, `UCP_PLATFORM_PROFILE_URL` | `disabled` and empty for MCP-only |

Claude web is the model/client that makes the tool calls. There is no need to stand up `demo-client`/Gemini as a bridge to Claude; the inference from the official connector flow is that no developer Anthropic Messages API key is needed for this model. Backend/admin credentials are still needed separately. [Connector setup](https://support.claude.com/en/articles/11176164-use-connectors-to-extend-claude-s-capabilities).

## MCP Apps after the basic connector

If cards/variant picker/cart editor are needed right in the chat, add a separate milestone: pin a compatible ext-apps, one `ui://` resource, `_meta.ui.resourceUri`, structured results, a text fallback, CSP and a private-session bridge verified on Claude web. Do not treat the retailer's HTML as an MCP App; do not assume the iframe has cookies/identity.

Claude does not support purchases through third-party interactive connectors. So the UI can support choosing and the handoff; final confirmation/payment is on the retailer website. This is not product approval from Anthropic and does not replace acceptance. [Claude interactive connectors](https://support.claude.com/en/articles/13454812-use-interactive-connectors-in-claude).

## Definition of done and what is not done yet

This scope is done when a stable URL works from Claude web, the 10 tools are verified, hosted checkout creates exactly one synthetic order after confirmation, ownership/recovery hold across restarts and there is an operations/restore runbook. The result must be recorded accurately as a hosted synthetic pilot on Claude.

The plan has not chosen/bought hosting, installed a tunnel or changed the runtime, and has not deployed or touched Claude/Auth0 accounts. It does not require UCP chat, native payment, Directory publication or MCP Apps before the tool connection works. There is no real retailer yet, so there is no evidence of real sales or real payment.

Sources and detailed account/host conditions: [research of 2026-10-10](CLAUDE_REMOTE_MCP_RESEARCH_2026-10-10.md). Repo baseline and checks before the plan: [project check](PROJECT_CHECK_2026-10-10.md).
