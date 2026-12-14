# UI and controller contracts for parallel work

**Current boundary:** 2026-10-14. MCP Apps resources/display schemas are implemented. A2 adds the independent UCP chat/catalog view in `apps/demo-client/shopping-view.ts`, using validated UCP responses; locked wire schemas remain authoritative. The following historical planning examples are not competing wire types. Button-driven shared commerce remains A3. Native M4 fulfillment/payment references below are historical context and are excluded from this MVP.

## Implemented UCP chat/catalog view (A2)

`POST /chat` accepts only prompt/CSRF, derives the guest owner from its HttpOnly session, and invokes the server-side A1 turn. No client history, owner or model HTML is accepted. SQLite stores at most 40 transcript messages per guest; reads expire with that guest. Expired chat records are pruned separately, never deleting pending commercial requests. Trusted read history is reconstructed from saved validated results and revalidated by A1. Model configuration remains server-side and explicit; absent configuration leaves direct search/product/shopping/recovery usable.

`catalogGroups` projects only public presentation fields; each compact group shows supplied products and each detail offers exact known variant tuples. UCP uses native variant `options` (name/label) and `seller.name`; variant `metadata.showmeout` carries explicit category, sellerId, snapshotFresh/observedAt/commercialExpiresAt and optional delivery. Product title uses explicit productTitle or the supplied title, never suffix/option guessing. Delivery is an estimate separate from cart totals; missing data remains absent. The view validates the ShowMeOut extension and uses local category/colour illustrations or the bundled placeholder; remote media URLs are not loaded.

Selection emits `shopping:selection` with exact variantId/quantity locally and is labelled selected, not added. The direct-shopping link opens the existing product route. No A2 selection sends a commerce request. All catalog/transcript text is escaped, script is a same-origin external asset, and no ownership/provider/retailer credentials enter the DOM. A same-origin server-validated CSRF form value is permitted. Browser storage is unused.

## Reuse existing data

| Area | Existing source of truth | Presentation/controller agreement |
|---|---|---|
| Product/variant | `packages/contracts/catalog.ts`; locked UCP catalog schemas; `packages/contracts/ucp/fixtures.ts`; `apps/api/ucp.ts` product/variant translation | Use supplied product `id`, `title`, `description.plain`, `price_range`, `media`, and variant `id`, `sku`, `title`, `price`, `availability`. IDs are opaque; do not replace them with title/size strings. No invented options/specifications |
| Retailer/freshness | Trusted single-retailer configuration; MCP catalog has observed/expiry/freshness fields; current UCP catalog suppresses stale commercial rows and carries supplied timestamps in metadata.showmeout | Inject retailer label and an explicit provenance label from the controller. Missing timestamps remain absent. Snapshot availability is not reserved inventory |
| Cart | Locked cart/discount response and internal retailer cart | Render returned `id`, `line_items`, `currency`, `totals`, `discounts`, `messages`; backend computes money. Do not derive a new authoritative total in UI |
| Cart/review revision | Retailer integer revision inside common core; UCP translator loads it before dispatch | Current UCP wire response exposes no retailer revision. Planned controller supplies an opaque state token bound to its last validated result and refreshes before mutation. It is a local UI/controller contract, not a fabricated UCP `revision` field or substitute for retailer fencing |
| Voucher | Current discount codes/applied entries plus warning messages; mock SAVE10 | Render applied/rejected backend feedback and exact returned totals. Richer rejection reason/rules require a core contract change; no promotion engine |
| Checkout | Locked checkout/discount schema; `requires_escalation`/`completed`/`canceled`, messages, expiry, continuation, minimal order | Existing action is handoff/status, with no payment. Native fulfillment/payment/review is M4 and cannot be assumed by a cart component |
| Session/ownership | Guest owner/proof, browser HttpOnly cookie + CSRF, MCP explicit private `shoppingSession` | Server controls authorization. UI receives only allowed resource state and required anti-CSRF/action context. No raw proof in props, HTML, model context, fixture, storage or Developer view; MCP Apps uses its established private tool transport, never display props |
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

## A3 direct UCP shopping

The guest web page now sends explicit add/edit/remove/voucher/cancel/checkout actions to the shared demo-client controller. Selection alone emits a local event and says “selected”; a validated retailer response determines confirmed/rejected feedback. A rejected voucher may still leave a confirmed cart edit, so the view refreshes authoritative lines, totals and retailer messages. The model has read-only catalog tools and receives a fresh projection of the same owned cart before later turns. Guest proofs, buyer data and continuation URLs stay out of that projection.

`GET /ucp/active-cart` is a **ShowMeOut local extension**, not a standard UCP capability. It uses the same owner, guest lifetime, grant, platform, request-ID and admission checks as UCP commerce reads. It returns `{cart: null}` or `{cart: <locked-schema validated UCP cart>}`. The standard discovery/capability artifacts are unchanged. Guest create preparation and execution enforce one active cart through the existing shared shopping lock.

Owned cart/checkout reads and successful mutation responses carry a strong numeric HTTP `ETag`, such as `"3"`. Guest resource updates, cancellation, completion reads and cart-to-checkout conversion require the reviewed `If-Match`; missing/invalid/stale new requests fail with 428/400/412 before creating an intent. The browser submits its displayed revision, never a replacement body paired with a freshly fetched revision. Both SQLite journal and PostgreSQL UCP request identity retain the original precondition; original-key replay returns its original response and ETag even after later edits. Existing authenticated callers retain their previous optional-precondition behavior. Apply additive migration `006-ucp-revisions.sql` before running the updated API.

The browser disables mutations while a response is unknown, retains the original intent/key in tab session storage (public IDs, quantities, codes and CSRF only), and recovers through the existing journal. The server journal blocks new writes across tabs/restarts. Expired guest view caches are removed separately; uncertain request history is retained. Reconnection/backup restore discovers checkout IDs from retained responses and performs fresh owned reads. An unavailable read leaves a qualified last confirmed snapshot and disables changes.

Retailer handoff uses an owned checkout read, validates its HTTPS URL and redirects through `/shopping/handoff/:id`; the root HTML exposes only that local link. Opening or returning from handoff never confirms an order. Explicit retailer review followed by an authoritative status read is required. Completed order text always states that no payment was collected. The view provides refresh/back-to-shop, recovery, cancellation, empty-cart and expired-checkout states at 320px.

Hosted checkout links in both root and legacy views, and the legacy retailer-order link, open a new tab using `target="_blank" rel="noopener noreferrer"`. Visible wording announces that behavior and tells Windows keyboard users to close the retailer tab with Ctrl+W, then use the preserved shop's status refresh. The retailer tab has no opener or referrer; no custom return URL or token is added. Closing the tab alone still does not confirm an order. Since 2026-12-14 the root view keeps the cart in a right-hand drawer behind a cart button (badge: number of items; dot: an order waits or the cart needs attention). Its checkout card says that the page opens in a new tab and that the status updates by itself, with a "Check now" link; the Ctrl+W hint remains in the legacy view only. A quantity change in the drawer saves itself through the same revision-checked cart update.

## MCP Apps seam

Current MCP tools retain JSON text fallback and supply schema-validated structured display results. `apps/api/mcp-app.ts` registers the ui:// HTML resource, metadata/CSP and display builders; `mcp-app-view.ts` implements the host bridge. The independent UCP web view reuses presentation facts and local artwork, not that bridge or private session transport.

Neither tool visibility nor structured results is a secret boundary. Do not put ownership proofs in display props/model context or assume host iframe cookies. Existing Claude acceptance and local host evidence are recorded in CLAUDE_APPS_ACCEPTANCE.md; current real-host acceptance is separate from deterministic UCP tests. Unsupported hosts retain useful tools/text/retailer links. Purchases remain outside Claude Apps.

## Contract acceptance before parallel integration

The core owner commits the chosen product props/type adapter and representative valid/missing/unavailable/malicious-text/fallback fixtures separately from central-controller integration. The new developer keeps presentation pure and verifies escaping, selection, variant identity, currency, fallback and empty states. Cart/session/Apps contracts are separately stabilized before assigning those components. Final acceptance observes real middleware/UCP or MCP tools/resources; fixture rendering cannot substitute for protocol traffic or host acceptance.
