# Retailer checkout and channel controls Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans inline in the dedicated coder worktree. The human selected one coder and one independent QC session; do not create subagents. Steps use checkbox syntax.

**Goal:** Let retailers choose supported checkout requirements, require storefront login, control AI exposure and inspect confirmed synthetic sales.

**Architecture:** Persist and enforce checkout policy at retailer authority; portal/API use authenticated HTTP to manage it. Persist scoped channel policy in middleware and derive enforcement channel from trusted transport, keeping historical reads and recovery available.

**Tech Stack:** TypeScript, Node 22.14–24, pnpm 11.19.0, Fastify, pg, zod, existing UCP validators and SQLite journal.

**Spec:** [MVP design](../specs/2026-10-14-agent-retailer-mvp-design.md)

## Global Constraints

- Node 22.14–24; pnpm 11.19.0; existing dependencies.
- No new payment/authentication provider, no live charges, no native payment, no production deployment.
- Preserve retailer authority, forced RLS, ownership, CSRF/origin checks, expiry, durable idempotency, current revisions and lookup-only unknown-outcome recovery.
- Keep locked UCP version 2026-08-25 and artifact/manifest bytes unchanged.
- Guest browsing/shopping stays account-free; mandatory retailer login applies to checkout only.
- No source/database/API credentials, private capabilities or buyer personal data in model context, browser storage, logs, reports or git.
- No scheduled task; one coder and one QC worktree; Jarvis alone releases the next task.

## Review Focus

- Crafted guest POST under login-required policy must fail; R3 tests this.
- Policy changes after review must invalidate old authorization without changing completed orders; R3 tests this.
- Disabled exposure must block direct lookup/new dispatch, including guessed IDs and forged channel parameters; R4 tests this.
- Disabling a channel with an unknown dispatched effect must preserve read/recovery/cancel; R4 tests this.
- Retried status polls and two tenants must not duplicate/mix order metrics; R4 tests this.

## File map

Checkout policy: retailer checkout-policy.ts + retailer migration, hosted.ts/commerce.ts validation and authenticated policy HTTP. Portal accesses through API retailer.ts adapter. Channel policy and synthetic order summaries: focused middleware retailer-settings.ts + scoped middleware migration, registered in retailer-admin.ts, enforced in catalog/operations routes. Existing MCP/UI guest state remains unchanged.

### Task R3: Configurable retailer checkout policy

**Files**
- Create: `packages/contracts/retailer-policy.ts`, `apps/mock-retailer/checkout-policy.ts`, `migrations/005-retailer-checkout-policy.sql`, `tests/checkout-policy.test.ts`.
- Modify: `apps/mock-retailer/hosted.ts`, `commerce.ts`, `server.ts`; `apps/api/retailer.ts`, `retailer-admin.ts`; `apps/retailer-portal/server.ts`, `view.ts`; `scripts/migrate.ts`, affected local test DB fixtures, `docs/RETAILER_CONTRACT.md`.
- AC: `docs/jarvis/ac/R3.md`.

**Interfaces**
- `CheckoutPolicySchema`: `{revision:number, mode:'guest_allowed'|'storefront_login_required', fields:Record<'name'|'phone'|'address'|'email'|'deliveryNote','off'|'optional'|'required'>}`. revision positive integer. Defaults require name/phone/address and turn email/note off. Name 2–100, phone existing regex 7–20, address 5–300, email valid max254, note max500; reject unknown fields. Guest and account shoppers supply required recipient fields not already evidenced at the retailer; do not assume account login supplies recipient data.
- `GET /commerce/checkout-policy`, `PUT /commerce/checkout-policy` require retailer bearer token; PUT includes expectedRevision and fails stale update. API `GET/PUT /admin/checkout-policy` require catalog:read/write and use fixed retailer HTTP.
- Checkout review stores policy revision alongside reviewed checkout revision. Re-evaluate both in confirmation transaction. Mandatory mode rejects guest identity/session even if created before policy change. Guest policy requirements are checked on receipt and again at confirmation; require fresh form/review when changed.
- Produce GET/POST /checkout/:id/requirements on an existing owned session for newly required information, plus POST /checkout/:id/login for guest-to-existing-account authorization on the same checkout. Both require checkout-bound session+CSRF, validate current policy under lock, retain checkout ID, revoke superseded sessions and invalidate prior review. Never require a redeemed continuation for recovery; completed orders cannot be rebound.
- Buyer values remain retailer-local; middleware/model get policy definition only, not submitted information. Unpaid synthetic order behavior unchanged.

- [ ] Add field-mode tests: required email rejects omitted/invalid, optional email validates when supplied, off field rejects submitted unexpected value, note bounds and escaping; defaults preserve existing name/phone/address guest path.
- [ ] Add crafted guest POST and pre-existing guest-session confirm under storefront_login_required; both reject. Valid existing retailer account goes to review and one unpaid order. Policy revision changed after review rejects old confirm; completed order remains readable/unchanged. Wrong retailer token, admin scope and CSRF fail.
- [ ] Run `pnpm exec tsx --test tests/checkout-policy.test.ts tests/guest-shopping.test.ts tests/ucp-commerce.test.ts tests/retailer.test.ts tests/retailer-portal.test.ts`; new cases fail.
- [ ] Implement policy storage/admin UI/form/validation. Preserve continuation expiry, CSRF, stock/price checks and existing deterministic confirmation transaction; policy enforcement is not a frontend-only condition. Migration runner/test setup applies new retailer migration once, idempotently.
- [ ] Run focused tests/`pnpm check`/`pnpm contracts:check`; pass. Browser demonstrates required-email guest flow, force-login mode, stale policy review and clear recovery path.
- [ ] Commit/report R3; wait QC.

### Task R4: Exposure controls and confirmed synthetic sales

**Files**
- Create: `apps/api/retailer-settings.ts`, `migrations/007-retailer-settings.sql`, `tests/retailer-channels.test.ts`, `tests/retailer-metrics.test.ts`. A3 consumes middleware migration 006 for UCP revisions; preserve it and use 007 for these settings.
- Modify: `apps/api/retailer-admin.ts`, `server.ts`, `catalog.ts`, `operations.ts`, `mcp-commerce.ts`, `ucp.ts`, `ucp-commerce.ts`; `apps/retailer-portal/server.ts`, `view.ts`; `scripts/migrate.ts`, affected DB setup/tests, `HANDOFF.md`, `README.md`, `docs/DEVELOPER_OWNERSHIP.md`.
- AC: `docs/jarvis/ac/R4.md`.

**Interfaces**
- `Channel = 'claude' | 'web_agent'`; `ChannelPolicy = {revision:number; channels:{claude:boolean;web_agent:boolean}}`.
- `GET/PUT /admin/channels`: existing catalog:read/write, expectedRevision on PUT; log safe actor/time, no secrets. Persist tenant/environment with forced RLS, use scoped(pool,scope,...). Existing baseline retailer migration gets both true; freshly provisioned scope false until explicit operator opt-in.
- Trusted MCP route maps claude; configured UCP platform client maps web_agent. Do not accept caller-selected transport/channel, including in mutations.
- Catalog search/list/lookup and NEW commerce preparation/dispatch consult policy. For disabled channel: searches return empty with disabled notice; product/direct lookup 404 or documented channel_disabled error; writes 403 channel_disabled, no retailer effect. Recovery of ALREADY dispatched operations remains lookup-only and owned reads/cancel remain available. A prepared-but-not-dispatched new write is denied when policy changes. Persist trusted channel provenance at preparation. Policy save and executeOperation dispatch-state admission use the same scoped settings-row/advisory lock; check and admission are atomic relative to disable. Already-admitted effects retain lookup recovery. Internal owned-resource enrichment must not use discovery filters that would break cart reads after disable.
- `GET /admin/sales?days=7|30|90`: `{currency:'VND',synthetic:true,orderCount:number,orderAmountMinor:number,pendingCount:number,byDay:{day:string,orderCount:number,orderAmountMinor:number}[],byChannel:...}`; UTC window, absent data zero, each confirmed retailer order ID counted once. Use RetailerOrder.created_at as placement time, not polling time. pendingCount includes only unresolved dispatched create_checkout intents by original dispatch timestamp in the UTC window; exclude preparing/cart/failed/completed intents and label Uncertain checkout requests. Record summaries when existing syncCheckout gets authoritative completed checkout/order; derive channel from owned resource provenance. No arbitrary retailer DB reads.
- Saved metric summaries are scoped and unique on retailer order ID; include only safe status/amount/channel/time, not buyer details/capabilities.

- [ ] Add full bypass matrix: MCP and UCP search, list/product/variant lookup, known/guessed variant add/create/update/checkout; forge channel in body/header; disable after prepare before execute. Assert zero new retailer effects. Re-enable exposes eligible products again. Owned reads/cancel/lookup-only pending recovery still work after disable.
- [ ] Add metric assertions: checkout created or timed out yields orderCount=0; confirmed unpaid order yields count1/amount from retailer; duplicate polls/recovery remain count1; two scoped retailers stay isolated; UTC boundaries and 7/30/90 windows precise; empty/missing attribution handled honestly without invented channel.
- [ ] Run `pnpm exec tsx --test tests/retailer-channels.test.ts tests/retailer-metrics.test.ts tests/mcp-single-cart.test.ts tests/ucp-commerce.test.ts tests/server.test.ts tests/retailer-portal.test.ts`; new cases fail.
- [ ] Implement shared policy gate in trusted channel paths/root shared code; don't scatter a UI-only toggle. Preserve grant checks/read recovery and distinguish new dispatch versus recovery. Implement portal persistent switches and synthetic overview cards/day chart/channel table. Future platforms disabled Coming soon. Label no payment collected and ShowMeOut-confirmed subset.
- [ ] Run focused tests, `pnpm check`, `pnpm contracts:check`, `pnpm test`; pass. Browser save/toggle/reload and compare real UCP/MCP traffic; complete one unpaid synthetic order and verify dashboard exactly once.
- [ ] Update current handoff/ownership docs to remove superseded assignments and describe actual boundaries/check evidence. Commit/report R4; wait QC/QF. Never auto-deploy.
