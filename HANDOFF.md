# ShowMeOut — current handoff

Updated 2026-10-15. This is the current MVP handoff. Older milestone assignments in historical plans are superseded by the retailer-controls spec and Jarvis dispatch.

## Current scope

One synthetic retailer, public MCP/UCP discovery, privately owned guest carts and vouchers, and retailer-hosted checkout with explicit buyer confirmation. Checkout places an unpaid synthetic order. Auth0 protects operators; shoppers do not need Auth0. Native payments, stable hosting and deployment remain outside this change.

R1 established operator subject binding and retailer source boundaries; R2 added the retailer adapter/catalog onboarding portal and bounded previews; R3 added retailer-owned checkout requirements and existing-storefront-login policy. R4 adds persisted middleware channel controls and a safe synthetic order dashboard. R4 was accepted by independent QC. Whole-MVP acceptance then found QF-F1: a definitive channel denial left the shopper journal pending and blocked cancellation. QF-fix1 corrects only shared client response classification and is submitted for corrective and repeated whole-MVP review. Jarvis alone assigns the next task.

## Current behavior and ownership

- `apps/retailer-portal`: operator-only overview, catalog mapping/import, retailer checkout policy and AI channels. Secure private operator session, Origin/CSRF and fixed authenticated middleware calls; no database credentials or buyer values in forms/reports.
- `apps/api/retailer-settings.ts`: tenant/environment channel policy and safe order summaries. Public MCP route maps to claude (MCP exposure, not cryptographic host identity); configured UCP client maps to web_agent. Caller fields/headers cannot choose a channel.
- `apps/api/operations.ts`: shared grants, ownership, idempotent preparation/dispatch and lookup-only unknown recovery. Policy saves and dispatch admission take the same scoped shopping lock. Disabled channels block discovery and new effects, including undispatched prepared work. Owned reads, cancellations and dispatched recovery remain usable.
- `apps/mock-retailer`: authoritative prices/stock/totals, checkout information/account policy, buyer confirmation and order time. Middleware only sees whitelisted HTTP DTOs. Buyer information stays retailer-local.
- `apps/worker` and `apps/retailer-adapter`: validated scoped catalog imports from a provisioned read-only retailer source. Mapping approval never enables channels.

Middleware migration007 preserves existing scopes enabled and creates future scopes disabled. The operator must explicitly opt in at `/channels`; `db:bootstrap` and `dev:live` do not silently enable fresh scopes. Synthetic `demo` and `release:load` explicitly opt in as fixture setup. Middleware006 UCP revisions and retailer005 checkout policy are unchanged.

The overview counts each authoritative completed retailer order once, using retailer `created_at`, UTC calendar windows of 7/30/90 days and original checkout-channel provenance. Missing provenance is Unknown. Uncertain checkout requests means unresolved dispatched checkout-creation intents in the selected window, not orders or payments. Historical operations without an evidenced dispatch timestamp are not assigned an invented time. The overview is the ShowMeOut-confirmed subset, not the whole retailer or collected revenue.

## Verification and review

See [R4 coder packet](docs/jarvis/reports/R4-coder.md) for immutable source/final SHAs, exact checks, AC evidence and browser screenshots. Existing R3 accepted base is `1909a9c465f52e2610ad4126206ba46cc54ed7e6`; [R3 packet](docs/jarvis/reports/R3-coder.md) retains its historical checks.

[Current ownership](docs/DEVELOPER_OWNERSHIP.md), [retailer-controls plan](docs/superpowers/plans/2026-10-14-retailer-controls.md), [R4 acceptance](docs/jarvis/ac/R4.md), [ADR0010](docs/adr/0010-retailer-policy-and-channel-authority.md) and the linked MVP spec define the current authority boundaries. Older broad native-payment/two-developer assignments are historical, not standing authorization.

Real Auth0/provider/Claude-host smoke, remote Linux CI and production deployment are external and unverified by local synthetic fixtures. No automatic deployment, push, merge or new agent/worktree is authorized by this handoff.
