---
status: accepted
---

# Present native sandbox checkout in the demo platform, retain retailer authority

On 2026-10-03 the user expanded the demo scope to retailer-hosted checkout/handoff and a platform-native sandbox checkout simulation, with MCP Apps on supported hosts and text/link fallback. The demo web app represents the AI platform; retailer adapters and the shared core still obtain authoritative prices, stock, vouchers, shipping, totals, payment evidence and orders from the retailer/handler. This supersedes ADR 0001's narrower demo acceptance and ADR 0007's handoff-only completion restriction, while retaining their isolation, confirmation, privacy and retry safeguards.

The alternative of expanding middleware into global buyer accounts or universal hosted checkout is rejected because it changes the product's retailer-integration role. Claude interactive connectors currently exclude purchases/financial transactions, so their checkout UI uses retailer handoff; our separate UCP platform can simulate native checkout. These are scope decisions, not implemented features. Fulfillment, payment, native completion, Apps resources and shared UI/chat state remain future work under [plan revision 4.2](../../RETAIL_COMMERCE_MIDDLEWARE_PRODUCTION_PLAN.md) and the [audit](../IMPLEMENTATION_AUDIT_2026-10-03.md).
