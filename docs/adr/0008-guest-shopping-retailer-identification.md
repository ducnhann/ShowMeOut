---
status: accepted
---

# Allow guest shopping and identify the buyer at retailer checkout

> **Scope/status notice — 2026-10-03:** Guest ownership remains accepted. [ADR 0009](0009-platform-native-sandbox-checkout.md) expands future checkout/UI scope without reinstating a global buyer login. Native fulfillment/payment and Apps are planned, not implemented.

The user changed the product direction on 2026-10-03: shoppers should create and edit carts without a pre-authorized ShowMeOut account or assigned shopper role, then satisfy the retailer's account, supported third-party identity or guest-information requirements at hosted checkout. Cart ownership belongs to a private guest/client session; retailer buyer identity is established by the retailer at confirmation, while operator and protocol-client authorization remain separate. This supersedes ADR 0004's account requirement for shopping and ADR 0007's requirement to prebind every checkout to the cart creator's Auth0 identity; retailer-owned confirmation, scoped single-use handoff, privacy and exactly-once effects remain required.

The synthetic guest routes are implemented for both UCP and MCP; live browser/Claude acceptance and deployment setup remain pending. Abuse protection must accompany anonymous access: edge protection, independently enforced session/IP/client/retailer quotas, bounded resource creation and retailer concurrency, expiry and conditional browser challenges. See [the implementation design](../history/GUEST_SHOPPING_DESIGN_2026-10-03.md); the previous account-bound constructor mode remains only for regression fixtures. See [the guest acceptance guide](../GUEST_SHOPPING_TEST.md) for the session transport, setup and production boundaries.
