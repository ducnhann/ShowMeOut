# UI and controller contracts for parallel work

**Selected planning contract:** 2026-10-03, revision 4.2. This document fixes the smallest intended seam; it does not add executable types, controller actions or MCP Apps resources. Existing wire schemas remain authoritative. The initial product-presentation task can use these documented props/examples after the reviewed baseline is committed. Commerce/session/Apps adapters still need core-owner implementation and evidence before that work is independent.

## Reuse existing data

| Area | Existing source of truth | Presentation/controller agreement |
|---|---|---|
| Product/variant | `packages/contracts/catalog.ts`; locked UCP catalog schemas; `packages/contracts/ucp/fixtures.ts`; `apps/api/ucp.ts` product/variant translation | Use supplied product `id`, `title`, `description.plain`, `price_range`, `media`, and variant `id`, `sku`, `title`, `price`, `availability`. IDs are opaque; do not replace them with title/size strings. No invented options/specifications |
| Retailer/freshness | Trusted single-retailer configuration; MCP catalog has observed/expiry/freshness fields; current UCP catalog suppresses stale commercial rows but omits those timestamps | Inject retailer label and an explicit provenance label from the controller. Missing timestamps remain absent. Snapshot availability is not reserved inventory |
| Cart | Locked cart/discount response and internal retailer cart | Render returned `id`, `line_items`, `currency`, `totals`, `discounts`, `messages`; backend computes money. Do not derive a new authoritative total in UI |
| Cart/review revision | Retailer integer revision inside common core; UCP translator loads it before dispatch | Current UCP wire response exposes no retailer revision. Planned controller supplies an opaque state token bound to its last validated result and refreshes before mutation. It is a local UI/controller contract, not a fabricated UCP `revision` field or substitute for retailer fencing |
| Voucher | Current discount codes/applied entries plus warning messages; mock SAVE10 | Render applied/rejected backend feedback and exact returned totals. Richer rejection reason/rules require a core contract change; no promotion engine |
| Checkout | Locked checkout/discount schema; `requires_escalation`/`completed`/`canceled`, messages, expiry, continuation, minimal order | Existing action is handoff/status, with no payment. Native fulfillment/payment/review is M4 and cannot be assumed by a cart component |
| Session/ownership | Guest owner/proof, browser HttpOnly cookie + CSRF, MCP explicit private `shoppingSession` | Server controls authorization. UI receives only allowed resource state and required anti-CSRF/action context. No raw proof in props, HTML, model context, fixture, storage or Developer view; Apps private access awaits the M3a spike |
| Error/pending | AppError/protocol messages; common operation states; client pending journal | Distinguish transport/business rejection, missing input, confirmed success and unknown outcome. 2xx is not automatically an accepted mutation. Pending disables conflicting mutations and offers original-request recovery |

Original fixture identifiers are synthetic examples, not live IDs; real mutations must use IDs returned by the current catalog. Current wire IDs can be UUIDs even though independent upstream-valid fixtures use other opaque strings. Do not change executable UUID validation to make a fixture a live cart input.

## Initial product-presentation props and actions

Use a plain server-rendered view boundary, with no frontend framework migration:

```typescript
// Documentation only; the baseline has no exported ProductPresentation type yet.
type ProductPresentation = {
  retailerLabel: string;                  // trusted one-retailer configuration
  provenanceLabel: string;                // e.g. synthetic catalog snapshot
  product: ValidatedCatalogProduct;       // existing UCP product shape, no new wire model
  selectedVariantId?: string;             // must occur in product.variants
  selected: boolean;                     // local selection only
  imagePolicy: 'approved_fixture_or_fallback';
};
```

`ValidatedCatalogProduct` names the existing validated product object for this document; it is not an existing exported TypeScript symbol. The core owner supplies its narrow actual type from the validator/client boundary when integrating, rather than creating a competing commerce schema. Escape all text/attribute values. Resolve approved fixture image paths through the controller/image allowlist, otherwise render the existing bundled placeholder; an arbitrary remote URL is not automatically approved.

Presentation emits only `select_variant(productId, variantId)`, `toggle_selected(productId, selected)` and `request_add_selected([{variantId, quantity}])`. First-task tests exercise rendering/selection output; no cart dispatch or shopping proof is required. The controller validates quantities/current IDs and owns actual mutation after integration. A checkbox click has no retailer effect. Missing variants, unavailable variants, missing images and missing commercial data have explicit empty/fallback states. Never infer size/color facts by parsing titles. Since G2 (2026-10-13) the MCP catalog result carries explicit `options` (size/colour), `seller`, `delivery` and `productTitle` when the retailer supplies them; group offers by `productId`.

[Product example](fixtures/product-presentation.json) wraps the existing independent catalog product fixture with trusted mock labels and image policy. [Commerce example](fixtures/commerce-presentation.json) reuses the discounted-cart and handoff/completed fixtures. They are documentation-only, contain placeholder URLs, and are not imported by runtime code. The literal fixture expiry is historical; use it for an expired display state or an explicit test clock, not as proof of a currently valid checkout.

## Planned UI-to-controller operations

| Intent | Controller action and result | Integration condition |
|---|---|---|
| Search/detail | Existing validated UCP search/product; return normalized presentation props | Product renderer can start without changing wire schemas |
| Add/edit cart | Validate selected current IDs/quantity; create or replace current retailer cart through existing dispatcher; return confirmed cart + local state token | M1 result/reuse fixes, one session/controller; no direct retailer call |
| Apply/remove vouchers | Existing cart update with requested codes; return accepted/rejected feedback and revised confirmed cart | Serialize with cart edits; original request key retained |
| Begin hosted checkout | Existing conversion through journal/dispatcher; return handoff state/action and allowed continuation | Qualified reuse policy; no implied payment |
| Refresh/recover | Existing owned reads or replay/lookup of the original pending request | Pending new mutations remain blocked; never mint a new key to repair uncertainty |
| Native update/review/confirm | M4 finite fulfillment/payment contract and revision-bound explicit user confirmation | Not part of the initial assignment; model suggestions do not authorize purchase |

The proposed presentation-facing result is one of `confirmed`, `rejected`, `needs_input`, `pending`, or `expired`, carrying the validated resource/messages and allowed next actions. These are local UI labels, not new UCP status enums. `pending` carries a nonsecret recovery handle, never an unrestricted execute credential. A state token changes when confirmed lines/totals/status change and invalidates previous review. The core owner defines and tests executable actions/tokens immediately before integrating cart/chat; product rendering does not wait for native payment policy.

## MCP Apps seam

Current tools return text JSON only; no resource or structured-result implementation exists. M3a must establish `_meta.ui.resourceUri` → `ui://` HTML resource (`text/html;profile=mcp-app`), CSP, tool `outputSchema`/`structuredContent`, equivalent text fallback and permitted bridge calls with pinned dependencies. Use the same normalized product/cart presentation facts where useful; wire association/resource registration stays owned by the core developer in `apps/api/server.ts` and `mcp-commerce.ts`.

Neither tool visibility nor structured results is a secret boundary. Do not put ownership proofs in display props/model context or assume host iframe cookies. The successful test-host and intended-Claude session spike determines the authorized action transport; that critical seam is **unverified**, so full Apps cart work is not yet independent. Unsupported hosts receive useful tools/text/retailer links. Purchases remain outside Claude Apps.

## Contract acceptance before parallel integration

The core owner commits the chosen product props/type adapter and representative valid/missing/unavailable/malicious-text/fallback fixtures separately from central-controller integration. The new developer keeps presentation pure and verifies escaping, selection, variant identity, currency, fallback and empty states. Cart/session/Apps contracts are separately stabilized before assigning those components. Final acceptance observes real middleware/UCP or MCP tools/resources; fixture rendering cannot substitute for protocol traffic or host acceptance.
