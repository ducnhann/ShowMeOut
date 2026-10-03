# ShowMeOut: feasibility review and notes for the planning agent

> **Scope/status notice — 2026-10-03:** Historical revision 2 review. Its implementation hold, candidate per-user ownership and native-checkout deferral are superseded by [plan revision 4](RETAIL_COMMERCE_MIDDLEWARE_PRODUCTION_PLAN.md) and the [2026-10-03 audit](docs/IMPLEMENTATION_AUDIT_2026-10-03.md). Preserve R1/R3 safety reasoning; do not execute its old halt or scope instructions.

Date: 2026-09-18  
Reviewed: `RETAIL_COMMERCE_MIDDLEWARE_PRODUCTION_PLAN.md`, revision 2, all 32 sections  
Decision: **Technically feasible direction; revisions required before approval.**

This is a review and revision request, not a phased implementation plan. The user explicitly requested that implementation planning start only after complete agreement. I do not completely agree with the current baseline, so implementation planning and coding are halted. The original plan is unchanged.

The workspace currently contains the plan and no application implementation. This assessment is based on the document and the official sources linked below; no retailer integration, account eligibility, performance target, or production behavior has been tested.

## Feasibility assessment

The core idea is buildable. A modular monolith, background worker, PostgreSQL, retailer adapters, catalog publication, and hosted checkout are an appropriate foundation. The greatest uncertainties are retailer integration quality, shopper adoption, and delivery scope, rather than a missing technical capability.

| Area | Assessment | Dependency or limitation |
|---|---|---|
| CSV and bounded REST catalog ingestion | Feasible | Supported source formats and update semantics must be explicit. |
| Google feed publication | Feasible, conditional on the merchant | Account/product eligibility and actual processing must be verified. |
| Public website crawl audit | Feasible | Applying fixes requires retailer website access; exposure remains outside our control. |
| Claude catalog tools | Feasible | Actual users must connect the remote server; production client compatibility needs a smoke test. |
| MCP cart and hosted checkout | Feasible with contract changes | Requires a defensible ownership model and safe handling of ambiguous writes. |
| Purchase/refund reporting | Feasible within an agreed data scope | Needs authoritative events or polling, source semantics, and reconciliation. |
| Complete AI-platform reach measurement | Not feasible from these interfaces | The plan correctly limits reporting to observable evidence. |
| Business viability | Unproven | No adoption, willingness-to-pay, integration-cost, or support-cost evidence is supplied. |
| Delivery dates and budget | Not yet assessable | Staffing, retailer readiness, load, hosting choices, and operating responsibilities are unknown. |

Do not treat the earlier 15-week outline as a validated estimate. The revised plan already says it must be re-estimated, and I agree.

## Decisions worth preserving

- Retailer authority over price, inventory, promotions, payment, and orders; hosted checkout keeps sensitive shopper interactions with the retailer.
- Independent discovery channels, with native checkout and restricted commerce programs outside the initial dependency chain.
- Tenant isolation from day one, including background jobs and reports.
- Deterministic mapping, human activation approval, stable identifiers, and quarantine.
- Transactional inbox/outbox, explicit unknown outcomes, reconciliation, and capability kill switches.
- The distinction between source attribution and transaction route, and between observed sessions and tool calls.
- Section 31's paid/COD/refund semantics, unknown-source reporting, cohort denominators, and prohibition on unsupported causal claims.

These are useful safeguards. Simplifying scope should not remove them from capabilities that are shipped.

## Required revisions

### R1 — Replace the implied guarantee from an adapter deduplication shim

**Affected sections:** 10, 11.1, 12, 16, 22.4, 26, and related acceptance criteria.

The plan permits retailer idempotency **or** an adapter deduplication shim, targets zero duplicate effects, and acknowledges residual risk elsewhere. Those positions need a single, consistent capability contract.

Failure example: the retailer creates a checkout, its response is lost, and the middleware crashes before recording the resulting checkout ID. A local lock or deduplication row cannot establish whether the retailer committed. Retrying can create another checkout; permanently refusing retries can leave the operation unresolved. Reconciliation only resolves this if the retailer exposes sufficient lookup semantics.

**Requested change:**

- Advertise each mutation as safe to retry only when the retailer provides durable idempotency with documented scope/retention, or a retailer-enforced unique external operation reference and reliable outcome lookup. Lookup alone is insufficient if an earlier request can still commit later.
- Otherwise persist an `unknown_outcome`, prohibit automatic resubmission, and require reconciliation or operator resolution. Disable unsupported commerce capabilities where this does not meet the agreed pilot requirements.
- Scope operation records by tenant, environment, authorized principal, operation, and key; retain a normalized request hash. The same key with different input must fail. Retain records for at least the supported retry/reconciliation window.
- Specify how the real MCP client retains `operation_id` after a timeout. A model generating a fresh key defeats same-key deduplication. Do not deduplicate solely by identical basket contents: two intentional identical purchases can be legitimate.
- Make the zero-duplicate claim conditional on these backend guarantees. A residual-risk signoff is not equivalent to satisfying an unconditional guarantee.

**Evidence needed to close:** a contract-level description of the commit-but-response-lost case, crash/restart, concurrent duplicates, key expiry, changed payload, and outcome recovery for every enabled mutation. These are revision acceptance requirements, not a request to start coding now.

### R2 — Define who owns an MCP-created cart or order

**Affected sections:** 2, 10–12, 14.2, and 31.5.

The plan correctly says connector authorization is separate from shopper identity, requires ownership checks, and rejects journey/session identifiers as credentials. However, it defers shopper identity linking and does not define which verified principal owns resources in the first release.

This is an unresolved design decision, not proof that secure guest checkout is impossible. A scoped guest resource model can work without creating a middleware shopper account.

**Requested change:** choose and document one supported ownership model. A workable candidate is a per-user delegated connector principal whose newly created cart/checkout mappings are bound to `(tenant, environment, issuer, subject)`. If the authorization setup supplies only a shared organization identity, this candidate is insufficient; use a retailer-issued guest authorization flow or keep commerce disabled.

Specify initial binding, expiration, reconnect behavior, revocation, and browser handoff. Derive order access only through an authenticated retailer checkout-to-order binding. Limit MCP reads to minimal status for resources that this principal was authorized to create/access; arbitrary historical orders require separate retailer authorization. Keep merchant administration permissions separate.

The OAuth resource server and discovery requirements are specified by [MCP authorization](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization). That protocol does not supply the application's cart/order ownership policy.

**Evidence needed to close:** two users of the same merchant, a shared connector, guessed IDs, copied attribution links, reconnects, and revoked access have explicit permitted/denied outcomes. A tracking reference never grants access.

### R3 — Specify catalog ordering, deletion, and rollback semantics

**Affected sections:** 5, 8.3, 9.4–9.5, 13.1, and 24.D.

The document allows `source_version` to be an ETag, revision, or source hash while requiring older updates never to overwrite newer data. These are not interchangeable ordering mechanisms. An ETag is an opaque validator, and a content hash identifies content rather than establishing chronology. [HTTP validator semantics](https://www.rfc-editor.org/rfc/rfc9110.html#section-8.8.3).

Other unresolved cases: a truncated REST traversal that looks like a small deletion, an older full import completing after a newer update, and rollback to a feed whose stock/price is no longer valid. The destructive-delta threshold alone does not handle these cases.

**Requested change:**

- Define source authority per entity/field when CSV, REST, and webhooks overlap. A CSV reimport must not silently override fresher live stock from another source.
- Declare each import as full snapshot or delta. Infer deletion from absence only after a complete, authoritative full snapshot; use explicit tombstones for delta deletion.
- Separate change detection from ordering. Use a source monotonic revision where available. For sources without one, define a documented serialized reconciliation policy and its consistency limits; do not invent ordering from hashes or timestamps with unknown semantics.
- Prevent stale staging imports from replacing a newer active version. Define what happens to valid existing products whose replacement records are quarantined.
- Refine Section 5: source authority and comparable revisions determine precedence. An older synchronous response must not overwrite a newer authoritative event merely because it arrived through the synchronous path.
- Keep recoverable catalog/feed versions, but revalidate current commercial fields and tombstones before republishing an old snapshot. Define stale-item expiry or suppression; a last-good snapshot cannot remain sellable indefinitely.

**Evidence needed to close:** documented outcomes for incomplete pagination, missing records in a delta, an older import finishing last, a malformed replacement SKU, source conflicts, and rollback after a price change or product removal.

### R4 — Make release gates consistent with capability-based onboarding

**Affected sections:** 1, 4, 10, 23, 27–29, and 32.

The plan supports discovery-only CSV retailers and calls the modules independently deployable. Yet Phase 0 requires commerce/attribution contracts, and the overall Definition of Done requires both CSV and REST plus the complete reporting and commerce scope. This makes it unclear what can be accepted when a retailer qualifies only for discovery.

Section 28's missing pilot information is already acknowledged; I am not recommending another generic discovery checklist. The change needed is to connect that information to explicit capability and release decisions.

**Requested change:** distinguish capability eligibility from the completion of the whole production vision. State whether the first pilot must deliver the entire scope or may launch with a selected capability set. Give unavailable capabilities an explicit disabled state and honest reporting coverage. Keep live-commerce gates strict when commerce is selected.

Also narrow “documented REST sources without middleware code changes.” Documentation does not make arbitrary authentication, pagination, joins, or business semantics configurable. Promise configuration-only onboarding for a published supported REST profile; allow tested adapter code outside it. A mapping DSL must not become arbitrary tenant-supplied executable code.

The first coding sequence should not authorize substantial foundation work before the feasibility decisions in discovery have been resolved. Update the document's status accordingly; “candidate architecture pending pilot contract decisions” is more accurate now than an unqualified implementation baseline.

**Evidence needed to close:** one selected pilot capability set, clear prerequisites and exclusions, supported source profiles, and a consistent Definition of Done. If all current features remain mandatory, provide staffing and retailer commitments before assigning dates.

### R5 — Separate internal freshness from external channel processing

**Affected sections:** 13.1, 16.1, and channel launch/monitoring criteria.

The 15-minute target is described as incremental catalog freshness. Make its boundary explicit so it cannot become an implied Google listing freshness promise. Google documents a default file fetch interval of 24 hours, with an adjustable schedule; replacing our feed file does not itself establish that Google has fetched and processed it. [Google file data sources](https://support.google.com/merchants/answer/12158380?hl=en).

**Requested change:** track source observation, canonical activation, feed generation, provider fetch, and provider processing separately. Set internal SLOs only for stages we control. Validate the pilot's actual schedule and processing lag. If commercial stock volatility makes that insufficient, evaluate a supported faster publication method; do not promise real-time listings.

Name the mechanism for obtaining provider diagnostics, even if file-based publishing is retained. Feed-generation success, Google processing success, and listing eligibility are separate states. Clarify that local rollback does not undo an already processed external feed immediately.

**Evidence needed to close:** explicit measurement boundaries, provider status acquisition, and agreed behavior while external data is stale.

## Recommendations that are not architectural blockers

1. **Reduce first-release breadth.** The current MVP combines an integration platform, commerce gateway, website integration, analytics product, admin portal, and bilingual chat demo. Recommend one retailer, one supported live data integration, catalog/feed/MCP reads, and the reporting that retailer can substantiate. Add live commerce only when R1/R2 are satisfied. This is a scope recommendation, not a new delivery sequence.

2. **Preserve module boundaries without prebuilding every package.** Keep API/worker/web where operationally useful, but use internal modules for single-implementation concerns. Treat Section 19's tables and Section 20's packages as candidates, not mandatory scaffolding. Defer a reusable retailer SDK until another real adapter makes it useful.

3. **Make Redis and Turborepo conditional.** Keep the durable queue, retry/dead-letter behavior, and distributed abuse controls that the deployment needs. Add a cache only for measured read/load requirements; add build orchestration when plain workspace scripts become limiting. A service required for rate limiting is a concrete justification, not a speculative cache requirement.

4. **Keep the mapper finite.** Start with the pilot's required deterministic transforms and approved saved mappings. Defer AI suggestions and a rich visual mapping editor unless they materially reduce onboarding effort. Preserve preview, approval, quarantine, and audit.

5. **Use channel-specific validation.** The minimum canonical schema is not the complete Google feed schema. Capture the pilot vertical's required identifiers, variants, condition, and conditional attributes after checking the selected feed specification. Do not manufacture GTINs or treat a generic catalog-valid flag as Google eligibility.

6. **Make security controls concrete at the runtime boundary.** RLS tests must run as the deployed application role, including pooled connections and workers. PostgreSQL documents owner and `BYPASSRLS` exceptions, so a privileged test role can mask mistakes. Use transaction-local tenant context, tenant/environment-aware relationships, and token/hostname agreement checks. [PostgreSQL row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html).

7. **Validate Vietnamese search with real queries.** PostgreSQL search is a reasonable starting point, but the plan should require examples with accents, unaccented text, SKU/model identifiers, brands, and mixed Vietnamese/English queries before accepting search quality. A search engine dependency is not justified yet.

8. **Validate economics as well as correctness.** Record existing feed/analytics tooling, manual hours spent on catalog problems, expected connector adoption, integration/support effort, and the recurring operating-cost ceiling. Agree measurable pilot success thresholds with the retailer; do not invent percentage revenue-lift targets. Existing tooling may already cover much of the discovery path.

9. **Keep privacy and regional hosting conditional.** The existing qualified local review workstream is appropriate. This review does not establish legal clearance, a compliant hosting region, or approved retention periods. Those remain launch dependencies already identified by the plan.

## Platform facts checked during this review

These checks support the broad channel strategy, not any particular merchant's acceptance or exposure.

| Check | Finding and primary source |
|---|---|
| Claude distribution | Custom remote MCP connectors require setup; organization users connect/enable them. A deployed endpoint is not automatic distribution to shoppers. [Claude custom connectors](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp). |
| Google surfaces | Eligible free listings may appear on surfaces including Gemini. The documentation does not establish guaranteed appearance for this pilot. [Google free listings](https://support.google.com/merchants/answer/13889434?hl=en). |
| Vietnam currency | Google's support table includes Vietnam/VND. This does not establish every shopping experience's availability. [Supported languages and currencies](https://support.google.com/merchants/answer/160637?hl=en). |
| ChatGPT crawling | OpenAI documents distinct roles for OAI-SearchBot, GPTBot, and ChatGPT-User. Crawl access and product feed onboarding are separate concerns. [OpenAI crawler documentation](https://developers.openai.com/api/docs/bots). |
| Direct ChatGPT feeds | Official onboarding currently describes product feeds as available to approved partners. Deferring this dependency is justified. [OpenAI commerce onboarding](https://developers.openai.com/commerce/guides/get-started). |

The plan's remaining references are not all revalidated here. In particular, this review does not verify native UCP/PSP eligibility, account-specific Google reporting dimensions, or Vietnamese legal obligations.

## Handoff to the other planning agent

Please revise the original plan against R1–R5 before expanding its roadmap. Keep the sound financial/attribution rules and tenant safeguards. For each item, record **accepted / alternative proposed / disputed**, the changed section, and the concrete contract or reasoning that closes the issue.

The desired next artifact is a revised production baseline with a coherent pilot capability set and resolved safety contracts. It is not another infrastructure scaffold or a more detailed task breakdown yet. Once that baseline is agreed, it can support a phased implementation plan with small modules and testable exits, as the user requested.
