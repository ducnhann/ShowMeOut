# Protocol and channel research — 2026-10-03

> **Current scope revision 4.2:** Google-reference transfer and Google-specific wire compatibility are outside the delivery plan. Research below retains historical findings; they are not pending implementation requirements. MCP/MCP Apps uses retailer-hosted checkout/handoff; UCP supports hosted handoff or native sandbox checkout.

Verified on **2026-10-03** against official documentation, upstream source, and installed local packages. This is a planning reference, not a certification or a record of live Google/Shopify/Claude acceptance. No functional implementation was changed for this research.

## Conclusions for the revised plan

- Preserve public approved catalog access and guest shopping with private ownership proofs. Platform identification, buyer identity, and operator credentials are separate concerns.
- Describe the UCP web app as **“a simulation of Google UCP integration flows based on public documentation.”** Our application controls product discovery. Publishing `/.well-known/ucp` enables protocol discovery; it does not grant Google shopping admission.
- Keep two web journeys: a platform-local basket transferred once to a retailer cart, and a native checkout simulation whose UI belongs to our demo platform. Retailer services remain authoritative for commerce rules and orders.
- Treat Google Cart API support as **CreateCart and one-way transfer only**. UCP-defined and Shopify-supported cart update/cancel operations are a broader, separately labeled capability set.
- Keep the pinned UCP `2026-08-25` demo contract. A Google adapter requires explicit version negotiation and payload comparison with the Google-supported version; changing a date string does not establish compatibility.
- MCP Apps is an optional MCP presentation extension. It requires UI resources, tool metadata, structured payloads, a negotiated host bridge, and meaningful text/link fallback. It does not define the UCP web integration.
- Claude supports MCP Apps, but its help documentation explicitly excludes purchases through third-party interactive connectors. Plan shopping assistance and checkout handoff in Claude; final payment/order authorization stays on the retailer website or in the separate UCP sandbox simulation.

## Shopify reference model

The Agentic plan is intended for merchants using another commerce platform. It allows products to enter Shopify Catalog and AI channels while the merchant retains its existing storefront. Channel eligibility and product inclusion remain conditions; availability does not guarantee selection in an AI answer. This supports ShowMeOut's connect-once/adapters approach as a **reference**, without making Shopify a dependency. [Shopify Agentic plan](https://help.shopify.com/en/manual/intro-to-shopify/pricing-plans/plans-features/shopify-agentic-plan)

Current channel behavior differs: Shopify's help page describes ChatGPT as discovery/referral to the merchant's online checkout, while Google AI Mode/Gemini, Microsoft Copilot, and Meta may use Shopify-powered direct checkout when activated. Do not generalize “checkout inside every AI chat” from marketing pages. [Shopify agentic storefronts](https://help.shopify.com/en/manual/online-sales-channels/agentic-storefronts)

Agentic-plan onboarding includes business/identity verification, catalog data, store policies, and domain verification. External product URLs are required. Direct checkout starts disabled and needs its own payment/shipping/tax/order-management setup and channel activation. These are Shopify requirements, not requirements ShowMeOut should copy wholesale. [Agentic plan setup](https://help.shopify.com/en/manual/online-sales-channels/agentic-storefronts/agentic-plan-setup)

Shopify's Cart MCP documents UCP `2026-08-25`, anonymous cart requests, an agent profile in request metadata, `create_cart`, `get_cart`, full-replacement `update_cart`, and `cancel_cart`. It separates exploratory cart interactions from checkout, with stricter checkout rate limits. These demonstrate that public access can coexist with abuse controls; their traffic quotas and admission rules are Shopify-specific. [Shopify Cart MCP](https://shopify.dev/docs/agents/carts-and-checkout/cart-mcp)

**Official documentation conflict:** Shopify's authentication page grants anonymous agents catalog/cart/checkout build-and-edit access, while excluding `complete_checkout` and order tools. Its Checkout MCP page says every checkout request needs authentication or a signature; its cart page also says anonymous checkout is unavailable. Exact Shopify checkout-auth behavior is therefore **unverified** until reconciled or tested. This conflict does not undermine the consistently documented anonymous catalog/cart reference. [Auth and rate limiting](https://shopify.dev/docs/agents/profiles/auth-and-rate-limiting), [Checkout MCP](https://shopify.dev/docs/agents/carts-and-checkout/checkout-mcp)

## UCP standard versus this repository

The official latest release list identifies `v2026-08-25`, commit prefix `cd78fb3`. Its changes include capability versioning, payment/security changes, and structural refactoring. The local [manifest](../packages/contracts/ucp/manifest.json) pins that tag, full commit `cd78fb38e819de77d9b527d110476eccb876f1bd`, and protocol version `2026-08-25`. Do not infer complete conformance merely from preserved schemas. [Official UCP releases](https://github.com/Universal-Commerce-Protocol/ucp/releases/tag/v2026-08-25)

The standard distinguishes protocol discovery from authentication. Profiles advertise versioned services/capabilities; platforms supply a profile through `UCP-Agent`. Platform authentication can use API keys, OAuth, mTLS, or signatures. When authenticated, the principal must match the claimed profile. Business-to-platform webhooks require signatures. The specification's permissionless protocol onboarding does not override an AI channel's commercial approval process. [UCP overview, pinned version](https://ucp.dev/2026-08-25/specification/overview/)

UCP Cart defines create/read/update/cancel, estimated totals, and optional continuation/expiry. Updates replace cart contents. Negotiated `cart_id` conversion initializes checkout from the cart, ignores overlapping checkout fields, and reuses an existing incomplete checkout. These contracts are broader than Google's currently documented transfer-only consumer flow. [UCP Cart, pinned version](https://ucp.dev/2026-08-25/specification/shopping/cart/)

UCP Checkout defines a lifecycle including `incomplete`, `requires_escalation`, `ready_for_complete`, `complete_in_progress`, `completed`, and `canceled`. Escalation requires a continuation URL and a buyer-input/review message. Continuation URLs must use absolute HTTPS and preserve state. The platform must use a deterministic review/authorization UI. Accepted completion is recovered through bounded reads; if an identical completion must be retried, retain its original idempotency key. A completed checkout is immutable. The specification also requires retailer confirmation email; a synthetic demo that omits email must retain that conformance gap. [UCP Checkout, pinned version](https://ucp.dev/2026-08-25/specification/shopping/checkout/)

The local pinned [REST binding](../packages/contracts/ucp/artifacts/services/shopping/rest.openapi.json) contains cart create/get/put/cancel, checkout create/get/put/complete/cancel, catalog search/lookup/product, and order get. Shipping, payment-handler behavior, full order lifecycle, and all listed paths are not thereby implemented in ShowMeOut. Audit runtime declarations and tests separately.

UCP also has a distinct MCP transport binding: standard checkout tools include `create_checkout`, `get_checkout`, `update_checkout`, `complete_checkout`, and `cancel_checkout`; they require UCP metadata and return UCP data in `structuredContent`. ShowMeOut's custom `prepare_mutation`/`execute_mutation` commerce tools are an MCP integration to the shared core, not proof of implementing that UCP-over-MCP binding. MCP Apps presentation can enhance these custom tools without making them UCP transport tools. [UCP Checkout MCP binding](https://ucp.dev/2026-08-25/specification/shopping/checkout/mcp/)

## Google support and onboarding

Google expressly warns that not every UCP-defined feature is available on its surfaces. Its general guide permits guest checkout by default and optional account linking. Google shopping admission requires approval; API publication does not automatically make a retailer available in AI Mode/Gemini. [Google UCP overview](https://developers.google.com/merchant/ucp/guides/overview)

### Versions

Google's profile guide links implementation versions `2026-04-08` and `2026-01-23` and instructs integrators to inspect Google's advertised profile capabilities. Both the public standard profile and fetched `2026-04-08` profile currently advertise protocol/service/capability versions `2026-04-08`. The standard profile includes cart and catalog lookup; profile advertisement alone does not prove live consumer support for every operation or transport. [Google profile guide](https://developers.google.com/merchant/ucp/guides/overview/ucp-profile), [Google standard profile](https://ucp.goog/.well-known/ucp.json), [Google versioned profile](https://ucp.goog/.well-known/2026-04-08/ucp.json)

The attempted `https://ucp.goog/.well-known/2026-08-25/ucp.json` fetch was inaccessible through the research tool. That is **unverified**, not evidence that the endpoint returns a particular HTTP status or that Google will never support this version. Do not advertise our `2026-08-25` implementation as Google-compatible without a matching profile, payload tests, and program acceptance.

### Cart transfer journey

Google's Cart API starts with `2026-04-08`. Its current initial consumer release supports creation/transfer, with **no cart update, deletion, or bidirectional synchronization**. It is separate from the checkout/payment lifecycle. [Google Cart API overview](https://developers.google.com/merchant/ucp/guides/overview/cart-overview)

Google accumulates items on its platform. Only an explicit transfer action triggers one `POST /carts` containing the full basket. The merchant returns an initialized cart with a `continue_url` to its prepopulated cart or checkout. The demo should keep selected/local basket state distinct from the persisted retailer cart, and preserve retailer, variant identifiers, and quantities across transfer. Local basket edits do not imply remote cart updates. [Google Cart API implementation](https://developers.google.com/merchant/ucp/implementation/2026-04-08/cart-api)

### Native checkout journey

Google currently renders the buyer's checkout UI and calls retailer REST endpoints. It supports multiple distinct line items; quantity adjustments within Google surfaces remain described as forthcoming. The documented core endpoints create, update, and complete checkout. This is a distinct journey from returning a retailer continuation link. [Google native checkout overview](https://developers.google.com/merchant/ucp/guides/overview/native-checkout)

The documented API uses `POST /checkout-sessions`, `PUT /checkout-sessions/{id}`, and `POST /checkout-sessions/{id}/complete`, with get/cancel also documented. Shipping changes require recalculated taxes/options. Completion starts payment processing and returns the completed session/order after authoritative processing. The request carries provider-specific payment credentials and risk signals. A sandbox mock handler in our demo must be clearly labeled and cannot be described as a working Google Pay integration. [Google native REST implementation](https://developers.google.com/merchant/ucp/implementation/2026-04-08/native-checkout-api)

### Identity, discovery, and admission

Google's API authentication guide permits unauthenticated server calls and describes optional `X-API-Key` or OAuth Bearer authentication. This is **service authentication**, separate from optional buyer identity linking. Our private guest proof and bootstrap endpoint are demo mechanisms; official Google payloads do not establish that Google will call that bootstrap or send `X-Shopping-Session`. A future Google adapter must bridge ownership without requiring undocumented client behavior. [Google authentication](https://developers.google.com/merchant/ucp/guides/overview/authentication)

Product identifiers in Merchant Center must match API identifiers or use `merchant_item_id` mapping. Native checkout eligibility has feed configuration. Our catalog search endpoint and controlled discovery registry simulate a platform discovery layer; do not claim Google uses only UCP search to discover products. [Merchant Center preparation](https://developers.google.com/merchant/ucp/guides/overview/merchant-center)

Merchant Center's integration hub lets merchants select cart transfer, native checkout, or both. Profiles must match selected capabilities. Native checkout adds order-status validation and a program addendum. Google Support reviews completed validation before go-live. Cart-transfer-only has a narrower checklist than native checkout. The hub also offers optional get/update/cancel cart sandbox tests; these do **not** override the Cart API overview's explicit production support limitation. [Integration and approval flow](https://developers.google.com/merchant/ucp/guides/tools/merchant-center/integration)

The hub is documented as gradually rolling out for the United States, with Australia/Canada planned later. Actual account eligibility and market availability require operator confirmation. A local Vietnamese synthetic catalog is not proof of regional admission. [Integration hub scope](https://developers.google.com/merchant/ucp/guides/tools/merchant-center/overview)

## MCP Apps contract and compatibility

### Presentation contract

MCP Apps SEP-1865 is stable with specification date `2026-01-26`, extension identifier `io.modelcontextprotocol/ui`. A tool declares `_meta.ui.resourceUri` pointing at a `ui://` resource. `resources/read` supplies HTML5 with `text/html;profile=mcp-app`; resource metadata declares CSP/permissions. Hosts negotiate UI support and retain sandbox control. Tools must still return meaningful `content`. Visibility can distinguish model/app tools; it is not a substitute for server authorization. [Pinned MCP Apps specification](https://github.com/modelcontextprotocol/ext-apps/blob/v1.7.5/specification/2026-01-26/apps.mdx)

The host fetches the declared resource, renders its sandboxed iframe, and delivers tool input/results. The iframe communicates over JSON-RPC/postMessage; it does not access host cookies, DOM, or storage. Therefore a cart's access proof must be deliberately transferred through the supported, authorized channel, not assumed to exist in iframe cookies. [MCP Apps overview](https://apps.extensions.modelcontextprotocol.io/api/documents/overview.html)

Use `structuredContent` for a documented application result schema and `content` for readable results/fallback. Core MCP requires output-schema conformance when `outputSchema` is declared. Neither JSON structure nor a UI visibility label is an ownership/security boundary. Keep retailer/admin credentials and raw payment details out of results; treat host/model exposure according to the actual host rather than assuming structured data is private. [Core MCP tool results](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)

The SDK's `App` exposes `connect`, `ontoolresult`, `callServerTool`, `readServerResource`, `sendMessage`, `updateModelContext`, and `openLink`. `updateModelContext` supplies context for later model turns; `sendMessage` is a separate conversation action. `openLink` can be denied by the host and requires a fallback. Button mutations may directly call the same authorized server tools without an LLM turn. Reconcile confirmed cart/session state after every mutation. [App API](https://apps.extensions.modelcontextprotocol.io/api/classes/app.App.html)

### Installed SDK and package choice

Local `package.json` and installed package metadata both identify `@modelcontextprotocol/sdk` **1.30.0**, with lockfile Zod **4.6.5**. The installed `server/mcp.d.ts` exposes `registerTool` with `_meta`/`outputSchema` and `registerResource`; `types.js` preserves `extensions` and `CallToolResult.structuredContent`. The existing handlers in [server.ts](../apps/api/server.ts) and [mcp-commerce.ts](../apps/api/mcp-commerce.ts) return JSON-serialized text without UI association/resources/structured results. MCP Apps is currently missing, although the underlying SDK supports the required server primitives.

Official `@modelcontextprotocol/ext-apps` **1.7.5** declares peers SDK `^1.29.0` and Zod `^3.25.0 || ^4.0.0`, compatible with our installed versions by dependency contract. Compatibility has not been exercised in this repository. It is a concrete candidate for preserving the current MCP SDK while adding Apps. [ext-apps 1.7.5 package](https://github.com/modelcontextprotocol/ext-apps/blob/v1.7.5/package.json)

The current official latest ext-apps release is **2.0.3**. Version 2 moves to split MCP SDK 2 packages and Zod 4.2+, changing dependencies and TypeScript APIs while preserving the Apps wire protocol; upstream tests exercise both 1.x/2.x directions. Do not install an unpinned latest package and assume its server helpers are compatible with our SDK 1.30.0. Choose/pin 1.7.5 or explicitly plan and test the SDK migration as separate work. [Official ext-apps releases](https://github.com/modelcontextprotocol/ext-apps/releases), [2.x peer dependencies](https://github.com/modelcontextprotocol/ext-apps/blob/v2.0.3/package.json)

### Host acceptance boundary

The official MCP extension overview names Claude/Claude Desktop and several other hosts as supporting Apps; support is not universal. Capability negotiation and actual rendering are separate acceptance evidence. An SDK test that successfully calls tools cannot prove iframe rendering, state restoration, CSP, or link behavior in the target host. [MCP Apps host overview](https://modelcontextprotocol.io/extensions/apps/overview)

Claude's first-party help documents interactive connectors across its web/desktop/mobile/Cowork clients. It also explicitly states that purchases and financial transactions through third-party interactive connectors are unsupported. Keep the planned carousel, variants, selection controls, cart, vouchers, checkout link, and verified status; exclude promises of completing real purchases inside the Claude UI. Sandbox behavior should remain visibly synthetic and must not be mistaken for production purchase approval. [Claude interactive connectors](https://support.claude.com/en/articles/13454812-use-interactive-connectors-in-claude)

Claude remote connectors originate from Anthropic cloud, including use from Claude Desktop. They require a publicly reachable endpoint. Current Claude help permits custom connectors on Free through Enterprise, whereas an older MCP Apps tutorial says paid plans only. Use current first-party availability and verify the user's account/organization; local SDK or localhost tests do not certify remote connector access. [Claude remote connector guide](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp), [MCP build tutorial](https://modelcontextprotocol.io/extensions/apps/build)

## Contract/source register

All rows were checked on **2026-10-03**. Links above provide claim-specific attribution.

| Area | Verified version or boundary | Planning consequence |
| --- | --- | --- |
| Shopify Agentic plan / Storefronts | Current help and developer pages; channel-dependent behavior | Reference model only; no required Shopify migration/dependency |
| Shopify cart versus checkout authentication | Cart anonymous; checkout docs internally disagree | Mark exact Shopify checkout policy unverified |
| UCP upstream / repository pin | `2026-08-25`, `cd78fb38e819de77d9b527d110476eccb876f1bd` | Retain locked artifacts; runtime conformance needs separate evidence |
| Google public agent profile | `2026-04-08` | Add explicit adapter/version compatibility gate |
| Google Cart API | `2026-04-08`; create/one-way transfer | Local basket separate; no assumed update/delete/sync |
| Google native checkout | Public `2026-04-08` implementation, older `2026-01-23` links | Separate simulated platform UI and retailer commerce authority |
| Google admission | Merchant Center validation and Google review | Public endpoints do not imply discovery/approval |
| MCP Apps | SEP-1865, `2026-01-26`, optional extension | Resource/tool linkage, structured results, negotiated bridge, text fallback |
| Installed MCP SDK / Zod | `1.30.0` / `4.6.5` | Available primitives; no Apps implementation yet |
| ext-apps compatible candidate / latest | `1.7.5` / `2.0.3` | Pin compatible candidate or scope explicit SDK migration |
| Claude Apps | Interactive rendering documented; purchases unsupported | Shopping UI and retailer handoff, with host-specific acceptance |

## Verification limits and next actions

Research checked documentation and local interfaces, not live Google/Shopify requests or Claude rendering. The Google `2026-08-25` profile fetch was inaccessible. Merchant Center enrollment, exact production capabilities, Shopify's conflicting checkout-auth descriptions, and host/account-specific behavior remain external verification gates. No API/schema was inferred from inaccessible pages.

Before feature work, choose the demo's contract/version policy and MCP Apps package path. Then add conformance-focused tests for the adapter and run a supported test host plus Claude rendering checks. Google/Shopify admission and credentials are optional external tracks and must not block implementation of the synthetic retailer and controlled UCP simulation.

## Follow-up: immutable contract and planning boundaries — 2026-10-03

This follow-up preserves the research above and tightens its interpretation. Scope is planning/onboarding only: no functional edits, dependency installation, SDK integration spike, or rendering test was performed.

### Exact source evidence

The following files were fetched directly as bytes from the official repository at **`cd78fb38e819de77d9b527d110476eccb876f1bd`**. Computed Git blob SHA-1 values matched the repository tree API. SHA-256 values describe those fetched bytes, not a rendered website page. The research browser could not retrieve these commit pages, so direct HTTPS reads supplied the immutable evidence.

| Immutable upstream source | Git blob SHA-1 | SHA-256 |
| --- | --- | --- |
| [docs/specification/shopping/cart/index.md](https://github.com/Universal-Commerce-Protocol/ucp/blob/cd78fb38e819de77d9b527d110476eccb876f1bd/docs/specification/shopping/cart/index.md) | `a5c4427b513a215e1cb7c59b912f1227da273280` | `e32653dd44fa664d61d54385dd783a99afe4026fd4ff6777eddddad344b95380` |
| [docs/specification/shopping/checkout/index.md](https://github.com/Universal-Commerce-Protocol/ucp/blob/cd78fb38e819de77d9b527d110476eccb876f1bd/docs/specification/shopping/checkout/index.md) | `0aba1d4dd2733904a18c663d1bcb25d7eb69d39f` | `427288389a2a008a9922e03f122c8839d8449fe3e60fde154640e9e841083582` |
| [docs/specification/shopping/checkout/rest.md](https://github.com/Universal-Commerce-Protocol/ucp/blob/cd78fb38e819de77d9b527d110476eccb876f1bd/docs/specification/shopping/checkout/rest.md) | `1faa4e40f35ae5fa91ea931e50cbdef87df702ca` | `077c004ff402f5c8f238b211bd67d3a71b4d5368d11ac564b322d85fa6c85528` |

The normative conversion sentence is present at cart source lines 73–74:

> If an incomplete checkout already exists for the given `cart_id`, the business MUST return the existing checkout session rather than creating a new one.

[Immutable conversion requirement](https://github.com/Universal-Commerce-Protocol/ucp/blob/cd78fb38e819de77d9b527d110476eccb876f1bd/docs/specification/shopping/cart/index.md#L71-L75)

The word “incomplete” in that sentence is prose; the paragraph does not enumerate eligible statuses. Literal `status: incomplete` has a separate definition, and `ready_for_complete`, `requires_escalation`, and `complete_in_progress` have distinct meanings. Neither “only the literal incomplete status” nor “every unfinished status is automatically reusable” is explicitly established by that sentence. Record an interpretation and status-specific tests before implementing reuse. [Immutable status definitions](https://github.com/Universal-Commerce-Protocol/ucp/blob/cd78fb38e819de77d9b527d110476eccb876f1bd/docs/specification/shopping/checkout/index.md#L379-L406)

| Case | Verified constraint or explicit planning boundary |
| --- | --- |
| Expired/canceled cart | Get Cart returns `not_found`; do not revive it through a cached conversion. [Cart retrieval](https://github.com/Universal-Commerce-Protocol/ucp/blob/cd78fb38e819de77d9b527d110476eccb876f1bd/docs/specification/shopping/cart/index.md#L203-L206) |
| Invalid/expired/canceled checkout | Checkout uses `canceled`, and directs the platform to start a new session if needed. [Status definitions](https://github.com/Universal-Commerce-Protocol/ucp/blob/cd78fb38e819de77d9b527d110476eccb876f1bd/docs/specification/shopping/checkout/index.md#L402-L406) |
| Completed checkout | It represents an already placed order, outside the incomplete-conversion requirement. Recovery of that order and starting a further purchase are separate actions. [Status definitions](https://github.com/Universal-Commerce-Protocol/ucp/blob/cd78fb38e819de77d9b527d110476eccb876f1bd/docs/specification/shopping/checkout/index.md#L402-L406) |
| Foreign-owned cart/session | Our ownership checks must precede lookup/reuse. The conversion sentence grants no cross-owner access; this is ShowMeOut's security requirement. |
| Same idempotency key, changed body | REST requires `409 Conflict`; a conversion cache must not bypass that rule. [Immutable payload-matching contract](https://github.com/Universal-Commerce-Protocol/ucp/blob/cd78fb38e819de77d9b527d110476eccb876f1bd/docs/specification/shopping/checkout/rest.md#L1308-L1314) |
| Fresh key, overlapping checkout fields | Cart contents take precedence and overlapping payload fields are ignored. This is distinct from mismatched-body replay. [Conversion input contract](https://github.com/Universal-Commerce-Protocol/ucp/blob/cd78fb38e819de77d9b527d110476eccb876f1bd/docs/specification/shopping/cart/index.md#L55-L69) |
| Cart changed after conversion | The conversion paragraph does not define revision/snapshot reconciliation. Specify what remains authoritative and test it; do not promise unconditional stale-session reuse. |

### Current channel checks and corrections

All checks below were repeated on **2026-10-03**.

| Conclusion | Disposition |
| --- | --- |
| Google Cart API is create/one-way transfer only | **Confirmed.** Current overview, updated 2026-10-02, explicitly excludes update/delete/synchronization. Optional Merchant Center sandbox operations do not establish production support. [Cart overview](https://developers.google.com/merchant/ucp/guides/overview/cart-overview) |
| Google supports the repository's `2026-08-25` merely because it is latest upstream | **Overstated; remove that inference.** Current public Google profile still advertises core/services/capabilities `2026-04-08`; Google Pay handler version is separately `2026-01-23`. Live admission and an `2026-08-25` Google profile remain unverified. [Current Google profile](https://ucp.goog/.well-known/ucp.json) |
| ext-apps `1.7.5` can be pinned with local SDK `1.30.0` | **Dependency range confirmed; runtime unverified.** Its peers are SDK `^1.29.0`, Zod `^3.25.0 || ^4.0.0`, with Node `>=20`; local SDK/Zod satisfy those ranges. No package was installed or integration/rendering exercised. [Pinned package manifest](https://raw.githubusercontent.com/modelcontextprotocol/ext-apps/v1.7.5/package.json) |
| An MCP Apps UI can complete real purchases within Claude | **Unsupported by current host documentation.** Interactive connectors are supported, but third-party connector purchases remain excluded. Preserve retailer handoff and separate visibly synthetic checkout simulation. [Claude interactive connectors](https://support.claude.com/en/articles/13454812-use-interactive-connectors-in-claude) |
| A successful SDK/tool test proves Claude UI acceptance | **Unverified.** Target-host rendering, capability negotiation, CSP, result delivery, state restoration, and external links need separate acceptance evidence. |

### Scope decisions for the next plan

These are project planning decisions, not additional UCP requirements:

- **Payment and order states:** an intentionally supported no-payment or deferred-payment retailer order is not inherently a business bug. Keep `order placed` distinct from `paid`; never infer payment confirmation from an order identifier or browser redirect. Separately assess wire conformance: the pinned [checkout schema](../packages/contracts/ucp/artifacts/schemas/shopping/checkout.json) marks `payment` required for Complete Checkout. Its optionality on creation does not establish that every payment-free completion is compliant. A selected deferred/no-payment method needs an explicit contract and authority policy.
- **Simulation scope:** retain one pinned `2026-08-25` demo contract while simulating documented Google journeys. Exact live Google compatibility is a separate adapter/admission gate; the simulation does not require a second complete `2026-04-08` implementation.
- **Order/payment verification:** authoritative server/mock lookup and bounded polling can satisfy the synthetic MVP's status verification. Webhook work is optional for that MVP when lookup is adequate. This does not waive Google's native production onboarding, whose checklist expressly requires order-update webhooks. [Google production validation](https://developers.google.com/merchant/ucp/guides/tools/merchant-center/integration)
- **Next actions:** document reuse eligibility, expiry/ownership checks, mismatched-body replay, changed-cart reconciliation, and payment authority before implementation. Keep MCP package/runtime/host checks and Google commercial setup as separate gates; neither requires feature work during this planning revision.

Actions completed: immutable source discovery, byte/hash verification, normative sentence/status/idempotency comparison, and repeat channel/package/host checks. Remaining actions are planning decisions and later implementation/acceptance tests above; no user setup or approval is needed to finish this documentation revision.
