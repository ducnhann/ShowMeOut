# Protocol notes for current work — 2026-10-03

Read for M1 reuse or M3/M4 protocol work. [Full research/source register](history/PROTOCOL_RESEARCH_FULL_2026-10-03.md) preserves fetched-byte hashes, detailed source comparisons and historical Google/Shopify research. Current scope is MCP/MCP Apps hosted handoff; UCP hosted handoff or native sandbox checkout. Google transfer/wire integration is outside scope.

## Pinned UCP and checkout reuse

Local UCP is 2026-08-25 at immutable commit cd78fb38e819de77d9b527d110476eccb876f1bd, with 69 hashed artifacts. Keep the pin unless a concrete incompatibility justifies migration; changing a date string does not establish compatibility. Custom /ucp/shopping-sessions and X-Shopping-Session are ShowMeOut extensions; private ownership remains required.

The immutable [cart conversion source](https://github.com/Universal-Commerce-Protocol/ucp/blob/cd78fb38e819de77d9b527d110476eccb876f1bd/docs/specification/shopping/cart/index.md#L55-L75) requires returning an existing incomplete checkout for cart_id and ignoring overlapping cart fields. Its prose does not enumerate all eligible statuses. [Checkout statuses](https://github.com/Universal-Commerce-Protocol/ucp/blob/cd78fb38e819de77d9b527d110476eccb876f1bd/docs/specification/shopping/checkout/index.md#L379-L406) distinguish incomplete, ready_for_complete, requires_escalation, complete_in_progress, completed and canceled. [REST replay](https://github.com/Universal-Commerce-Protocol/ucp/blob/cd78fb38e819de77d9b527d110476eccb876f1bd/docs/specification/shopping/checkout/rest.md#L1308-L1314) requires matching bodies and 409 for changed-body reuse of the same key.

Implemented M1 demo policy: the same owned cart/unexpired requires_buyer (mapped to requires_escalation) returns its existing consistent checkout under a new key. Current cart revision and cart/checkout totals/linkage must agree; confirmed checkout edits are reflected in the reused result. Literal wire incomplete currently represents expired handoff and is ineligible; there is no active literal-incomplete mock state. Canceled/expired/completed resources are not reopened; further purchase uses a new cart. Foreign scope is denied before reuse. Inconsistent stored state requires reconciliation. Unknown conversion recovers the original request before dispatch; one-checkout-per-cart uniqueness remains. Reuse preserves expiry and the existing continuation without redemption or minting. Tests cover changed-body replay, ignored overlapping fields, owner/status boundaries, concurrent reuse and original-key recovery; [cleanup evidence](evidence/2026-10-03-codebase-cleanup.json) records local verification.

## MCP Apps spike

Installed MCP SDK is 1.30.0; supported latest base wire is 2025-11-25. Candidate [ext-apps 1.7.5 manifest](https://raw.githubusercontent.com/modelcontextprotocol/ext-apps/v1.7.5/package.json) has SDK ^1.29.0 and compatible Zod peers. Peer compatibility is not runtime proof; test that pinned candidate before major migration.

M3a proves ui:// HTML resource, _meta.ui.resourceUri association, text/html;profile=mcp-app, CSP, outputSchema/structuredContent plus text fallback, bridge/reload and authorized model/widget private-session sharing. Run a test host and intended Claude; no package/spike has been executed yet. Iframe cookies, structured results or tool visibility do not establish secret/ownership boundaries. [Claude interactive connectors](https://support.claude.com/en/articles/13454812-use-interactive-connectors-in-claude) exclude purchases/financial transactions: cart/voucher assistance ends at hosted handoff.

## Native sandbox checkout

Pin affected fulfillment/payment schemas and independent fixtures immediately before M4. Separate order placement, payment confirmation and wire conformance. The pinned checkout schema requires payment on Complete; a valid unpaid business order does not prove complete-request conformance. Deterministic handler/server lookup verifies sandbox payment; redirect/model response has no authority. Preserve duplicates, lost replies, failure and pending reconciliation. A synthetic receipt/outbox represents delivery only; it proves neither actual email nor full conformance. Authenticated polling/mock lookup need not require a webhook/inbox; actual selected provider requirements govern that addition.

These are dated findings; reverify the specific official package/host/provider facts when implementing their affected feature. Historical Google admission/profile/transfer research is not an implementation prerequisite.
