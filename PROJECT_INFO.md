# ShowMeOut — Project information

> A summary so that a newcomer (or the team later on) can get up to speed quickly. Updated: 2026-10-24.
> The detailed and most current sources are still `HANDOFF.md` and the `docs/` folder; this file is only a summary.

## 1. What the project is

**ShowMeOut** is capstone project 2: a system that takes a shopper through the whole shopping journey with an AI assistant, from finding a product, choosing size/colour/seller, adding it to the cart and applying a voucher, to moving to the retailer's checkout page and viewing the order status.

Core idea: **one independent retailer** (here a synthetic shop) is connected to AI shopping platforms through two protocols that share one commerce core:

| Protocol | Used for | Notes |
|---|---|---|
| **MCP** (Model Context Protocol) | Claude (web/desktop) | Adds an **MCP Apps view**: product cards and the cart shown right inside the chat frame |
| **UCP** (Universal Commerce Protocol, pinned 2026-08-25) | Other AI shopping platforms | REST with version negotiation; its adapter is separate from MCP |

The two adapters **do not depend on each other**; both call the same core: catalog, guest sessions, cart, idempotent operations, and the HTTP adapter to the retailer.

**Safety scope:** this is a synthetic demo. Completing checkout means *a synthetic order was placed and no money was taken*. There is no card-number field, and nothing imitates Shop Pay or a real brand. It is not claimed to be production-ready.

## 2. Architecture

```
Claude / UCP platform
   │  MCP (/mcp)            │  UCP (/ucp/*)
   ▼                        ▼
 apps/api  ── shared commerce core (catalog, guest sessions, operations, ownership)
   │                                   │
   │ PostgreSQL (catalog, journal)     │ authenticated HTTP
   ▼                                   ▼
 apps/worker (catalog import)     apps/mock-retailer (prices, stock, cart, checkout, orders)
```

Principles throughout:
- **The retailer is the source of truth** for prices, stock, totals, promotions and orders. The catalog is only a snapshot, which the retailer re-checks on every operation.
- **Guests** shop through a `shoppingSession`: a secret token the client holds. Each session has exactly **one cart**.
- Cart-changing operations go through `prepare_mutation` → `execute_mutation` with durable idempotency; an unknown outcome is **recovered by lookup** (`recover_mutation`), never resent.
- Security in layers: mandatory RLS in the database, CSRF protection, request limits, and an operator kill switch. Auth0 protects only the operator area (`/admin`); shoppers need no account.

## 3. Technology

TypeScript · Node 22.14–24 · pnpm 11.19.0 · Fastify 5 · PostgreSQL (embedded-postgres for local/test) · `@modelcontextprotocol/sdk` 1.31.0 · zod 4 · ajv · jose · tsx · TypeScript 7.

## 4. Folder layout

| Path | Contents |
|---|---|
| `apps/api` | Main API: MCP server, UCP routes, admin, `mcp-app-view.ts` (the MCP Apps view), `mcp-app.ts` (view schema/builder) |
| `apps/mock-retailer` | Synthetic retailer: orders, promotions, retailer-hosted checkout pages |
| `apps/worker` | Job that imports the retailer catalog through an approved mapping |
| `apps/demo-client` | UCP demo client (web agent), agent, client-side journal |
| `packages/contracts` | Shared contracts: catalog, search, product-art, retailer fixture, errors, UCP pins |
| `migrations` | SQL for catalog, retailer, guests, promotions, commerce controls |
| `scripts` | `live-claude.ts`, `live-local.ts`, `view-playground.ts`, migrate, bootstrap, demo, contract checks |
| `tests` | Test suite (catalog, marketplace, guest-shopping, mcp-app-view, mcp-single-cart, search-match, retailer, ucp-*, release...) |
| `docs` | Plans, ADRs (9 decisions), runbook, Claude acceptance guide, UI notes |

## 5. Features

**Catalog and search**
- Imports the retailer catalog through an approved mapping and stores it in PostgreSQL.
- **Word-start** search: "tee" returns only tees, not every item from "Street Style Shop". The rule is in `packages/contracts/search.ts` and is shared by MCP and UCP. Seller names are not searchable text.
- English price phrases are understood ("under 200k", "between 100k and 300k", "over 1 million"); the older Vietnamese phrases still work.
- `search_products` accepts up to 5 queries in one call (results grouped).

**Synthetic marketplace data**
- 2–3 sellers per product (ShowMeOut Official, Street Style Shop, Fashion Depot 24h), clear sizes/colours, delivery estimates, and SVG illustrations served publicly by the retailer.
- Automatic retailer-side promotions, computed per seller: top + bottom combo 50,000 VND off per set (`TOP_BOTTOM_COMBO`), 10% off socks when buying 2 or more pairs (`SOCKS_2_PLUS`); the `SAVE10` code applies after the combo; `SALE10` is refused. Shipping is not yet in the total.

**Guest shopping**
- Private per-session cart, vouchers, retailer-hosted checkout (guest form or retailer account), a clear confirmation step, a synthetic order, and status checks by authenticated polling.
- One session has only one cart: creating a second cart is refused with `active_cart_exists`.
- A checkout waiting for the shopper's confirmation on the retailer page updates **by itself**: the web agent's cart panel polls `GET /shopping/status` every 4 seconds (and the moment the shopper returns to the tab) and reloads when a status changed, never while a message is being typed or quantities are edited; the MCP view re-reads the checkout with `get_checkout` every 4 seconds and turns into "Order placed". Both stop after about 15 minutes; the manual Refresh / Check order status buttons stay.
- A cart with items from several shops is checked out **one shop at a time**: checking out one shop does not change the other shops' lines, prices or promotions, and a price change or stock problem at one shop does not block the others.

**Demo billing (no payment is taken)**
- Plans in `packages/contracts/billing.ts`: Free (0 VND, 2,000 AI requests and 20 orders a month, no paid extra usage), Starter (199,000 VND, 20,000 requests, 300 orders, then 10 VND per request and 2,000 VND per order) and Pro (990,000 VND, 200,000 requests, 3,000 orders, then 5 VND and 1,000 VND). Prices are illustrative. A month is a calendar month in Vietnam time.
- The API counts every answered MCP and UCP request per channel and month (`usage_counters`, catalog migration `010-billing.sql`); orders come from the same confirmed-order rows as the sales report. A refused request (4xx, 5xx) is not billed.
- Retailer Portal **Billing** page: plan, usage bars, estimate for the running month, plan switch (from next month) and issued invoices. A closed month is invoiced the first time billing is read after it ends, with its plan and prices copied in. The Overview lists usage at 80% of a limit and above.
- `BILLING_ENFORCE=1` makes a plan without paid extra usage (Free) refuse AI requests with `quota_exceeded` (HTTP 402) once its included requests are used; by default it only warns.

## 6. MCP Apps view (the view inside the chat frame)

One self-contained HTML file, registered at `ui://showmeout/shop.html` (`text/html;profile=mcp-app`), following MCP Apps 2026-01-26. CSP: empty `connectDomains`, and `resourceDomains` holds only the https image origins taken from the catalog.

**Screens:** Shop page (search box + shortcuts Tops/Pants/Skirts/Socks/Caps/Bags), bordered product cards (horizontal scroll), product detail, cart grouped by seller, checkout, "Order placed", errors and empty states. **Every screen has a "Back to shop" button.**

**Detail screen:** the product picture is shown whole (square, centred, at most 340 px); tapping it opens a **large picture viewer** inside the frame (closed with *Close*, Esc or a tap on the dark backdrop); it opens in **two steps like a marketplace**: first the **list of shops** that sell the product (shop name, price or "From" price, delivery, how many colours and sizes; a shop with nothing to sell is still listed, but cannot be chosen), then the **chosen shop's own options**: colour with thumbnails, size with text buttons, a quantity stepper, **Add to cart** and **Buy now**, with *Change shop* to go back. The list shows **5 shops per page** with ‹ › arrows and page numbers (a long list shows the first, the last and the neighbours of the current page), so every retailer stays reachable and none is cut off. A product with one shop, or with offers that name no shop, skips the list. The web agent's product panel (`apps/demo-client/shopping-view.ts`) works the same way: shop list with paging, then that shop's colour and size offers each with its own *Add to cart*.

**Three kinds of events** (everything exchanged with the host goes through the `events` layer):
| Kind | Effect |
|---|---|
| `notification` | Changes only local state (size, seller, quantity, open/close the large picture); nothing is sent out |
| `tool_call` | Asks the host to run an MCP tool (`tools/call`) |
| `prompt` | Asks the host to send a message on the shopper's behalf (`ui/message`) |

**One frame only:** every time Claude calls a tool, a new card is added to the chat (this cannot be avoided), so the view searches inside its own frame with `tool_call`; if nothing is found it stops, and the server tells the model not to search again (the `notice` is inside `structuredContent` because that is the part the model actually receives).

**The view never holds `shoppingSession` or calls the network directly**; everything that leaves the iframe goes through the host.

## 7. How to run

```powershell
pnpm install --frozen-lockfile
pnpm check            # type check
pnpm contracts:check  # check contracts/UCP pins
pnpm test             # test suite (needs embedded PostgreSQL)
pnpm test:each        # same suite, one file at a time with a line per file (use on Windows)
pnpm demo             # demo without Docker/Auth0/model key
```

| Command | What it does |
|---|---|
| `pnpm dev:claude` | Starts the stack and a temporary tunnel to try it with **real Claude web** (see `docs/CLAUDE_APPS_ACCEPTANCE.md`) |
| `pnpm dev:view` | Local sandboxed host with an event log for trying the view (`127.0.0.1:4179`) |
| `pnpm dev:live` | One-off local stack (`--reset` gives a fresh database, needed once to get the English catalog) |
| `pnpm dev:api` / `dev:retailer` / `dev:worker` | Run each service |
| `pnpm dev:ucp-client` / `demo:agent` | UCP demo client and agent |
| `pnpm db:up` / `db:migrate` / `db:bootstrap` | Docker Postgres, migrations, bootstrap |

Default ports: API 3100, retailer 3101, UCP browser 3200, local PostgreSQL 55432.

## 8. Verification status (honest)

- Real Claude web was run through once on 2026-10-12 (catalog, cart, voucher, checkout, status, Apps display) over a temporary tunnel.
- Since then the interface has been redesigned several times (new look, in-frame search, large picture...). These parts **were tested with a fake host and Chromium, but not re-run on real Claude** in every detail; the user confirmed that step P (no more unrelated products) and R (in-frame search) are fine, while step Q (Claude stops when nothing is found) needs another try after the fix.
- The English conversion and per-shop checkout (2026-10-24) were tested with the test suite file by file; they have not been tried on real Claude yet.
- Not yet verified: fresh install + remote Linux CI, stable hosting, isolation of two guests on real Claude.

## 9. Remaining work / roadmap

| Milestone | Content | Status |
|---|---|---|
| M1 | Core cleanup: reuse checkout only under the right conditions, check retailer results, "no money taken" label | Done |
| M2 | Integrated UCP chat: products, retailer cart, vouchers, hosted handoff | Planned |
| M3 | MCP Apps view for catalog/cart/checkout handoff | Done and passed once on real Claude; the new interface has not been re-tried |
| M4 | Native UCP sandbox checkout (totals, review, deterministic sandbox payment, order) | Planned |
| M5 | Real browser/host acceptance, then the real release gates | Planned |

Known gaps: list/compare prices, product reviews, multi-picture gallery, a web Chat App that accepts pictures/URLs, "Checkout with Shopify" through a prefilled URL, Agent Auto-Checkout, and the `@modelcontextprotocol/ext-apps` package is not used yet (reason in `docs/MCP_APP_UI.md`). The upgrade plan is in `reports/showmeout-upgrade-plan.md` (project files). Before going public: stable hosting following the deployment plan, limit the retailer tunnel to the checkout/order/policy routes only, edge protection and monitoring.

## 10. Git

- Branch `master` is the main branch; work goes on separate branches and is not pushed without asking.
- Commit identity: `tlnguyen13022005 <tlnguyen13022005@gmail.com>`; on Windows use `git -c core.autocrlf=true`.
- Convention: no `Co-Authored-By` line or Claude session link in commits/PRs; no force-push unless asked. Two old commits `5377c14` and `030b90a` still carry trailers on origin (left as they are).
- Kept out of git: real configuration, secrets, tokens, shopper data, local DBs, backups, screenshots. Committed: source code, `.env.example`, lockfile, migrations, pinned contracts, sanitised evidence.

## 11. Further reading

| Need | Read |
|---|---|
| Current status, next steps | `HANDOFF.md` |
| Setup, environment, DB | `CONTRIBUTING.md` |
| Delivery and acceptance plan | `SHOWMEOUT_PHASED_IMPLEMENTATION_PLAN.md` |
| Architecture, product boundaries | `RETAIL_COMMERCE_MIDDLEWARE_PRODUCTION_PLAN.md` |
| MCP Apps view | `docs/MCP_APP_UI.md` |
| Trying it on real Claude (runs 3–6, steps M–S) | `docs/CLAUDE_APPS_ACCEPTANCE.md` |
| Retailer contract | `docs/RETAILER_CONTRACT.md` |
| Claude connector deployment | `docs/CLAUDE_MCP_DEPLOYMENT_PLAN_2026-10-10.md` |
| Operations, recovery, shutdown | `docs/RELEASE_RUNBOOK.md` |
| Glossary | `CONTEXT.md` |
| Architecture decisions | `docs/adr/0001` – `0009` |
