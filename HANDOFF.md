# ShowMeOut — current handoff

Updated 2026-10-17. This is the current MVP handoff. Older milestone assignments in historical plans are superseded by the retailer-controls spec and Jarvis dispatch. M2 integrates accepted product `ea5cdf012f77901f0f923f2e1231c87ebb7daaa8` with planning `ff5f00c60b4f6c05329f3c3d9c50ec2e3322a8b6`; independent integration QC passed, and Jarvis fast-forwarded primary master to `65fc055aad40a4f6f4e36e6920e641e042026ef7`. See [M2 report](docs/jarvis/reports/M2-coder.md) and [delivery record](docs/jarvis/DELIVERY.md).

## Current scope

One synthetic retailer, public MCP/UCP discovery, privately owned guest carts and vouchers, and retailer-hosted checkout with explicit buyer confirmation. Checkout places an unpaid synthetic order. Auth0 protects operators; shoppers do not need Auth0. Native payments, stable hosting and deployment remain outside this change.

R1–R4 and corrected whole-MVP QF acceptance passed independent local QC. QF-fix1 resolved definitive denial being left pending; QF-fix2 corrected misleading import history. G1-fix1 preserves private Gemini continuation signatures and excludes thought text from public answers/history; real configured catalog/detail/empty smoke passed. UI3 supplies upright product cards with independent horizontal rows and collapsed activity. [Delivery](docs/jarvis/DELIVERY.md) records exact acceptance/QC provenance. Jarvis alone assigns the next task.

## Current behavior and ownership

- `apps/retailer-portal`: operator-only overview, catalog mapping/import, retailer checkout policy and AI channels. Secure private operator session, Origin/CSRF and fixed authenticated middleware calls; no database credentials or buyer values in forms/reports.
- `apps/api/retailer-settings.ts`: tenant/environment channel policy and safe order summaries. Public MCP route maps to claude (MCP exposure, not cryptographic host identity); configured UCP client maps to web_agent. Caller fields/headers cannot choose a channel.
- `apps/api/operations.ts`: shared grants, ownership, idempotent preparation/dispatch and lookup-only unknown recovery. Policy saves and dispatch admission take the same scoped shopping lock. Disabled channels block discovery and new effects, including undispatched prepared work. Owned reads, cancellations and dispatched recovery remain usable.
- `apps/mock-retailer`: authoritative prices/stock/totals, checkout information/account policy, buyer confirmation and order time. Middleware only sees whitelisted HTTP DTOs. Buyer information stays retailer-local.
- `apps/worker` and `apps/retailer-adapter`: validated scoped catalog imports from a provisioned read-only retailer source. Mapping approval never enables channels.

Middleware migration007 preserves existing scopes enabled and creates future scopes disabled. The operator must explicitly opt in at `/channels`; `db:bootstrap` and `dev:live` do not silently enable fresh scopes. Synthetic `demo` and `release:load` explicitly opt in as fixture setup. Middleware006 UCP revisions and retailer005 checkout policy are unchanged.

The overview counts each authoritative completed retailer order once, using retailer `created_at`, UTC calendar windows of 7/30/90 days and original checkout-channel provenance. Missing provenance is Unknown. Uncertain checkout requests means unresolved dispatched checkout-creation intents in the selected window, not orders or payments. Historical operations without an evidenced dispatch timestamp are not assigned an invented time. The overview is the ShowMeOut-confirmed subset, not the whole retailer or collected revenue.

## Verification and review

Current product/UI evidence is in [UI3](docs/jarvis/reports/UI3-coder.md) and [G1-fix1](docs/jarvis/reports/G1-fix1-coder.md); [M2](docs/jarvis/reports/M2-coder.md) records fresh integrated-tree checks. Historical R3/R4/QF reports retain their original source/check attribution and are not rewritten as new runs.

[Current ownership](docs/DEVELOPER_OWNERSHIP.md), [retailer-controls plan](docs/superpowers/plans/2026-10-14-retailer-controls.md), [R4 acceptance](docs/jarvis/ac/R4.md), [ADR0010](docs/adr/0010-retailer-policy-and-channel-authority.md) and the linked MVP spec define the current authority boundaries. Older broad native-payment/two-developer assignments are historical, not standing authorization.

Start with [CONTRIBUTING](CONTRIBUTING.md): Node22.14+/pnpm11.19.0, frozen install and local checks; preserve an existing ignored `.env`, then use the documented loopback `db:up`, `db:migrate`, `db:bootstrap` and service commands. The migration runner applies middleware001–007 and retailer001–005; it is local development provisioning, not a production migration command.

Real Auth0/Claude-host smoke, remote Ubuntu CI, cold-machine installation and production deployment remain external. Historical G1-fix1 verifies only its configured Gemini/synthetic-stack sample. M2's local merge, QC and primary-master fast-forward are complete; no push or deployment is authorized by this handoff.

## Requested follow-up backlog

These follow-ups were queued after CART1 and remain deferred backlog. They are separate from the CART and Overview repairs. `docs/jarvis/ac/HANDOFF1.md` records acceptance criteria for a future implementation and QC assignment; it is not the scope of the current repair.

1. **Keep catalog answers compact.** A search for a category with hundreds of products must not print a long numbered list in the assistant transcript. Keep the conversational answer brief and use the existing product UI for browsing; preserve search coverage and product actions.
2. **Bound and scroll the chat.** Keep the conversation inside a viewport-sized chat area with its own vertical scrolling, like ChatGPT or Claude. New messages and catalog results must not keep stretching the whole page; keep the composer reachable and the catalog's horizontal product rails usable.
3. **Repair retailer Overview access.** After retailer sign-in, Overview should load while the existing Catalog connection, Checkout and AI channels pages remain usable. Reproduce and identify the source of the reported `portal_request_failed` before changing error handling.
4. **Preserve position in Catalog connection.** Each action should update the relevant status/content without sending the retailer back to the top of the page. Preserve the current scroll position and focus through successful and failed actions.
5. **Limit review preview to 20 items.** Show no more than 20 catalog rows in the review preview, with an honest indication when additional rows exist.
6. **Add saved chats and onboarding.** A first-time guest sees a welcome/onboarding chat; returning guests can start a new chat or reopen saved conversations from a left sidebar. Auto-save conversations and catalog results under the current guest owner, preserve the existing 24-hour guest-data expiry, and never replay commerce actions when reopening a chat.

Keep this follow-up within the current MVP. Payment providers and new authentication providers remain undecided and out of scope.
