# Retailer catalog onboarding Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans inline in the dedicated coder worktree. The human selected one coder and one independent QC session; do not create subagents. Steps use checkbox syntax.

**Goal:** Let a provisioned retailer connect a PostgreSQL catalog through a read-only adapter and approve/import mapped data through the portal.

**Architecture:** Expose retailer-owned catalog snapshots through the existing HTTP envelope. Extend immutable mappings safely and reuse middleware import/preview/approval; a protected browser portal forwards existing operator credentials server-side.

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

- An incomplete/changed snapshot must not replace a working catalog; R1 tests this.
- Arbitrary SQL, unsafe identifiers/URLs and database credentials must not enter portal inputs; R1/R2 test this.
- Existing v1 mappings and canonical IDs must survive v2 support; R1 tests this.
- Unauthorized/foreign-scope operators must not import or inspect settings; R2 tests this.
- Source/mapping failure must show actionable issues with the last accepted catalog retained; R2 tests this.

## File map

New apps/retailer-adapter/{catalog,server,main}.ts is retailer-owned read-only DB → authenticated snapshot HTTP. New apps/retailer-portal/{server,view,main}.ts is browser BFF → protected middleware HTTP. Do not share retailer DB pool with middleware or demo-client. Existing pg/Fastify/auth/session utilities are sufficient. New protected middleware reads remain in focused retailer-admin.ts registered from api/server.ts.

### Task R1: Database reference adapter and v2 immutable mapping

**Files**
- Create: `apps/retailer-adapter/catalog.ts`, `server.ts`, `main.ts`, `tests/retailer-adapter.test.ts`.
- Modify: `packages/contracts/catalog.ts`, `apps/api/catalog.ts`, `retailer.ts`, `server.ts` preview parsing; `apps/worker/main.ts`, `jobs.ts`, `apps/api/main.ts`, `scripts/live-local.ts` for separate catalog-source configuration; `tests/catalog.test.ts`, `tests/integration.test.ts`, `docs/RETAILER_CONTRACT.md`, `.env.example`, `package.json`.
- AC: `docs/jarvis/ac/R1.md`.

**Interfaces**
- Preserve v1 defaultMapping and `mapItem(input: unknown): CatalogItem`. Extend to `mapItem(input: unknown, mapping?: Mapping): CatalogItem`, default v1.
- v2 Mapping: `{version:2, fields:{productId,variantId,title,price,currency,availability,url,imageUrl,sourceRevision}, availabilityValues:{inStock:string,outOfStock:string}}`; every fields value is a simple flat identifier matching `^[A-Za-z_][A-Za-z0-9_]{0,63}$`. No executable transforms, dotted traversal or caller SQL. Optional explicit metadata keys may be added only for metadata actually supported by the spec, tested and used.
- `preview(items: unknown[], mapping?: Mapping)` and activate load/use the exact approved mapping. Extract source identity through that mapping before quarantine/dedup. Approval definition stays immutable and part of snapshot import identity.
- `GET /catalog/snapshot` on adapter matches fetchSnapshot's actual path and returns existing SourcePageSchema envelope; bearer adapter token required. PostgreSQL URL/view/column config lives only in retailer environment. Read in read-only transaction from an allowlisted view, page at most 100 rows, cap 10,000, snapshot lifetime 5 minutes, maximum four retained snapshots; fifth concurrent snapshot returns bounded capacity error.
- Separate trusted catalog config `CATALOG_SOURCE_ORIGIN`/`CATALOG_SOURCE_TOKEN` from existing commerce `RETAILER_ORIGIN`/`RETAILER_TOKEN`; when absent, retain existing retailer-source fallback. Worker and source-preview use catalog config only; cart/checkout/policy HTTP always uses commerce config. Test a catalog-only adapter plus independent mock retailer commerce in one integration, with mapped source variant IDs matching actual retailer sellable IDs. Imported IDs are not automatically commerce-capable; declare catalog-only status without compatible commerce configuration and show confirmed retailer rejection for unsupported IDs.
- Expose a `retailerAdapter(options)` factory with injected pg pool/config for real DB tests; main validates env and listens loopback behind configured HTTPS. Preserve fetchSnapshot consistency/URL/DNS/payload safeguards.

- [ ] Add real PostgreSQL fixture table/view with English source columns; assert a v2 mapping creates the exact same canonical facts/IDs as equivalent v1 data. Assert price rounding/unsafe integers/unknown currency/bad URL/bad availability/identifier injection are rejected or quarantined; valid prior catalog remains on incomplete snapshot.
- [ ] Add paginated adapter test over >100 rows with a concurrent DB edit; all pages must retain one snapshot ID/revision/count. Expired/forged cursor and fifth retained snapshot reject. Read-only DB role cannot write. Bearer absent/wrong fails.
- [ ] Run `pnpm exec tsx --test tests/retailer-adapter.test.ts tests/catalog.test.ts tests/integration.test.ts tests/retailer.test.ts`; new missing behavior fails.
- [ ] Implement bounded reference adapter and v2 mapping using pg, zod and existing HTTP envelope. Preserve v1 callers and update preview/import callers/tests once. Pass conversion through SourceItemSchema/mapItem's existing validations. Document source provision and explicit limits; do not store DB credentials in middleware or expose them in source status.
- [ ] Run focused tests, `pnpm check`, `pnpm contracts:check`; pass. Update contract/env example with placeholders only and reference adapter launch command.
- [ ] Commit/report R1; wait QC.

### Task R2: Retailer portal and onboarding workflow

**Files**
- Create: `apps/retailer-portal/server.ts`, `view.ts`, `main.ts`, `apps/api/retailer-admin.ts`, `tests/retailer-portal.test.ts`.
- Modify: `apps/api/server.ts`, `main.ts`; `apps/demo-client/auth.ts` only for consumed scope/return-location parameters preserving default behavior; `scripts/live-local.ts`, `CONTRIBUTING.md`, `.env.example`, `package.json`.
- Test existing: `tests/auth.test.ts`, `tests/ucp-browser-session.test.ts`, `tests/server.test.ts`.
- AC: `docs/jarvis/ac/R2.md`.

**Interfaces**
- Produce `retailerPortal(options)` Fastify factory; origin HTTPS and middleware origin fixed server config, optional injected auth/HTTP only for tests. Portal loopback port 3201; don't collide with 3100/3101/3200.
- Reuse existing Auth0 PKCE/state/nonce/server session boundary; the portal requests catalog:read/catalog:write, not commerce permissions. Add consumed optional login scopes/return path only if needed; existing shopper defaults/tests remain unchanged.
- `GET /admin/source`: catalog:read, safe provisioned origin/schema/status (no token, connection string or credentials).
- `POST /admin/source/preview`: catalog:write, bounded read of fixed provisioned source and selected mapping; no arbitrary origin/SQL from browser. Reuse preview result shape and existing /admin/mappings and /admin/imports.
- Every /admin route verifies authenticated subject against trusted AUTH_OPERATOR_SUBJECTS for config.scope (one provisioned retailer per deployment). Add explicit subject binding to apiServer config/startup and fixtures; fail closed if missing. RLS is data isolation, not operator authorization. No caller-supplied scope selection. Test a fully valid foreign subject with proper scope/client and require 403.
- Portal forms use owner session/CSRF and same-origin POST; BFF holds bearer credentials. Mapping editor submits only constrained R1 mapping; approval/import ID is confirmed by backend before progressing.
- Views: Overview, Catalog connection, Checkout, AI channels. Last two are explicit awaiting-configuration placeholders until R3/R4, not fake working toggles.

- [ ] Add route/HTTP tests: anonymous redirect/401; bad scope 403; wrong origin/CSRF rejected; bearer/DB sentinel strings never in response/HTML; foreign-scope IDs fail; v2 mapping preview→approval→import state reaches actual catalog.
- [ ] Add invalid source/quarantined/incomplete and duplicate import tests; UI reports pending/running/succeeded/dead/quarantine accurately and retains prior catalog. No optimistic success on enqueue.
- [ ] Run `pnpm exec tsx --test tests/retailer-portal.test.ts tests/auth.test.ts tests/ucp-browser-session.test.ts tests/server.test.ts tests/integration.test.ts`; missing portal behavior fails.
- [ ] Implement responsive Shopify-like sidebar, connection status/setup guidance, constrained field selectors, preview rows/errors, explicit Approve mapping, Start import and status/quarantine. Use current API/worker, no manual canonical-row edits. Existing local runner may launch portal only with explicit config, never weaken operator auth for convenience.
- [ ] Run focused tests/`pnpm check`/`pnpm contracts:check`; pass. Browser at 320/768/1440px, keyboard-only: login seam → source preview → fix mapping → approve → import → view status. Synthetic login fixture acceptable for deterministic UI; record real Auth0 separately.
- [ ] Commit/report R2; wait QC.

