# Current ownership and authority

Updated 2026-10-15. Supersedes the 2026-10-03 two-developer assignment proposal. Jarvis dispatches bounded tasks; the coder implements and produces immutable evidence; ShowMeOut QC independently reviews the submitted source. No standing second-developer assignment or auto-deployment is implied.

| Responsibility | Owning layer | Boundary |
|---|---|---|
| Shared validation | `packages/contracts/catalog.ts`, `commerce.ts`, `retailer-policy.ts`, `retailer-settings.ts`; frozen UCP artifacts | Whitelisted finite values and validated HTTP DTOs; upstream artifacts remain byte-locked |
| Operator authorization | API admin hook + `retailer-admin.ts`; portal session/auth | Trusted configured operator subject and catalog read/write scopes; fixed server endpoints, private bearer tokens; Origin/CSRF for portal changes |
| Retailer source/import | `retailer-adapter`, worker, API catalog | Retailer-side read-only source; approved immutable mappings, validated snapshots and forced scoped RLS; no channel opt-in during import |
| Exposure policy | API `retailer-settings.ts`, middleware007 | Revisioned scoped claude/web_agent switches. MCP route/configured UCP client derive trusted provenance; future platforms disabled |
| Shared shopping | API `operations.ts`, `guest-shopping.ts`, `commerce-controls.ts` | Owner/grant/expiry/limits, idempotent ledger, shared scope lock for disable/dispatch, original dispatch time. Cancel/owned reads/recovery preserve history |
| MCP / UCP | API server/mcp-commerce/ucp/ucp-commerce | Discovery explicitly gated by route channel; owned-resource enrichment remains unfiltered. Controller cannot override retailer commerce facts |
| Retailer checkout authority | Mock retailer commerce/hosted/checkout-policy + retailer005 | Authoritative prices, stock, totals, recipient policy, existing storefront identity, review/confirmation, order created_at. Buyer data stays here |
| Synthetic sales | API summary recording during authoritative sync; operator overview | Safe scoped unique order ID/status/VND amount/time/channel only; UTC 7/30/90 days; uncertain dispatched checkout requests separate. No arbitrary retailer DB analytics |
| Operator portal | `apps/retailer-portal/server.ts`, `view.ts` | Escaped responsive HTML, channels/checkout/catalog/overview; bounded native HTTP decoder and validated contracts; no embedded operator token/buyer data |
| Demo client / MCP Apps | Existing demo-client and API MCP App presentation | Private guest ownership, independent UCP journal, confirmed retailer handoff; no native payment or model authority to place an order |

R4 source/verification/evidence are recorded in [coder packet](jarvis/reports/R4-coder.md). QC owns the independent QC report; the coder does not import or edit QC/primary board state. Middleware007 is the settings migration; middleware006 and retailer005 retain their existing owners and semantics.

Stable hosting, real Auth0/provider/Claude-host acceptance, native payments and deployment need their own explicit dispatch. Existing historical plans/ownership proposals are references, not new assignments.
