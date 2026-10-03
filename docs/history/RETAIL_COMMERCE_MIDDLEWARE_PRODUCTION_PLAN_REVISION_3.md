# ShowMeOut — Core Middleware and Two-Route Delivery Plan

**Revision:** 3  
**Date:** 2026-09-18  
**Market:** Vietnam  
**Status:** Revised candidate architecture; selected demo scope is defined, real-retailer production activation remains conditional on its contracts and validation.  
**Current objective:** A personally usable Claude MCP connector and an independent demo agent that actually uses UCP.  
**Supersedes:** Revision 2's broad discovery/attribution MVP and its deferral of all UCP implementation.

This document incorporates `SHOWMEOUT_PLAN_REVIEW_AND_AGENT_NOTES.md` and the user's latest scope decision. It is a planning artifact, not evidence of implemented software, tested conformance, retailer readiness, Google acceptance, or production approval.

## 1. Outcome and scope decision

Build one commerce middleware with two entry routes into the same catalog and retailer adapters:

1. **Claude route:** connect a remote MCP server in the user's own Claude account. Use the connector to search products, inspect variants, build a cart, apply a voucher, and obtain a retailer-hosted checkout link.
2. **UCP route:** build a separate demo shopping agent that discovers our business profile, negotiates supported capabilities, and makes real UCP HTTP requests. Its browser UI shows the shopping journey and the actual protocol exchange.

Both routes use the same normalized catalog, ownership checks, mutation execution service, and retailer backend. Neither adapter owns pricing, inventory, promotions, payment, or order truth.

The initial retailer is a **separate synthetic retailer service** with deliberately customized catalog fields, deterministic commerce rules, its own database/state, and a hosted checkout page. It stands in for an external retailer; its business rules must never migrate into the middleware. An actual retailer can replace this adapter after its contracts pass the live gates.

Google admission is independent of developing a UCP implementation. The demo proves interoperability with our selected UCP contract and client; it does not prove Gemini will accept the merchant or that Google's supported feature set matches the demo. Google's current guide still provides an onboarding/waitlist route. [Google UCP guide](https://developers.google.com/merchant/ucp/).

### 1.1 Current deliverables

- One bounded REST catalog source profile connected to the synthetic retailer.
- A finite saved mapping, preview, validation, quarantine, stable identifiers, and controlled catalog activation.
- Catalog search and product/variant detail, including Vietnamese test queries.
- Retailer-owned cart, voucher, checkout, and minimal resulting order status.
- Claude remote MCP connection and usage instructions.
- UCP business adapter, independent demo platform/client, and protocol inspection UI.
- Per-user ownership, safe mutation recovery, tenant/environment separation, and basic operational traces.
- An honest capability/status screen showing what is enabled, disabled, or blocked.

### 1.2 Explicitly deferred

Revenue dashboards, conversion attribution, browser tracking, provider performance reports, Merchant Center onboarding/feed automation, crawler optimization, TikTok Shop/Shopee connectors, rich mapping editors, AI mapping suggestions, cross-retailer shopping, native Google Pay, autonomous payment, and official Gemini deployment are **not initial acceptance requirements**.

Keep the useful future rules in Section 21. Do not create their tables, services, integrations, or screens preemptively.

## 2. Re-evaluation of the earlier plan and review

The previous architecture had a sound shared core, but the MVP was too broad for the immediate goal. Deferring all UCP work also confused an external distribution dependency with work we can build and demonstrate independently.

### 2.1 Required review items

| Review item | Decision | Revised sections | Contract that addresses the issue |
|---|---|---|---|
| R1: adapter deduplication cannot guarantee retailer effects | Accepted | 5, 9, 10, 14, 18–19 | Safe retry requires retailer-enforced durable idempotency or a unique operation reference with authoritative outcome lookup. Unknown outcomes block resubmission. MCP uses server-issued prepared operations and recovery tools. |
| R2: MCP cart/order ownership is undefined | Accepted | 8, 10–12, 18 | Resources bind to a verified per-user principal and active grant. Shared organization credentials do not enable shopper commerce. Browser handoff and order linkage are separately authorized. |
| R3: catalog ordering/deletion/rollback ambiguity | Accepted | 6–7, 17–18 | Source authority, comparable revisions, snapshot completeness, activation fences, quarantine policy, and commercial-field revalidation are explicit. Hashes/ETags are not chronology. |
| R4: gates conflict with capability-based onboarding | Accepted with a revised scope choice | 1, 3, 19–20 | Select one synthetic retailer and both routes for the first demo. A real retailer may activate only eligible capabilities. CSV, feeds, analytics, and production commitments do not block demo completion. |
| R5: internal freshness versus Google processing | Accepted; external publication deferred | 17, 21 | Internal stage timestamps and boundaries are explicit. Future feed fetch/processing/eligibility have separate states and diagnostics, with no external freshness guarantee. |

These items are addressed as design contracts, not claimed closed through implementation evidence. Section 18 states the tests needed to establish the guarantees when code exists.

### 2.2 Additional recommendations

| Recommendation | Decision |
|---|---|
| Reduce first-release breadth | Accepted. Our selected first release is both core protocol routes against one synthetic retailer, rather than a discovery/reporting product. |
| Avoid premature packages and reusable SDK | Accepted. Internal modules first; extract a reusable SDK after a second real adapter demonstrates shared requirements. |
| Make Redis and Turborepo conditional | Accepted. Neither is mandatory; durable jobs and deployed rate limits still need a concrete implementation. |
| Finite mapper, defer AI/editor | Accepted. Approved deterministic mappings remain core; AI suggestions and a visual editor move later. |
| Channel-specific validation | Accepted. Canonical-valid does not imply MCP/UCP schema validity or future Google listing eligibility. |
| Test RLS as deployed role | Accepted. Include pooled connections, workers, composite relationships, and tenant/token/hostname agreement. |
| Validate Vietnamese search | Accepted. Use a fixed relevance fixture covering accents, unaccented text, SKU/model IDs, brands, and mixed languages. |
| Validate economics | Accepted for a real pilot. Demo success is technical; commercial viability and operating-cost targets remain unproven. |
| Keep legal/hosting decisions conditional | Accepted. No region, retention policy, or payment integration is declared production-approved by this plan. |

The review's recommendation to defer native platform admission remains valid. We modify the earlier response to that uncertainty: **implement and exercise UCP now; defer Google-specific admission and production enablement**.

## 3. Capability sets and activation gates

Capability availability is evaluated by tenant, environment, channel, contract version, and backend. Persist `enabled`, `disabled`, or `blocked` plus a reason and evidence reference. A feature implemented against the mock retailer is not automatically eligible for a live retailer.

| Capability set | Purpose | Required | Not required |
|---|---|---|---|
| D: selected core demo | User's immediate deliverable | Synthetic retailer, one REST source, normalization, real Claude MCP connection, UCP demo agent, search/detail/cart/voucher/hosted checkout/status, safety and contract tests | Real merchant, Merchant Center, Gemini acceptance, real payment, analytics |
| L-read: live catalog only | Optional first real retailer | One tested source adapter, source authority/freshness policy, catalog tools, access controls | Cart/order APIs, checkout, revenue reporting, both CSV and REST |
| L-commerce: selected live commerce | Later controlled retailer pilot | L-read plus the enabled mutation's safe retry contract, per-user ownership, authoritative hosted checkout/status, live operational gates | Every future capability or acquisition channel |
| G: Google-connected UCP | Future distribution | Google access, supported program/version/market checks, merchant and payment requirements, provider-specific tests | Assumption that passing D implies admission |

D is the selected initial scope. Implement commerce against the synthetic service with durable safe-retry and ownership semantics. An L-read retailer must not be shown mock commerce under a live label.

For each claimed UCP capability, implement its mandatory operations and semantics in the locked contract. Do not remove a required endpoint merely to simplify the demo while advertising full capability support. If a prerequisite fails, mark that capability blocked and the relevant demo acceptance item incomplete.

## 4. Architecture and responsibilities

```mermaid
flowchart TB
    C["User's Claude account"] --> M["MCP adapter"]
    A["Demo agent and UCP client"] --> U["UCP HTTP adapter"]
    M --> Q["Catalog and commerce use cases"]
    U --> Q
    Q --> D["Canonical catalog"]
    Q --> R["Retailer adapter"]
    R --> B["Synthetic or live retailer backend"]
    B --> I["Ingestion and mapping"]
    I --> D
```

The demo agent calls the public UCP boundary over HTTP. It must not import middleware domain services, query the canonical database, or bypass the retailer adapter. The Claude route independently exercises the MCP boundary.

A modular monolith is sufficient:

- API: MCP, UCP, a small authenticated administration surface, and retailer status callbacks.
- Worker: durable catalog imports, reconciliations, operation recovery, and cleanup.
- Web: demo shopping agent, minimal import/capability screens, and redacted protocol trace.
- Synthetic retailer: independent HTTP service and hosted checkout; logically separate state/credentials even if deployed in the same development stack.
- PostgreSQL: tenant state, catalogs, resource mappings, operation records, inbox/outbox, and jobs.

Use TypeScript with strict schemas, a supported HTTP framework, and a web framework suited to the team. A small pnpm workspace is enough. Pin dependency versions when bootstrapping; add build orchestration, Redis, search infrastructure, or separate services only for a demonstrated need.

A database-backed durable job mechanism is acceptable for the first deployment if locking, retry, dead-letter handling, and restart recovery are tested. An in-memory queue is not durable. Shared rate limiting must work across deployed API instances.

## 5. Retailer authority and application contracts

### 5.1 Ownership of commercial truth

| Concern | Authority |
|---|---|
| Product facts and commercial source selection | Configured retailer sources, by entity/field |
| Current price, stock, voucher acceptance, totals | Retailer commerce backend |
| Cart and checkout state | Retailer backend |
| Customer login, delivery details, payment, final order placement | Retailer-hosted UI and its providers |
| Canonical read model, translation, routing, operation records | Middleware |
| Protocol rendering and user interaction | Claude or our demo agent |

A synchronous retailer response is authoritative **for the operation and revision it describes**. It must not overwrite a newer comparable retailer revision. Transport type or arrival time alone never establishes precedence.

Snapshot values are suitable for product browsing within their freshness limits. Mutations ask the retailer to revalidate current price, inventory, and promotion rules. On conflict, return the authoritative state and require the next appropriate user action.

### 5.2 Required adapter ports

These are internal interfaces, not claims about existing retailer endpoint names:

```ts
interface RetailerCatalogPort {
  readSnapshotPage(input: SnapshotPageRequest): Promise<SnapshotPage>;
  readCurrentItems(input: ItemLookupRequest): Promise<ItemSnapshots>;
}

interface RetailerCommercePort {
  capabilities(): Promise<RetailerCapabilityManifest>;
  createCart(cmd: CreateCart, ctx: MutationContext): Promise<Cart>;
  getCart(query: OwnedCartQuery): Promise<Cart>;
  replaceCart(cmd: ReplaceCart, ctx: MutationContext): Promise<Cart>;
  setVoucherCodes(cmd: SetVoucherCodes, ctx: MutationContext): Promise<Cart>;
  cancelCart(cmd: CancelCart, ctx: MutationContext): Promise<Cart>;
  createCheckout(cmd: CreateCheckout, ctx: MutationContext): Promise<Checkout>;
  getCheckout(query: OwnedCheckoutQuery): Promise<Checkout>;
  updateCheckout(cmd: UpdateCheckout, ctx: MutationContext): Promise<Checkout>;
  cancelCheckout(cmd: CancelCheckout, ctx: MutationContext): Promise<Checkout>;
  lookupOperation(query: OperationLookup): Promise<OperationOutcome>;
  getOrderStatus(query: OwnedOrderQuery): Promise<MinimalOrderStatus>;
}
```

The capability manifest declares support per method, safe-retry mode and retention, lookup semantics, revision/conflict behavior, maximum quantities, currencies, resource TTLs, and hosted-checkout/status bindings. Unsupported methods are explicit, never simulated inside a live middleware adapter.

A status callback or authenticated polling path must map checkout to order and return minimal state. Full merchant order ingestion, payment accounting, refund ledgers, and marketing attribution are deferred.

Native API order completion is not the user-facing MVP purchase path. UCP's complete endpoint must still obey the chosen contract: before required buyer review it returns the valid handoff/error outcome without placing an order; successful purchase occurs on retailer-hosted checkout. See Section 12.

### 5.3 Mutation context

Derive tenant, environment, principal, grant, and retailer credentials from trusted server configuration and validated authorization. Include internal operation ID, normalized request hash, target resource, deadline, contract version, and expected resource revision where supported.

Never take tenant identity, authoritative price, payment success, or principal identity from an LLM argument.

## 6. Canonical catalog and source consistency

### 6.1 Minimal model

Maintain products, sellable variants, media, typed attributes, snapshot offers/availability, provenance, and identity mappings.

| Field | Rule |
|---|---|
| Canonical product/variant ID | Immutable internal ID; stable retailer-scoped mapping |
| Retailer product/SKU ID | Non-recycled key; never derive identity from title |
| Title/description | Vietnamese Unicode; sanitized as data, not instructions |
| Brand/category/attributes | Nullable or required by the selected channel/vertical; no invented facts |
| Retailer URL and image URLs | Validated URLs; synthetic domain in demo, retailer domain in live mode |
| Price/currency | Integer minor units and ISO currency; VND values are dong, not multiplied by 100 |
| Availability | Normalized enum with original source value and observation time |
| Source authority | Source ID and the entity/field scope it owns |
| Source revision | Comparable monotonic version only when its scope/order semantics are documented |
| Source validator/hash | ETag or content hash for change detection; separate from revision |
| Observed/activated/expires timestamps | Separate stages, stored in UTC |
| Mapping/catalog version | Immutable provenance and replay inputs |
| Tombstone | Explicit deletion state retained to prevent accidental resurrection |

Preserve source timestamps, but use them for ordering only if the source contract establishes comparable clocks, precision, and tie behavior. An ETag is an opaque validator, not a sequence number. [HTTP validator semantics](https://www.rfc-editor.org/rfc/rfc9110.html#section-8.8.3).

### 6.2 Source authority policy

For D, the synthetic retailer REST source owns all imported catalog fields. No concurrent CSV authority is introduced.

For a later retailer with multiple sources, store an explicit authority map. Example: CSV may own descriptions, while REST owns price and availability. An import cannot overwrite fields outside its authority. Switching authority is an audited configuration change, with an activation barrier and resync.

Commercial mutation results are not blindly written into the whole catalog. Merge only fields the adapter is authorized to update and whose revisions can be compared; otherwise mark the item for fresh authoritative lookup.

### 6.3 Full snapshot versus delta

Every job declares `full_snapshot` or `delta`, source scope, authority version, start barrier, and expected completion evidence.

- Full snapshot: deletion by absence is permitted only after complete authoritative enumeration for that scope. Check traversal completion, stable snapshot/cursor semantics, page limits, and any source count/checksum.
- Delta: missing records imply nothing. Delete only through explicit authoritative tombstones.
- Failed or truncated traversal never performs a missing-item deletion sweep, even when the apparent deletion count is small.
- If a source cannot guarantee complete consistent enumeration, absence alone cannot establish deletion. Use explicit removals or a verified reconciliation method.

### 6.4 Ordering and activation

For monotonic sources, compare revisions only within their documented scope. Reject/quarantine conflicting data at the same revision. Older revisions cannot overwrite newer ones.

Every staging job records the active catalog generation and authority configuration version at start. Activation uses compare-and-set. If newer work has activated or an overlapping delta changed protected fields, rebuild/rebase against current state using valid revision comparisons; do not publish the stale staging snapshot as-is.

For sources without a trustworthy order:

1. Serialize ingestion and authoritative reconciliation for the affected source scope.
2. Treat notifications as invalidation signals and fetch current values instead of applying unordered payloads as newer.
3. Discard work that began before a later activation barrier; perform a new authoritative read.
4. State the source's consistency limitation. Local serialization cannot create a globally consistent snapshot from an eventually consistent provider.
5. Suppress commerce on uncertain/stale fields and revalidate at the retailer.

### 6.5 Quarantine and rollback

- New invalid SKU: quarantine; do not publish.
- Malformed replacement of an existing SKU: retain the last valid record with its original observation/expiry, flag the blocked update, and never treat the quarantined record as a deletion.
- Expired or untrustworthy commercial fields: suppress purchasability and unsupported offers until validated. An explicit newer deletion tombstone takes precedence over retained data.
- Pilot proposal: commercial snapshots expire after 15 minutes without successful refresh; descriptive content can remain visible with stale status for up to 24 hours. Tune with actual source volatility; these are internal policies, not provider promises.
- Keep immutable catalog/mapping versions, but rollback creates a new validated activation. Revalidate current prices, availability, authority changes, and tombstones before exposing an older version.
- A last-good snapshot cannot remain sellable indefinitely. Never resurrect deleted stock or old prices simply by restoring an import file.

A destructive-delta threshold is an extra review control; it is not proof that a snapshot is complete.

## 7. Ingestion and finite mapping

### 7.1 Initial supported REST profile

Define and document a narrow `retailer-rest-v1` profile for D:

- HTTPS JSON with bearer service credentials.
- Product pages with a documented items array and opaque next cursor.
- Stable snapshot identifier/revision across the traversal and explicit terminal completion.
- Stable product/SKU identifiers, explicit currency, and mapped stock values.
- Bounded page size, retries, request timeout, maximum payload, and total traversal limits.
- A current-item lookup for transaction-related freshness validation.

The synthetic retailer implements this profile but uses customized business fields such as `ma_san_pham`, `ma_bien_the`, `ten`, `gia_ban`, and `ton_kho`. Show the transformation into canonical fields.

Configuration-only onboarding is promised **only for the supported source profile**. Different authentication, pagination, joins, incremental semantics, or commerce operations may need tested adapter code.

### 7.2 Mapping scope

Start with field selection, trim, deterministic type conversion, finite enum lookup, explicitly approved constants, and decimal-to-minor-unit conversion. No arbitrary JavaScript, template evaluation, network access, or tenant-supplied executable transforms.

A saved mapping records version, source paths, transform parameters, validation, provenance, and approver. The initial UI can be a form/config editor with preview, not a drag-and-drop designer.

Workflow: read sample -> propose/edit mapping -> preview/diff -> validate/quarantine -> approve -> import -> activate under Section 6's fences.

Separate canonical validation from MCP and UCP output validation. Future Google feeds need their own conditional attributes, identifiers, and vertical rules. Never manufacture GTINs.

CSV support is a later source adapter, not a mandatory second connector for D. AI mapping assistance is also deferred; if added, suggestions must remain reviewable and execution deterministic.

### 7.3 Vietnamese search acceptance

Use PostgreSQL exact/normalized matching and text-search facilities initially, behind a search port. Preserve original display text; normalize only a separate search representation.

Before acceptance, run a fixed list of at least 20 annotated Vietnamese queries covering accents, unaccented spelling, SKU/model identifiers, brands, mixed English/Vietnamese text, and variant filters. Define expected candidates/top results per query. Do not assume an English stemming configuration provides Vietnamese relevance.

## 8. Principal, resource ownership, and browser handoff

### 8.1 Selected ownership model

Use a managed authorization provider supplying a **per-user delegated connector principal**. Identify it by:

```text
(tenant_id, environment, issuer, subject)
```

Bind resource permissions additionally to the authorized client/grant and its revocation generation. Store a minimal authorization reference, not a middleware shopper profile or password database. Retailer customer identity, addresses, and payment remain with the retailer.

For D, the user's Claude connector and the demo site's separately registered client authenticate through the same managed provider. Their grants are independent; knowing the same subject does not automatically share resources between clients. Initial resources remain scoped to the creating client/grant unless an explicit authorization transfer is implemented.

Configure a verified subject mapping for the controlled clients used in browser handoff. If the provider issues pairwise subjects, use its documented identity-binding mechanism or keep handoff blocked; never join users by matching email strings. This mapping verifies the shopper for handoff and does not itself transfer client resource permissions.

If the connector only supplies a shared organization/service identity, catalog reads may work but shopper mutations/private status are disabled. A later retailer-issued guest authorization design can be added explicitly; no fabricated user ID is allowed.

### 8.2 Resource binding

On successful cart/checkout creation, record canonical handle, retailer ID, principal key, client/grant, tenant/environment, expiry, and creation operation.

Read/write authorization checks all of these on every request. A resource ID, MCP session ID, trace ID, journey ID, or attribution reference grants no permission. Merchant administration tokens are not shopper tokens.

An order mapping is created only from an authenticated retailer response/event proving that an already owned checkout produced that order. MCP exposes minimal status for this mapping. Arbitrary historical-order lookup is unavailable.

### 8.3 Lifecycle policy

| Situation | Selected behavior |
|---|---|
| Token refresh under the same active grant | Existing unexpired owned resources remain accessible |
| MCP transport reconnect with the same principal/grant | Access resumes after full token validation; transport session identity is irrelevant |
| Different user or issuer | Deny, even if they know the resource ID |
| Different client/grant | No automatic resource access; explicit transfer is out of initial scope |
| Grant revoked | Invalidate access and pending unsent operations; already committed retailer effects are not undone |
| New consent after revocation | New grant; no automatic recovery of old private resources |
| Resource TTL expires | Deny middleware access and return an expiry result; do not silently recreate the cart |
| Shared organizational credential | Catalog-only; shopper commerce disabled |
| Copied tracking/reference URL | No private access |
| Browser tries to access another principal's checkout | Deny or require the retailer's explicit authorization flow |

D defaults: cart TTL 24 hours, hosted checkout TTL 30 minutes, minimal order-status access 7 days. Actual backend TTL always bounds these values; authorize exceptions explicitly. Retry/operation-record retention is separate and may need to outlive resource access.

### 8.4 Hosted checkout handoff

The retailer returns the checkout URL. The middleware validates the allowed destination and maps the checkout but does not collect payment or delivery data.

In the synthetic retailer, handoff requires the original per-user identity and a short-lived, single-use retailer-issued continuation reference, redeemed into a retailer-domain HttpOnly session. No credentials are put into trace output; callbacks and continuation references are different objects.

For live commerce, the retailer must document its authenticated/guest continuation model, expiry, replay behavior, and checkout-to-order linkage. Do not claim our tracking IDs protect a bearer checkout URL. An unsafe or unverified live handoff blocks that capability.

OAuth/MCP compliance is necessary but does not supply this application's ownership policy. [MCP authorization](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization).

## 9. Mutation execution, idempotency, and uncertain outcomes

### 9.1 Retailer guarantee required for retry

An enabled live mutation must declare one of:

| Mode | Required retailer behavior | Middleware policy |
|---|---|---|
| Durable idempotency | Same scoped key/payload has one durable effect throughout a documented retry window | Replay the same operation only within that window; reconcile result |
| Unique external operation reference | Retailer enforces uniqueness transactionally and exposes reliable outcome lookup | Reuse the same reference; never submit a new one to recover uncertainty |
| No sufficient guarantee | Neither contract exists, or it is unverified | No automatic retry; record unknown outcome and block unsafe capability in the selected live scope |

Lookup alone is not sufficient if a previous request can commit after a not-found response. A middleware lock, local deduplication row, or identical payload cannot repair that retailer-side gap.

D's synthetic retailer must implement durable uniqueness atomically with the business effect and retain outcome lookup through the agreed operation retention window. A crash after retailer commit but before middleware persistence must be recoverable from retailer truth. Cart-to-checkout conversion must also enforce the selected single-active-checkout rule within the retailer transaction, including calls carrying different transport keys.

### 9.2 Operation record and states

Key operation records by tenant, environment, authorized principal/client context, operation type, target resource scope, and operation ID. Persist normalized request hash, immutable input, backend guarantee mode, retailer reference, timestamps, validity/retry expiry, outcome, and last recovery attempt.

```mermaid
stateDiagram-v2
    [*] --> prepared
    prepared --> executing
    prepared --> expired
    executing --> succeeded
    executing --> failed_confirmed
    executing --> unknown_outcome
    unknown_outcome --> succeeded: Authoritative reconciliation
    unknown_outcome --> failed_confirmed: Definitive non-commit
```

Persist intent before any external mutation. Same key with different normalized input fails. Concurrent submissions for the same operation converge on one execution/outcome. Local leases must be fenced, but retailer guarantees still protect effects across crashes.

A timeout after dispatch means `unknown_outcome`, not ordinary failure. Show “outcome being checked” and prohibit blind retries/new operations for that affected intent/resource.

Do not transition unknown to failed merely because time elapsed or one lookup returned not found. Require definitive backend evidence that the original cannot later commit; otherwise keep blocked/operator resolution.

After grant revocation, recovery may read authoritative outcome and update internal records, but it must not redispatch a mutation that could create a previously uncommitted effect. Administrative investigation does not silently restore shopper consent.

Retain D operation outcomes for at least 7 days, with a maximum automatic retry window of 24 hours and bounded retries inside the caller deadline. A live adapter uses the shorter of its configured window and the retailer's durable guarantee. Expired keys are never resubmitted as if new.

### 9.3 MCP retry recovery

Do not trust a model to recreate the same `operation_id` after a lost response.

Use two stages:

1. `prepare_mutation` validates and persists immutable intent, then returns a server-issued `operation_id` and a summary. It performs no retailer mutation.
2. `execute_mutation(operation_id)` executes that stored intent. It accepts no replacement commercial payload.

Provide `get_operation` and `list_recent_operations` so the connector can recover a lost identifier/result. Tool instructions require checking these before preparing another attempt.

Recovery tools expose only currently authorized execution status. Replaying a cached result must recheck grant and resource expiry and redact inaccessible resource details. Longer internal operation retention does not extend shopper resource access.

For D, allow one active cart per principal/client and one unresolved mutation per affected resource; cart creation uses a principal-scoped preparation slot. Repeated preparation of the same pending intent returns its existing record; changed intent conflicts until the pending operation is resolved/cancelled before dispatch. This is a bounded workflow rule, not permanent deduplication by basket contents.

A completed checkout closes the shopping lifecycle. A subsequent intentional identical purchase starts a new lifecycle and operation; do not suppress it merely because the basket matches. Cart-to-checkout reuse also follows the retailer and pinned UCP semantics.

For cart/voucher edits, use absolute desired state where appropriate and retailer revision preconditions when available. Locking only inside our middleware cannot prevent unrelated retailer-side writers; live conflict semantics must be documented and validated.

### 9.4 UCP retry recovery

The demo UCP client persists the original request and its idempotency key before sending. Retry/recovery logic is deterministic client code, not generated afresh by an LLM.

The UCP adapter translates the wire operation/key into the same operation record and execution service. It never accepts MCP-only preparation fields as unofficial UCP payload fields. Read-based recovery uses the standard UCP resource when known; internal diagnostic tools may show operation records but are not presented as standard UCP endpoints.

For any ambiguous write, obey the selected binding's error/retry semantics and the stricter retailer guarantee. “Zero duplicate effects” is an acceptance claim only for an enabled operation whose backend contract and failure tests support it.

## 10. Route A — personally usable Claude MCP connector

### 10.1 Interface choice

Expose a remote MCP server at a tenant/environment-specific HTTPS endpoint, such as `https://demo-merchant.example/mcp`. Use the official SDK and a pinned protocol/SDK combination validated with the user's Claude client.

MCP and UCP are not mutually exclusive standards: UCP also defines MCP bindings. For this release, choose **application-specific MCP tools for Claude** and a **UCP REST adapter for the independent demo**. This keeps the personally usable connector small and allows our explicit operation-recovery tools. Both share domain services and mappings; neither calls through the other adapter. Adding a UCP-over-MCP binding is unnecessary for the selected scope.

### 10.2 Tool contract

| Tool | Purpose | Guard |
|---|---|---|
| `search_products` | Query/filter/cursor; return bounded product summaries | Public or scoped catalog read; no raw source payload |
| `get_product` | Product/variant facts, snapshot freshness, merchant URL | Catalog read |
| `get_cart` | Current retailer cart and totals | Owned resource and active grant |
| `prepare_mutation` | Prepare a discriminated operation: create/replace/cancel cart, set voucher codes, create/update/cancel checkout | Per-operation scope, schema, ownership, capability, and pending-operation checks |
| `execute_mutation` | Execute only the stored operation ID | Same owner/grant, unexpired intent, safe-retry contract |
| `get_operation` / `list_recent_operations` | Recover uncertain or lost tool responses | Principal/client-scoped; no other users' intents |
| `get_checkout` | Retailer state, permitted continuation link, minimal resulting order reference | Owned checkout |
| `get_order_status` | Minimal status of an order derived from an owned checkout | Valid authenticated checkout-to-order mapping |

The mutation schema is a finite discriminated union. It cannot contain an arbitrary URL, SQL, JavaScript, backend method name, or free-form command to execute.

Search/detail tools expose observations, not promises of present stock. Voucher submission sends codes to the retailer; the middleware never calculates eligibility or savings. Tool descriptions must explain user-visible mutations and recovery steps. Read-only annotations do not replace authorization.

### 10.3 Claude connection acceptance

Provide a setup guide with the deployed MCP URL, supported authorization flow, scopes, and a short Vietnamese sample conversation.

Validate in the actual Claude account:

1. Connect and authenticate.
2. Search and inspect a known variant.
3. Prepare/execute a cart mutation and retrieve retailer totals.
4. Apply a valid and invalid voucher.
5. Obtain and open the hosted checkout link.
6. Complete the synthetic retailer flow and read minimal status.
7. Reconnect and verify the documented ownership/recovery behavior.

Claude requires users to connect/enable custom remote services. This is a usable connector for the user, not automatic catalog distribution to every Claude user. [Claude custom connectors](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp).

## 11. Route B — real UCP interface and independent demo client

### 11.1 Contract baseline and locking

Use the official dated **2026-08-25 UCP documentation as the design reference**. Before implementing wire handlers, resolve the actual published schemas and transport artifacts for the selected capability set; archive them with immutable upstream identifiers/content hashes.

Record in `contracts/ucp/manifest.json`:

- source repository/release and immutable commit when available;
- protocol version, each capability/extension version, and dependency relationships;
- schema and transport artifact paths, hashes, and license/provenance;
- supported authentication mode;
- request/response and state-transition fixtures;
- differences from Google's separately documented integration profile.

Do not assume all components share the same version, import mutable `latest` at runtime, or mix fields from different snapshots. A dated documentation URL is a reference, not proof of an immutable implementation artifact. Unresolvable or incompatible artifacts block the affected capability until the lock is corrected.

The Google implementation guide currently also has a dated 2026-04-08 route. Treat that as a separate compatibility target; our selected demo profile is not automatically Google's accepted profile. [UCP design reference](https://ucp.dev/2026-08-25/specification/overview/), [Google dated implementation guide](https://developers.google.com/merchant/ucp/implementation/2026-04-08/native-checkout-api).

### 11.2 Discovery, negotiation, and identity

Publish the business profile at `/.well-known/ucp`; the demo client starts from its configured URL and discovers supported services. The demo platform publishes its own profile and sends the standard `UCP-Agent` identity/negotiation information.

Use the locked discovery/negotiation rules and advertise only implemented, tenant-enabled capabilities. The UI displays both offered and negotiated capabilities.

For D's generic synthetic catalog reads, publish a public, bounded UCP API with no shopper login. The configured platform profile URL supports negotiation but does not authenticate callers. Before enabling private cart, checkout, or account-specific data, add registered platform credentials and per-user ownership where required; reject token/profile/tenant mismatches then. This supersedes the earlier catalog-read OAuth deployment choice.

Profile fetches are HTTPS, size/time bounded, and allowlisted for D. Reject redirects and private/metadata-network destinations; validate referenced endpoints. Keep demo credentials in the client backend, not browser JavaScript.

Discovery here means an agent retrieves the configured merchant's protocol profile. It does not mean the demo recreates Gemini's web-wide product search/ranking.

### 11.3 Capability scope and endpoints

The following method/path inventory is grounded in the inspected REST bindings. Paths are relative to the service endpoint in the selected profile; the archived contract remains authoritative.

| Function | UCP binding target |
|---|---|
| Product search | `POST /catalog/search` |
| Product lookup/detail | `POST /catalog/lookup`, `POST /catalog/product` as supported by the locked lookup contract |
| Cart create/read/replace/cancel | `POST /carts`; `GET /carts/{id}`; `PUT /carts/{id}`; `POST /carts/{id}/cancel` |
| Checkout create/read/update | `POST /checkout-sessions`; `GET /checkout-sessions/{id}`; `PUT /checkout-sessions/{id}` |
| Checkout complete/cancel | `POST /checkout-sessions/{id}/complete`; `POST /checkout-sessions/{id}/cancel` |
| Voucher codes | Discount extension on negotiated cart/checkout operations; no invented standard `/voucher` endpoint |

Sources: [Catalog REST](https://ucp.dev/specification/shopping/catalog/rest/), [Cart REST](https://ucp.dev/specification/shopping/cart/rest/), [Checkout REST](https://ucp.dev/specification/shopping/checkout/rest/), [Discount extension](https://ucp.dev/specification/shopping/extensions/discount/).

Use the actual capability IDs/dependencies from the lock, including catalog search/lookup, cart, checkout, and the discount extension. A generic internal “catalog enabled” flag is not a valid substitute for the advertised capability declarations.

The catalog adapter converts canonical IDs and fields into the UCP catalog representation. The cart adapter delegates storage and calculations to the retailer. Cart-to-checkout conversion must preserve the pinned contract's reuse/linkage semantics; a fresh client retry must not create conflicting active checkouts for one cart. [Cart behavior](https://ucp.dev/specification/shopping/cart/).

Do not claim the separate full UCP Order capability merely because our MCP server can read a minimal status. Initial UCP purchase outcome is visible through the checkout representation and retailer continuation/order information required by the selected checkout contract. Add the Order capability only if its complete required contract is implemented.

### 11.4 Validation and errors

Validate requests and responses using the negotiated, composed schema, including extensions. Test unsupported versions, unsupported capabilities, invalid payloads, invalid auth, and malformed profiles.

Internal errors such as `unknown_outcome`, `ownership_denied`, or `stale_catalog` must map through the selected UCP transport and message rules. Do not insert invented status fields or private enums into standard schema locations. The demo's trace view can display the internal classification separately.

Implement mandatory operations even when the selected retailer workflow requires a buyer handoff. A standards-valid escalation response is different from an unimplemented handler returning generic success.

### 11.5 What passing this route establishes

Passing proves that our business adapter and independent client can exchange the locked UCP messages and exercise the selected retailer-backed workflow. Independent schema fixtures and failure tests help catch errors that two cooperating custom implementations might otherwise share.

It does not establish official certification, support for every UCP capability, Google program acceptance, Google Pay compatibility, live inventory distribution, or consumer traffic.

## 12. Checkout, payment, and minimal order outcome

### 12.1 Selected flow

1. The shopper searches and selects a variant.
2. The retailer creates/updates a cart and validates voucher codes.
3. On checkout intent, the middleware asks the retailer to create or recover the owned checkout.
4. The retailer revalidates commercial data and returns state, totals, expiry, and a hosted continuation URL.
5. The MCP tool returns that link. The UCP adapter returns the appropriate checkout representation requiring buyer handoff.
6. The shopper reviews and confirms on the retailer page.
7. An authenticated retailer callback or poll updates the mapped checkout/order status.
8. Claude or the demo client retrieves the minimal outcome.

The synthetic checkout contains clearly labeled simulated payment controls; no real funds or payment credentials are used. Live mode relies on the retailer's existing PSP and identity arrangements.

### 12.2 UCP handoff contract

Use the selected checkout state/message semantics, including `requires_escalation` and `continue_url` when buyer review/input requires retailer UI. Validate required containers, links, payment configuration fields, and terminal order representation against the lock.

Do not invent a Google Pay handler, manufacture a payment token, or omit schema-required fields to make a screenshot work. Advertise only payment handlers actually supported. The contract spike must prove a valid hosted-handoff configuration before the checkout capability is advertised.

The complete endpoint must handle valid and invalid calls according to the locked contract. Before retailer buyer confirmation it must not place an order; return the supported buyer-review/escalation or validation outcome. It must never report “completed” solely because the agent requested completion.

After actual synthetic/live retailer order placement, map the retailer's checkout state and resulting order reference faithfully. Do not implement an independent middleware order-creation engine. [UCP checkout and continuation](https://ucp.dev/specification/shopping/checkout/).

### 12.3 Status truth

Order placement and payment are different states. A COD order may be accepted while money remains uncollected. Report the retailer's minimal order/payment states accurately; neither a success return URL nor an agent statement proves payment.

Core callbacks require signature/replay checks, stable event IDs, source revision semantics, and the checkout-to-order binding. Polling can substitute where authenticated outcome lookup is adequate. Only relevant owned checkouts/orders are synchronized; full-store finance ingestion is deferred.

The synthetic retailer owns confirmation/receipt behavior required by its checkout contract. No actual customer emails or external messages are necessary in the demo; use an inspectable test outbox.

## 13. Demo website and synthetic retailer

### 13.1 Demo agent design

The site is a real **UCP client with a mock or optional model-driven planner**:

- Deterministic scripted prompts/actions make the demonstration reproducible without any model vendor dependency.
- An optional language model can select allowed intents, but a deterministic controller validates them and executes UCP requests.
- The planner cannot calculate final totals, claim payment success, or bypass the protocol.
- Connecting a model API is not the same as integrating with Gemini's consumer shopping surface.

Keep the UCP client in a separate module/process boundary with HTTP access to the middleware and no domain/DB imports. A local all-in-one deployment may share infrastructure but must preserve this network boundary.

### 13.2 Screens

1. **Source and mapping:** retailer JSON beside canonical data; mapping version, validation/quarantine, activation state.
2. **Shopping conversation:** Vietnamese-first messages, product cards, details, cart, voucher, and checkout handoff.
3. **Protocol inspector:** business/platform profiles, negotiated capabilities, HTTP method/path, sanitized headers/body, UCP result, retailer call/outcome, duration, and correlation ID.
4. **Capability/connection status:** Claude setup instructions, selected backend, enabled/blocked capabilities, contract versions, and reason codes.
5. **Synthetic retailer checkout:** separate retailer context with simulated purchase confirmation and minimal result.

An optional MCP trace viewer can help demonstrate the Claude route. A web-based MCP imitation does not replace the acceptance test in the user's actual Claude account.

No revenue chart, acquisition dashboard, real Google logo implying partnership, or fabricated platform exposure is needed.

### 13.3 Representative catalog and scenarios

Use a small documented catalog, for example 30 products/60 variants in one agreed vertical, Vietnamese text, VND amounts, images with valid usage rights, and stable source IDs. Avoid regulated goods in the synthetic sample.

Show:

- Successful search -> variant -> cart -> voucher -> hosted checkout -> status.
- Unknown SKU and invalid quantity.
- Price changed since product display.
- Out-of-stock at cart update or checkout.
- Invalid/expired voucher with retailer explanation.
- Retailer timeout before dispatch versus commit-with-response-lost.
- Middleware restart during a write.
- Revoked grant/another user requesting a cart.
- Invalid or incomplete catalog import.
- Unsupported UCP version/capability.

Label the backend as synthetic and the agent as a demo. Actual UCP HTTP exchange is real; products, retailer, and payment effects are simulated.

### 13.4 Synthetic backend requirements

Its own persistence must implement stable IDs, monotonic resource/catalog revisions, full snapshot completion, explicit tombstones, atomic idempotency/outcome lookup, scoped checkout continuation, and authenticated callbacks.

Fault injection belongs in the synthetic retailer/test environment. Production adapters must not expose failure toggles or hidden shortcuts.

The middleware should continue operating when the mock adapter is replaced by a tested live adapter; no UI or channel code may depend on mock-specific pricing logic.

## 14. Error handling and operational outcomes

| Condition | Middleware action | User/client result |
|---|---|---|
| Invalid source item | Quarantine; preserve eligible prior record under expiry policy | Import issue with field/provenance |
| Incomplete snapshot | No absence-based deletion or activation claiming completeness | Import incomplete |
| Unsupported capability | No retailer call | Explicit disabled/unsupported result |
| Ownership or grant failure | No private lookup/effect | Authorization failure without resource enumeration |
| Retailer price/stock change | Preserve authoritative result and revision | Changed/unavailable item; user can revise intent |
| Before-dispatch failure | Persist definitive no-dispatch evidence | Retry only under operation policy |
| Timeout after dispatch | Mark unknown and recover same intent | Pending/uncertain outcome, never blind success or new-key retry |
| Confirmed business rejection | Record terminal rejected outcome | Retailer explanation, no invented totals |
| Key reused with different payload | Reject | Conflict |
| Key or resource expired | Do not recreate automatically | Expired; new explicit lifecycle if appropriate |
| Callback duplicate | Deduplicate entity/event revision | No duplicate state change |
| Callback out of order | Compare documented source revision | Older observation cannot regress newer state |

Centralize retry classification, deadlines, retailer circuit breakers, and bounded concurrency. Translate this internal model separately to MCP tools and UCP wire contracts. A generic “retryable error” must not erase the difference between no dispatch and uncertain commitment.

## 15. Minimal persistence and code boundaries

### 15.1 Initial persistent concerns

Use migrations for only the concerns actually shipped:

- tenant/environment/configuration and capability states;
- principal/grant references and revocation generations;
- retailer credentials by secret reference;
- mapping versions, approvals, import jobs, quarantine, and source provenance;
- canonical products/variants/offers, catalog generations, identities, and tombstones;
- owned cart/checkout/order resource mappings;
- prepared operations, idempotency outcomes, and reconciliation state;
- authenticated event inbox, transactional outbox, durable jobs, audit, and kill switches.

Logical concerns need not each become a separate SQL schema/table/package. No analytics tables, warehouse, provider-report jobs, or generalized payment ledger are required for D.

Use unique/composite keys and foreign keys that include tenant/environment where appropriate, rather than relying exclusively on developer filtering.

### 15.2 Suggested repository shape

```text
apps/
  api/                 # MCP and UCP adapters; application modules
  worker/              # imports, durable recovery, cleanup
  web/                 # UCP demo and minimal admin UI
  mock-retailer/       # isolated synthetic business service
packages/
  contracts/           # canonical and retailer interfaces; locked UCP artifacts
  demo-ucp-client/     # HTTP-only client, no business-domain imports
  test-support/        # shared fixtures where needed
docs/
  decisions/
  contracts/
  runbooks/
```

Inside the API, keep catalog, mapping, authorization, mutation execution, retailer adapters, MCP, and UCP as modules. Domain code imports no channel schema, framework, or provider SDK. Create more packages only when reuse or deployment requires them.

PostgreSQL search is the starting point. Redis/cache is optional; if adopted, tenant/environment/principal scope must be correct and cache data must never authorize commerce or override retailer truth.

## 16. Security and essential observability

### 16.1 Runtime isolation

- Derive tenant/environment from registered endpoint configuration and require agreement with validated token audience/claims and platform registration.
- Use an application database role that is not a superuser, table owner, or `BYPASSRLS` role. Migration privileges are separate.
- Set tenant context transaction-locally, including workers, and prove pooled connections do not retain a previous tenant's scope.
- Test RLS using the actual deployed role; explicitly evaluate `FORCE ROW LEVEL SECURITY` where appropriate. PostgreSQL owners and bypass roles have exceptions that can conceal bugs in privileged tests. [PostgreSQL RLS](https://www.postgresql.org/docs/current/ddl-rowsecurity.html).
- Private resource mappings require principal/grant authorization in addition to tenant isolation.
- Keep demo and live environments separate in credentials, records, callbacks, jobs, and profile URLs.

### 16.2 Boundary controls

Use TLS meeting the locked protocol requirements, managed secrets, scoped tokens, redacted logs, strict schemas, payload/page/depth limits, rate limits, and safe URL handling.

Pin schema references locally; do not fetch arbitrary remote schema URLs supplied by a caller. Bound profile/media/source URL fetches and protect against SSRF, redirect abuse, DNS rebinding, decompression bombs, and private network access.

Treat descriptions, imported data, agent output, and voucher codes as untrusted input. Never execute instructions embedded in products. Keep payment credentials and unnecessary PII out of middleware payloads/logs.

Verify callbacks against the raw body, key identity, timestamp, and replay policy. Persist inbox acceptance before acknowledging. Rotate secrets without losing valid in-flight event verification.

Security controls apply to deployed demos too. Real-customer launch adds the review and operations obligations in Section 19; a synthetic demo does not establish legal compliance.

### 16.3 Minimum diagnostics

Record trace ID, channel, contract version, tenant/environment, operation reference, retailer request reference, catalog generation, and error class. Hash or redact secrets and sensitive identifiers in logs.

Expose health/readiness, import progress, unresolved operations, capability status, and a redacted trace viewer. Track latency/errors, job lag, stale data, failed signatures, rejected ownership checks, and operation recovery.

Do not build a business revenue dashboard under the name of observability. Technical request counts are for diagnosis, not customer reach or sales attribution.

## 17. Freshness and reliability boundaries

### 17.1 Timestamps and internal targets

| Timestamp / measure | Meaning | Initial policy |
|---|---|---|
| `source_observed_at` | When a source response/event was observed | Does not establish when the retailer changed the fact |
| `canonical_activated_at` | When a validated version became queryable | Measure import-to-activation lag |
| `source_revision` | Comparable revision within declared scope | Governs ordering; not a wall-clock SLA |
| `commercial_expires_at` | End of snapshot offer validity | Proposed 15-minute D commercial TTL |
| `retailer_validated_at` | Current commerce validation | Required for the operation being executed |
| Accepted callback processing | Durable inbox to projection | D target: within 60 seconds under fixture load |
| Catalog reads | Middleware query latency | Proposed p95 under 500 ms on the declared fixture/load |
| Unknown operation recovery | Time since uncertain dispatch and last evidence | Alert/show unresolved status; no promised completion without backend evidence |

Set the synthetic source polling schedule below its commercial TTL, for example every 5 minutes. A source change that was never observed is outside an observation-to-activation target.

These are engineering test targets, not measured production results or contractual SLAs. Establish live retailer freshness, load, RPO/RTO, availability, and support targets before L-commerce activation.

### 17.2 Recovery

- Use durable jobs with exponential backoff/jitter, retry budgets, deadlines, and dead-letter inspection.
- Retry read operations only where safe; follow Section 9 for mutations.
- Use inbox/outbox deduplication for callbacks and downstream effects.
- Bound work per tenant/source and isolate synchronous shopping capacity from import jobs.
- Circuit breakers must return honest unavailable/unknown outcomes.
- Demonstrate restart recovery, backup restore for persisted demo state, and per-capability kill switches.
- Disabling a capability blocks new writes but preserves the authenticated recovery path for already dispatched operations, subject to grant/security policy.

### 17.3 External-channel freshness is separate

Future publication must track:

`source observation` -> `canonical activation` -> `feed generation` -> `provider fetch/receipt` -> `provider processing` -> `listing eligibility`.

Only our stages receive internal SLOs. A local feed rollback neither reverses already processed provider data immediately nor guarantees a new fetch. External publication is deferred; Section 21 retains the required status/diagnostic contract.

## 18. Verification and acceptance scenarios

Use meaningful tests at the boundaries that establish the claimed guarantees. There is no requirement to create a giant generalized test framework before the first working vertical slice.

### 18.1 Catalog and mapping

| ID | Scenario | Required result |
|---|---|---|
| C1 | Same source/mapping repeated | Same business content/IDs, excluding expected operational timestamps |
| C2 | Snapshot traversal fails before terminal evidence | No absence-based deletion or false complete activation |
| C3 | Delta omits an existing SKU | SKU remains unchanged |
| C4 | Older full import finishes after newer activation | Activation fence rejects/rebases it; newer data survives |
| C5 | Malformed replacement SKU | Prior valid record retained only until its original expiry; quarantine visible |
| C6 | Explicit newer tombstone | Deleted item cannot return through rollback/replay |
| C7 | Simulated non-authoritative source patch | Authority policy wins; hashes/ETags do not invent order; no second connector is required |
| C8 | Rollback after retailer price/stock/removal change | Current commercial truth/tombstone revalidated before publication |
| C9 | Unordered source notifications | Invalidation/refetch and serialized policy used; limitations exposed |
| C10 | Vietnamese query fixture | Expected products/variants found under the agreed relevance assertions |

### 18.2 Mutation guarantees — run for every enabled write

| ID | Scenario | Required result |
|---|---|---|
| M1 | Same operation/key repeated or concurrent | One retailer effect under its documented guarantee |
| M2 | Same key, changed normalized payload | Conflict; no second effect |
| M3 | Retailer commits, response is lost, middleware restarts | Original outcome recovered; no new-key mutation |
| M4 | Lookup initially says not found while first call may commit later | Remain unknown; no unsafe resubmission |
| M5 | Retry window/key expiry | No retry outside retailer guarantee; no silent conversion into new operation |
| M6 | Backend has no durable uniqueness/idempotency | Unsafe live mutation stays blocked |
| M7 | Claude loses operation ID/result | Recovery tools expose owned pending/recent intent; no fresh-key workaround |
| M8 | Repeated pending preparation | Same bounded intent returned or conflict, rather than duplicate dispatch |
| M9 | A new intentional identical purchase after a completed lifecycle | New valid operation, not permanent basket-hash suppression |
| M10 | Concurrent retailer-side change | Documented revision/conflict behavior; no invented “latest” result |

### 18.3 Identity and handoff

Test two users under one retailer, same user with different client grants, shared organization identity, guessed IDs, copied tracking references, expired resources, token/profile mismatch, transport reconnect, token refresh, revoked grant, and new consent after revocation.

Results must match Section 8's matrix. Test the synthetic hosted handoff and checkout-to-order binding separately from MCP/UCP endpoint authentication.

### 18.4 Protocol and business journey

- Actual Claude account connects and completes the Section 10 sequence.
- Demo client fetches the UCP business profile, advertises its platform profile, negotiates capabilities, and uses only UCP HTTP operations for shopping.
- Validate both directions against archived official schemas and independently authored fixtures; do not rely solely on our server/client agreeing.
- Show search/detail, cart changes, valid/invalid voucher, price change, stock loss, buyer handoff, cancellation, and completed checkout status.
- Exercise complete-checkout behavior before buyer review without placing an order.
- Verify required fields, unsupported version/capability errors, body/header rules, and schema composition.
- Test profile URL abuse and authenticated identity mismatch.
- Prove no hidden mock result, middleware DB access, or internal-domain call supplies the demo client's shopping answers.
- Confirm wrong order/payment claims in the model or browser cannot change retailer-derived state.

A full official conformance suite may be used if available and applicable to the pinned release. Record exactly which fixtures/checks passed; do not invent a certification status.

### 18.5 Deployment checks

Run tenant isolation with deployed DB roles, pooled requests, and workers; verify redaction, migrations, job recovery, secret handling, and a basic restore. Choose load from expected demo usage; production load/security testing is a separate live gate.

## 19. Definition of Done and production eligibility

### 19.1 Core demo D — complete only when both routes work

- One synthetic retailer provides the declared REST/catalog and commerce contracts with independent state.
- The approved mapping transforms its customized source structure into a consistent canonical catalog.
- Source completeness, ordering, quarantine, expiry, and safe rollback cases pass.
- The user's real Claude account can use the connector; a local mock MCP client alone is insufficient.
- The separate demo agent makes genuine UCP requests, with validated profiles, negotiation, and the selected capability set.
- Both routes support the agreed search/detail/cart/voucher/hosted-checkout/status journey.
- The two channels share domain/retailer behavior and enforce their own authenticated resource scopes.
- Prepared operations, unknown outcomes, durable retailer idempotency, and recovery tests pass.
- UI shows source transformation and actual protocol traces, with synthetic data/payment labels.
- Required tenancy/security/recovery checks pass and limitations are documented.

Merchant Center, Google approval, real payment, revenue analytics, CSV support, and an actual merchant are not D exit gates.

### 19.2 Live catalog L-read

A real retailer's selected source profile, authority policy, data rights, identifiers, freshness, access controls, and support/ownership arrangements must be validated. It can launch with catalog reads while commerce remains visibly disabled.

Do not require two ingestion adapters or the entire product vision to accept this capability set.

### 19.3 Live commerce L-commerce

Before enabling each actual retailer mutation:

- prove durable retry/uniqueness and outcome-lookup semantics, including retention;
- prove per-user authorization, revocation, resource ownership, and safe hosted handoff;
- map money, stock, vouchers, revisions, expiry, and checkout/order states correctly;
- test with the retailer's sandbox and agree production credentials/limits;
- have authenticated status events or adequate polling and reconciliation;
- pass relevant cross-tenant, security, failure, load, restore, and rollback tests;
- set alerting, support ownership, incident/kill-switch procedures, SLOs, and recovery objectives;
- complete applicable Vietnamese privacy/e-commerce/legal review, vendor/hosting assessment, notices, data minimization, and retention decisions.

None of these is satisfied merely by matching the mock API. If unmet, keep the affected capability blocked; a generic residual-risk signoff does not satisfy a claimed guarantee.

### 19.4 Google-connected G

Re-evaluate Google's supported UCP version, required capabilities, merchant eligibility, market/payment support, identity/signature expectations, and onboarding contract. Implement and test the required Google adapter/profile differences.

Success in D demonstrates an integration foundation. It does not establish that switching a URL automatically activates Gemini shopping.

## 20. Delivery sequence and coding-agent guidance

This is a dependency sequence, not a dated staffing commitment. Do not restore the old 15-week estimate without actual capacity and retailer requirements.

| Step | Deliverable | Exit before expanding |
|---|---|---|
| 0. Bounded contract validation | Lock UCP artifacts; prove hosted-handoff schema; select managed per-user auth; define synthetic source/commerce contracts | Exact capability/version manifest and valid request/response fixtures; no unresolved identity or mutation semantics for D |
| 1. Small vertical slice | Synthetic source -> approved mapping -> canonical catalog -> MCP search -> user's Claude | One product traceable end to end; genuine client authentication and tenant scope |
| 2. Independent UCP reads | Business/platform profiles, UCP catalog adapter/client, web trace | Demo search/detail uses actual negotiated HTTP contract |
| 3. Shared safe commerce | Synthetic durable operations, ownership mappings, cart/voucher/checkout/status, MCP tools | Claude journey and R1/R2 failure cases pass |
| 4. UCP commerce demo | Cart/discount/checkout adapter, deterministic UCP client, hosted handoff | UCP journey and wire/state/error fixtures pass |
| 5. Core validation and handoff | Remaining catalog safety cases, redaction, restart/restore, setup guide, demo walkthrough | D Definition of Done satisfied |

Do bounded feasibility/contract work before building a broad framework. Do not scaffold every future package first. The current task modifies this plan only; no application implementation is claimed or created here.

### 20.1 Required decision records

1. Core scope and capability sets: D, L-read, L-commerce, G.
2. Custom Claude MCP tools versus UCP REST adapter.
3. UCP version/artifact lock and Google compatibility boundary.
4. Per-user principal, grants, owned resources, and browser handoff.
5. Retailer mutation guarantees and unknown-outcome recovery.
6. Source authority, snapshot completeness, activation fences, and rollback.
7. Hosted checkout and minimal order-status boundary.

Each implementation change should document affected contracts, meaningful validation, security/isolation implications, and migration/recovery impact. Routine cosmetic/document edits do not require redundant tests.

## 21. Deferred roadmap and retained design constraints

These are remembered product directions, not current implementation tasks.

### 21.1 Google Merchant Center and crawl readiness

Later add merchant-owned account setup, website verification, channel-specific feed validation, publication, and actionable diagnostics. Canonical validity alone is insufficient; evaluate required identifiers, variants, condition, and the pilot vertical's attributes.

Future diagnostics must name the actual retrieval path: authenticated Merchant API product/data-source issue/status retrieval for the selected API version where supported; otherwise an explicitly manual Merchant Center diagnostic import/check until automation exists. Do not label file generation as Google processing success.

Keep feed-generated, provider-received/fetched, processed/rejected, and eligible states separate. File sources have provider fetch schedules; Google's documentation describes a default 24-hour fetch. Measure the configured schedule/processing lag and evaluate supported faster publication for volatile stock. [Google file data sources](https://support.google.com/merchants/answer/12158380?hl=en).

Before republishing an old feed, rebuild/revalidate current commercial fields and tombstones. An already processed external feed cannot be rolled back instantly by restoring a local file.

Crawler-readiness work requires authorized access to the retailer website. OAI-SearchBot can crawl independently of this middleware; accessibility and data quality do not guarantee recommendation or traffic. Preserve crawler/search/training distinctions when this work resumes.

### 21.2 Revenue and attribution

Preserve these rules from revision 2 without implementing the analytics subsystem now:

- Acquisition platform and transaction route are separate dimensions.
- Direct AI referrals may bypass middleware and require retailer-site instrumentation plus backend confirmation to measure.
- Tool responses/crawler requests are not human impressions or unique customers.
- Use observable source evidence; unknown stays unknown, and generic Google traffic is not automatically Gemini.
- Confirm purchases from retailer truth; COD pending is not collected revenue.
- Deduplicate order/payment/refund facts and distinguish placed, paid, cancelled, and refunded states.
- Compare consistent session/journey cohorts; disclose attribution window, coverage, and late data.
- Attributed sales are not proof of incremental sales caused by the product.
- Avoid fingerprinting and unnecessary shopper data; collection/retention require an approved purpose and policy.

When analytics becomes a selected capability, revisit its data contracts and obligations rather than silently reinstating every old dashboard/table. The prior detailed analytics design remains historical context, not an active D requirement.

### 21.3 Other integrations

- CSV and additional custom REST profiles.
- TikTok Shop/Shopee or other commerce-platform ingestion after authorized API/partner/terms validation.
- Assisted mapping suggestions and a richer editor after measuring onboarding cost.
- Additional AI clients, UCP-over-MCP if useful, and approved OpenAI commerce routes.
- Official Google program integration/native payment after eligibility and PSP verification.
- Broader order, returns, loyalty, identity linking, and cross-retailer experiences as separately scoped capabilities.

## 22. Risks and remaining decisions

| Risk / unknown | Current treatment |
|---|---|
| Gemini does not admit the merchant | Does not block D; G remains conditional |
| UCP reference differs from Google's supported profile | Lock the demo contract and document compatibility differences |
| Handoff-only checkout cannot satisfy the selected schema/configuration | Resolve at Step 0; do not fake handlers or advertise a blocked capability |
| Claude auth provider lacks a per-user subject or compatible flow | Choose a compatible provider during Step 0; reads can work, private commerce remains blocked until solved |
| Retailer lacks safe mutation guarantees | Mock proves design; real write capabilities remain disabled until a sufficient contract exists |
| Retailer catalog cannot be ordered consistently | Explicit serialized/refetch policy, completeness limits, expiry, and transaction validation |
| Scope grows back into a full platform | D exclusions and capability-specific Definition of Done control expansion |
| Synthetic success hides real integration cost | L-read/L-commerce are separately validated, not automatically approved |
| Commercial adoption is low | Later pilot measures actual connector usage, integration/support effort, existing tools, and willingness to pay |

Working defaults, not user commitments:

- One synthetic retailer and one bounded REST source first.
- Vietnamese-first demo text and VND prices.
- Hosted checkout with simulated payment.
- Application-specific Claude MCP tools plus UCP REST for the demo.
- D cart/checkout/status TTLs and operation retry/retention windows as defined above.
- No committed hosting region, auth vendor, production retailer, budget, launch date, or legal approval.

Useful next decisions are the demo product vertical, managed authorization provider, and whether there is an actual retailer API to use after D. Missing commercial-pilot details should not stall the synthetic core design.

## 23. Sources and evidence boundaries

Primary sources inspected for the revised design:

- [UCP dated overview](https://ucp.dev/2026-08-25/specification/overview/)
- [UCP catalog REST](https://ucp.dev/specification/shopping/catalog/rest/)
- [UCP cart behavior](https://ucp.dev/specification/shopping/cart/)
- [UCP cart REST](https://ucp.dev/specification/shopping/cart/rest/)
- [UCP checkout behavior](https://ucp.dev/specification/shopping/checkout/)
- [UCP checkout REST](https://ucp.dev/specification/shopping/checkout/rest/)
- [UCP discount extension](https://ucp.dev/specification/shopping/extensions/discount/)
- [Google UCP onboarding](https://developers.google.com/merchant/ucp/)
- [Google dated native-checkout implementation](https://developers.google.com/merchant/ucp/implementation/2026-04-08/native-checkout-api)
- [Claude custom remote MCP connectors](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)
- [MCP authorization reference](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)
- [HTTP entity-tag semantics](https://www.rfc-editor.org/rfc/rfc9110.html#section-8.8.3)
- [PostgreSQL row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html)
- [Google file-based product sources](https://support.google.com/merchants/answer/12158380?hl=en)

The attached review informed R1–R5 and the scope/engineering changes. Platform specifications establish wire behavior; this document's ownership model, internal operation protocol, TTLs, source policies, and delivery scope are explicit application design choices.

Official references do not establish merchant acceptance, implementation conformance, business viability, legal clearance, production SLOs, or approved payment support. Capture actual evidence during the relevant capability's validation.

## 24. Handoff summary for another agent

**Build toward:** one shared middleware core, a Claude MCP connector usable by the owner, and a separate UCP-speaking demo agent, against a synthetic retailer that owns the business rules.

**Preserve:** deterministic catalog mapping, field/source authority, safe snapshot activation, tenant/grant isolation, server-controlled operation recovery, retailer-owned totals, and hosted checkout.

**Do not expand into:** revenue analytics, marketing tracking, Google feed/crawler infrastructure, extra marketplace connectors, or native payment before the core acceptance is met and that work is selected.

**Do not claim:** that mock business effects are live sales, that UCP demo success means Gemini acceptance, that local deduplication guarantees retailer effects, or that a discovered profile authenticates a shopper.

**First work when implementation is requested:** validate and lock the exact protocol/auth/retailer contracts, then build the smallest end-to-end catalog slice. Use Sections 18–20 as the acceptance and dependency guide.
