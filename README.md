# ShowMeOut

ShowMeOut connects one independent retailer HTTP API to MCP and UCP using an approved catalog mapping, PostgreSQL import and shared commerce core.

**Current:** operator portal for scoped channel controls, catalog onboarding, retailer checkout requirements and synthetic order metrics; public catalog when its channel is enabled; opt-in privately owned guest cart/vouchers; retailer-hosted guest/account checkout, explicit confirmation and status polling; an MCP Apps view (product cards, cart, retailer checkout handoff) for hosts that render `ui://` resources. A shop without a website takes orders paid on delivery: request, delivery fee, buyer's agreement, shipping and receipt, all through an emailed order link ([ADR 0014](docs/adr/0014-pay-on-delivery-through-an-order-link.md)). Nothing is paid online. Auth0 protects operators, not shoppers.

**Delivered UI:** integrated UCP chat, validated catalog cards, direct cart/voucher/hosted-checkout/recovery and upright cards in horizontal rows. **Planned separately:** stable hosting for the Claude connector. Native payment is not implemented. Google-reference basket transfer is outside scope.

## Start here

Read [HANDOFF.md](HANDOFF.md) for current status/next work. Load other documents only for the task:

| Task | Read |
|---|---|
| Install/run/services/environment | [CONTRIBUTING](CONTRIBUTING.md) |
| Delivery and acceptance | [phased plan](SHOWMEOUT_PHASED_IMPLEMENTATION_PLAN.md) |
| Architecture/product boundaries | [production plan](RETAIL_COMMERCE_MIDDLEWARE_PRODUCTION_PLAN.md) |
| Parallel contribution | [ownership](docs/DEVELOPER_OWNERSHIP.md), [UI contracts](docs/UI_CONTRACTS.md) |
| Live guest browser/Claude setup | [guest acceptance](docs/GUEST_SHOPPING_TEST.md) |
| MCP Apps view in real Claude (`pnpm dev:claude`) | [Claude acceptance](docs/CLAUDE_APPS_ACCEPTANCE.md) |
| Commerce adapter | [retailer contract](docs/RETAILER_CONTRACT.md) |
| Release/restore/shutdown | [runbook](docs/RELEASE_RUNBOOK.md) |

R1–R4, corrected whole-MVP review, Gemini continuation/privacy and UI3 are accepted locally; [delivery](docs/jarvis/DELIVERY.md) preserves exact product/QC provenance. [M2 integration](docs/jarvis/reports/M2-coder.md) combines accepted product and planning docs; independent integration QC precedes Jarvis's primary-master update. Older audit snapshots are historical. Real Auth0/Claude-host, remote Ubuntu CI and production deployment remain separate external checks; no remote publication is claimed.

New tenant/environment scopes start with MCP and UCP disabled. An authorized operator explicitly enables them at `/channels`; migration007 preserves existing scopes enabled. Channel disable blocks discovery and new dispatch while retaining owned reads, cancellation and lookup recovery. The overview shows only ShowMeOut-confirmed synthetic orders, with no payment collected, UTC 7/30/90-day windows and uncertain checkout requests separate. Missing provenance is explicit Unknown.

## One-terminal development

With Node 22.14–24, pnpm 11, installed dependencies and the [configured HTTPS origins](docs/UCP_CLIENT_SETUP.md) in `.env`, choose one command.

| Command | Starts |
| --- | --- |
| `pnpm dev` | Web agent and live stack using existing tunnels |
| `pnpm dev:full` | Four public ngrok tunnels, web agent and live stack |
| `pnpm dev:tenant` | [Separate demo tenant](docs/DEMO_TENANT.md) using existing tunnels |
| `pnpm dev:tenant --tunnels` | Separate demo tenant with four public ngrok tunnels |

The agent listens on 3200 before the API validates the public UCP profile. The live stack starts PostgreSQL, the retailer (3101 with commerce), API (3100), worker and configured Portal (3201). Press Ctrl+C once and wait for shutdown before switching modes. Saved data survives restarts. It also starts the [HeyCupie shop website](docs/HEYCUPIE.md) on 3103. The individual `dev:live` and `dev:ucp-client` commands remain available.

For the built-in feed with `APP_ENVIRONMENT=demo`, `pnpm dev:full` and `pnpm dev` import the sample catalog at startup. They enable Web Agent with `UCP_COMMERCE_DEMO=enabled` and Claude with `MCP_COMMERCE_DEMO=enabled`. The standalone `pnpm dev:live` also enables Claude with that flag. Each restart reopens the requested channels for all visible offers in the demo tenant. Other channel settings, dedicated feeds and empty onboarding tenants retain their policy.

For Claude, add the printed `PUBLIC_ORIGIN/mcp` URL once in Settings → Connectors and enable it in the conversation. Keep the connector while the URL is unchanged. Check access with `list_categories` and `search_products`. A `channel_disabled` result means the API is reachable but the tenant has disabled Claude. The separate `pnpm dev:claude` starts its own disposable stack and cannot share ports with the web demo.

For Web Agent, wait for `[catalog] Web Agent search verified` and the final ready message. The launcher reads categories and searches via public UCP. Subsequent `/ready` requests check the channel and fresh visible sample offers locally. Chat also needs `GEMINI_API_KEY` and `GEMINI_MODEL`. Startup makes no Gemini call.

To [demo a shop alongside the sample catalog](docs/DEMO_SCRIPT.md), connect the shop through the Portal while this stack runs. Keep the shared feed unchanged.

Tunnel mode needs ngrok v3, commerce and Portal credentials. Use only demo data. It publishes the four services on the HTTPS origins in `.env` and stops only its own agents. Set `NGROK_CONFIG_DIR` to the directory containing `mcp-domain.yml`, `retailer-tunnel.yml`, `demo-ucp-client.yml` and `retailer-portal.yml`. On Windows the default is `%LOCALAPPDATA%\Packages\ngrok.ngrok_1g87z0zv29zzc\LocalCache\Local\ngrok`. If those domains are already online locally, use `pnpm dev`.

## Account-free local demo

Use Node 22.14–24 and pnpm 11.19.0:

```powershell
pnpm install --frozen-lockfile
pnpm check
pnpm contracts:check
pnpm test:each   # or `pnpm test`; test:each runs one file at a time and does not hang on Windows
pnpm demo
```

The demo runs actual isolated PostgreSQL, retailer HTTP/import and an official MCP client without Docker, .env, Auth0, model key or public domain. Installation requires registry access and approved dependency binaries. This verifies catalog ingestion/public MCP, not native checkout or real Claude.

Tests and demos remove their own stopped PostgreSQL databases from `.cache/postgres` on process exit. A forced termination or a remaining server PID file can leave a directory behind. The persistent live database under `.cache/live` is managed separately.

## Current interfaces and local boundaries

- /mcp: anonymous catalog tools; optional guest commerce tools require private ownership proof.
- /ucp/catalog and opt-in cart/checkout REST routes: negotiated pinned UCP, private guest commerce. Bootstrap/header transport is a ShowMeOut extension.
- /admin: authenticated mappings/imports/capabilities/commerce controls/status. Operator metadata lives at /.well-known/oauth-protected-resource/admin; public MCP/root OAuth discovery is absent.
- API 3100, retailer 3101, independent browser 3200, persistent local PostgreSQL 55432. Use the setup guide for exact commands/origins; dev:live data is disposable.

Prices/stock are catalog snapshots; retailer revalidates commerce totals. Product/image fixture URLs are placeholders and the browser has a bundled fallback. Keep raw loopback/database ports private, preserve public Host through HTTPS, and enforce retailer credentials. Application quotas require edge/ingress protection before public traffic.

Commit source, .env.example, lockfile, migrations, pinned contracts and sanitized evidence. Actual configuration, secrets, capability/continuation tokens, buyer data, dependencies, local databases and backups stay ignored/private. There is no production deployment claim.
