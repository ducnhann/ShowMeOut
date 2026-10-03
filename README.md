# ShowMeOut

ShowMeOut connects an independent retailer HTTP API to MCP and UCP through an approved mapping and durable PostgreSQL import. Anyone can connect to MCP and browse the catalog. Opt-in guest shopping supports carts and a continuation URL; the retailer collects required shipping information or authenticates its own account at checkout. Commerce is synthetic and collects no payment. A completed checkout proves order placement; it does not prove payment.

The [revision 4.2 delivery plan](RETAIL_COMMERCE_MIDDLEWARE_PRODUCTION_PLAN.md) and [implementation audit](docs/IMPLEMENTATION_AUDIT_2026-10-03.md) now target MCP Apps and an integrated UCP AI shopping platform with retailer handoff and native sandbox checkout. Those additions are **planned**: the current MCP interface returns text tools, the browser uses forms, and there is no payment handler or native checkout. MCP and MCP Apps use retailer-hosted checkout/handoff. The UCP web app supports retailer-hosted checkout/handoff or native sandbox checkout. Google-reference basket transfer is outside the plan. See [milestones](SHOWMEOUT_PHASED_IMPLEMENTATION_PLAN.md), [verified protocol/host constraints](docs/PROTOCOL_RESEARCH_2026-10-03.md) and [agent response guidelines](docs/SHOPPING_AGENT_RESPONSE_GUIDELINES.md).

## Contribute

Read [CONTRIBUTING.md](CONTRIBUTING.md) for reproducible setup, [developer ownership](docs/DEVELOPER_OWNERSHIP.md) for the bounded product-presentation assignment, and [readiness/cleanup](docs/PLAN_DECISIONS_AND_ONBOARDING.md) for blockers. Git currently has no commit: passing local checks do not provide a cloneable baseline. The repository owner must review and commit the intended tree before two-developer work. Current delivery is targeted corrections → UCP shopping/handoff → early Apps spike/UI → native sandbox checkout → distinct acceptance/release gates.

## Run the local demo

Use Node.js 22.14–24 and pnpm 11.19.0:

```powershell
pnpm install --frozen-lockfile
pnpm check
pnpm contracts:check
pnpm test
pnpm demo
```

The demo starts actual PostgreSQL, separate retailer and middleware databases, and loopback HTTP servers. It previews and approves the mapping, runs a durable import, and searches through the official MCP SDK client without shopper credentials. Admin setup uses a temporary signing key and synthetic operator; it does **not** validate Auth0 or Claude. No Docker, account, `.env`, or public domain is required for this command. Initial installation needs network access and permission to run the PostgreSQL/esbuild dependency binaries.

Processes stop when the demo finishes. Development database directories remain under ignored `.cache/postgres/`; they contain only synthetic test data. The embedded PostgreSQL dependency is development-only. Product links under `retailer.example` are placeholders, not a working storefront; the independent browser uses a bundled local placeholder image.

## Run separate services

1. Copy `.env.example` to `.env`. Keep the supplied database credentials local only. Set `TENANT_ID` to a UUID and `RETAILER_TOKEN` to a random secret of at least 32 characters. Keep `APP_ENVIRONMENT=demo`.
2. With Docker running, execute `pnpm db:up`, then `pnpm db:migrate`.
3. Execute `pnpm db:bootstrap`. This explicitly approves the documented fixed mapping as the local operator. Put the returned `MAPPING_ID` in `.env`.
4. Run `pnpm dev:retailer` and `pnpm dev:worker` in separate terminals. The worker schedules an import every five minutes.
5. Configure managed authentication for **operator/admin access** using [the Auth0 setup notes](docs/AUTH0_SETUP.md), configure HTTPS, then run `pnpm dev:api`. Startup still requires the operator authentication configuration; MCP shoppers do not sign in to Auth0. For guest commerce, enable the relevant commerce flags and configure the browser/retailer HTTPS origins using [the guest setup guide](docs/GUEST_SHOPPING_TEST.md).

The API binds to `127.0.0.1:3100`; the retailer binds to `127.0.0.1:3101`. A TLS reverse proxy must preserve the public Host header. Forwarded headers are not trusted, so the current 120 requests/minute limiter shares the proxy's IP budget. This is a single-tenant synthetic pilot, not a production deployment recipe. Keep PostgreSQL and raw loopback ports private; expose the configured retailer-hosted pages through their HTTPS proxy, with retailer API credentials still enforced.

For live guest acceptance on a machine without Docker, follow [the guest setup guide](docs/GUEST_SHOPPING_TEST.md) to configure `.env` and the HTTPS origins. When testing UCP, start `pnpm dev:ucp-client` first so its platform profile is reachable, then run:

```powershell
pnpm dev:live
```

This starts development-only embedded PostgreSQL, the independent retailer, one seeded import, five-minute catalog refreshes, and the API on port 3100. Keep that terminal open while the HTTPS tunnel runs. Its generated database and retailer credential are local and disposable.

## Current interface

- `/mcp`: Public Streamable HTTP catalog tools, with no Auth0 login or OAuth discovery. Opt-in commerce adds guest-owned tools; the commerce flag never controls connection authentication.
- `/admin/mappings/preview`, `/admin/mappings`, `/admin/imports`: preview/approve/enqueue; requires `catalog:write`. `GET /admin/imports` returns recent job/import state.
- `/admin/capabilities`: authenticated capability status and the configured protocol capabilities.
- `/admin/commerce-controls`: operator-only read/update of persistent cart/checkout dispatch switches; requires `catalog:write` and records an audit event.
- `/admin/shopping-status`: operator-only aggregate guest/admission/operation counts; requires `catalog:write`.
- `/health` and `/ready`: service probes. `/health` reports `mcpAuth: "none"`. OAuth protected-resource metadata is available at `/.well-known/oauth-protected-resource/admin`; public root/MCP OAuth discovery returns 404.
- When a separate UCP platform profile is configured, `/.well-known/ucp` and `/ucp/catalog/{search,lookup,product}`: public read-only UCP REST catalog operations.
- With UCP commerce opted in, `/ucp/carts` and `/ucp/checkout-sessions` plus their read/update/cancel/complete routes: guest/client-owned commerce using a private session proof and durable idempotency keys.

The loopback synthetic retailer owns durable effects, late buyer identification, hosted confirmation and order status. Guest shipping information and a validated retailer account are supported; real third-party identity requires its retailer adapter. The middleware owns the intent/recovery ledger and scoped retailer polling. Opt-in MCP tools use `MCP_COMMERCE_DEMO=enabled`; opt-in UCP cart/checkout REST operations and discount negotiation use `UCP_COMMERCE_DEMO=enabled` without a buyer login. Both default to disabled. The UCP browser owns its durable request journal and an HttpOnly guest cookie; the cookie secret is never stored in SQLite or rendered in HTML. Use [the guest setup and acceptance guide](docs/GUEST_SHOPPING_TEST.md). The earlier Phase 3/4 account-bound guides are historical.

For the independent UCP browser client and read-only local AI agent, see [catalog setup](docs/UCP_CLIENT_SETUP.md). Start the browser client with `pnpm dev:ucp-client`; it runs separately on port 3200. Its shopping screens use a guest cookie and need live browser acceptance. Each `dev:live` start replaces its disposable databases; persistent restart testing uses separately provisioned databases.

The source adapter accepts one fixed Vietnamese JSON mapping with integer VND amounts. Search removes Vietnamese diacritics and matches all terms. Commercial data expires after 15 minutes; stale price is suppressed and availability becomes unknown. Descriptive data expires after 24 hours. This is snapshot search, not live availability.

Read [implementation status and outstanding gates](docs/IMPLEMENTATION_STATUS.md), [the current UCP browser and MCP/Claude acceptance checks](docs/GUEST_SHOPPING_TEST.md), [retailer contract](docs/RETAILER_CONTRACT.md), and the [phased plan](SHOWMEOUT_PHASED_IMPLEMENTATION_PLAN.md). The earlier Auth0 shopper guides describe historical behavior. Historical phase evidence remains scoped to its recorded behavior; the current delivery plan is revision 4.2.

Local checks include isolated cold database/journal restore, two-instance shared limits and shutdown controls. Run `pnpm release:verify` for that subset, `pnpm release:load` for the declared ten-minute workload, and `pnpm release:journal-backup --output .cache/backups/client.sqlite` for a private client backup containing requests and hashed guest metadata. It excludes raw guest cookies. See [guest release evidence](docs/GUEST_RELEASE_EVIDENCE.md) and [the operator/recovery runbook](docs/RELEASE_RUNBOOK.md). The latest full suite passed 66 tests locally; actual browser/Claude acceptance, remote CI and deployed/provider checks remain outstanding. Application quotas require managed edge protection before public traffic.

## Repository contents

Commit `.env.example`, the pnpm lockfile, SQL migrations, pinned UCP contracts and sanitized evidence. Keep actual configuration in the ignored `.env`. Dependencies, build output, local cache, logs, database journals/backups and key files are ignored. Private guest capabilities, continuation URLs and buyer information must stay out of committed documents and evidence.
