# Constraints kept from the retired plans

The dated plans were removed from the tree (Git history keeps them). ADRs 0001–0014 record the individual decisions. These rules came only from those plans, or were spread across them, and still apply.

## Boundaries

- The middleware holds no buyer accounts, no card vault and no order truth of its own. The retailer backend is the authority for products, prices, stock, vouchers, fees, totals, checkouts and orders.
- Out of scope: real funds, raw card storage or collection by agents (chat never takes card or CVV data), account access by email alone, refunds and settlement, cross-retailer payment. `production` stays locked. ADR 0014 later added pay on delivery through an emailed order link.
- A browser return page or a model statement does not prove payment. Order placed and payment confirmed are separate facts.
- MCP Apps views do not promise a purchase inside Claude. Confirmation stays on the retailer's page.
- Pinned protocol artifacts are used as locked (ADR 0003). No caller-selected or mutable remote schemas are loaded at run time.
- Retention never deletes idempotency records or uncertain operations to get under a cap.
- Public traffic needs edge or ingress protection in front of the application quotas.

## Minimum a retailer adapter must provide

Stable retailer, product and variant IDs with explicit options; integer money with currency; current price and stock validation; cart lines with owned ID, revision and expiry; voucher results with a reason; checkout creation that is idempotent and recoverable by lookup; totals recomputed by the retailer; allowed continuation URLs; order status by authenticated polling or a verified callback. A malformed reply after dispatch stays unknown (ADR 0005).

## Catalog ingestion

One authoritative source per shop. Everything is published through `activate()`. Freshness counts from the time the source was observed, not from import. A partial update never deletes. See ADR 0006, 0011 and 0012.
