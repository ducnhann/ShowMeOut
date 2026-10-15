# ShowMeOut

ShowMeOut connects one independent retailer HTTP API to MCP and UCP using an approved catalog mapping, PostgreSQL import and shared commerce core.

**Current:** operator portal for scoped channel controls, catalog onboarding, retailer checkout requirements and synthetic order metrics; public catalog when its channel is enabled; opt-in privately owned guest cart/vouchers; retailer-hosted guest/account checkout, explicit confirmation and status polling; an MCP Apps view (product cards, cart, retailer checkout handoff) for hosts that render `ui://` resources. Checkout completion means synthetic order placement with no payment collected. Auth0 protects operators, not shoppers.

**Planned:** stable hosting for the Claude connector; integrated UCP shopping UI with hosted handoff or native sandbox checkout. Native payment is not implemented. Google-reference basket transfer is outside scope.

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

R1–R4 are accepted. Whole-MVP review found QF-F1 (a denied checkout incorrectly remained pending); QF-fix1 awaits independent correction and whole-MVP acceptance. See the [R4 coder packet](docs/jarvis/reports/R4-coder.md) for source SHA, exact checks and local browser evidence. Older audit snapshots are historical. Real Auth0/provider/host smoke and remote CI remain separate external checks.

New tenant/environment scopes start with MCP and UCP disabled. An authorized operator explicitly enables them at `/channels`; migration007 preserves existing scopes enabled. Channel disable blocks discovery and new dispatch while retaining owned reads, cancellation and lookup recovery. The overview shows only ShowMeOut-confirmed synthetic orders, with no payment collected, UTC 7/30/90-day windows and uncertain checkout requests separate. Missing provenance is explicit Unknown.

## Account-free local demo

Use Node 22.14–24 and pnpm 11.19.0:

```powershell
pnpm install --frozen-lockfile
pnpm check
pnpm contracts:check
pnpm test
pnpm demo
```

The demo runs actual isolated PostgreSQL, retailer HTTP/import and an official MCP client without Docker, .env, Auth0, model key or public domain. Installation requires registry access and approved dependency binaries. It stops its own processes; synthetic database directories remain under ignored .cache/postgres. This verifies catalog ingestion/public MCP, not native checkout or real Claude.

## Current interfaces and local boundaries

- /mcp: anonymous catalog tools; optional guest commerce tools require private ownership proof.
- /ucp/catalog and opt-in cart/checkout REST routes: negotiated pinned UCP, private guest commerce. Bootstrap/header transport is a ShowMeOut extension.
- /admin: authenticated mappings/imports/capabilities/commerce controls/status. Operator metadata lives at /.well-known/oauth-protected-resource/admin; public MCP/root OAuth discovery is absent.
- API 3100, retailer 3101, independent browser 3200, persistent local PostgreSQL 55432. Use the setup guide for exact commands/origins; dev:live data is disposable.

Prices/stock are catalog snapshots; retailer revalidates commerce totals. Product/image fixture URLs are placeholders and the browser has a bundled fallback. Keep raw loopback/database ports private, preserve public Host through HTTPS, and enforce retailer credentials. Application quotas require edge/ingress protection before public traffic.

Commit source, .env.example, lockfile, migrations, pinned contracts and sanitized evidence. Actual configuration, secrets, capability/continuation tokens, buyer data, dependencies, local databases and backups stay ignored/private. There is no production deployment claim.
