# ShowMeOut

ShowMeOut connects a retailer's catalog and commerce capabilities to shopping agents.

## Language

**Retailer**: The business that owns product facts, prices, inventory, carts, checkout, and orders. A synthetic retailer is a simulated business used to verify those interactions.

**AI shopping platform**: The conversation and shopping experience through which a buyer discovers products and expresses purchase intent. Its buyer login does not itself authorize a retailer account.

**Demo platform**: Our simulation of an AI shopping platform's UCP integration flows. It is distinct from the retailer website.

**Web shopping agent**: The demo platform's conversation and interactive shopping experience for a guest shopper. Its product and commercial facts come from the retailer's confirmed responses.

**Retailer portal**: The retailer operator's place to manage catalog onboarding, checkout requirements, channel exposure and selling information. It is distinct from the shopper experience and the retailer storefront.

**Catalog adapter**: The retailer-owned translation of source catalog records into the catalog facts ShowMeOut accepts. An adapter does not transfer authority over price, inventory or orders.

**Checkout policy**: The retailer's requirements for recipient information and storefront identity before a buyer can confirm an order.

**Sales channel**: A shopping-platform entry point on which a retailer permits its products to be discovered and new commerce to begin. Closing a channel does not remove existing orders or prevent recovery of an uncertain effect.

**Confirmed synthetic sales**: Orders a synthetic retailer has confirmed as placed through ShowMeOut. Their amount is an order value, not evidence of collected revenue.

**Product selection**: Current variant IDs and quantities selected in the shopping UI. Selection alone does not create a retailer cart or an order; an explicit add action updates the retailer cart.

**Retailer cart**: The retailer's persisted basket with its own authoritative commercial state. Both UCP checkout modes use retailer-authoritative cart/checkout state.

**Native checkout simulation**: A sandbox checkout presented within the demo platform while the retailer remains authoritative for commercial rules and orders.

**Sandbox payment**: A simulated or provider-test payment with an authoritative handler outcome. It is distinct from both a real charge and order placement.

**Catalog snapshot**: An observation of retailer product information. It does not establish current sellability.

**Approved mapping**: A reviewed interpretation of one retailer source's fields into catalog facts.

**Shopping principal**: The owner acting on a shopping resource through a particular client. A principal may be a guest or an identified shopper; sharing a buyer identity does not imply sharing that client's carts.

**Guest shopper**: A shopper who owns a shopping session without supplying an account identity. Guest ownership ends when that session expires or is lost.

**Retailer buyer**: The buyer recognized by the retailer when its checkout requirements are satisfied. The retailer may recognize an account, a supported third-party identity, or the information required for guest checkout.

**Checkout handoff**: Permission to continue one particular purchase with the retailer. It does not grant access to the retailer buyer's account or personal order history.

**Prepared intent**: An immutable description of a requested commerce change before it is sent to the retailer.

**Unknown outcome**: A dispatched request whose commercial effect cannot yet be established from retailer evidence. It is neither confirmed failure nor success.

**Capability set D**: The synthetic two-route demonstration using Claude MCP and a separate UCP-speaking AI shopping platform, including the planned UI and both checkout journeys. It does not imply live retailer or Google approval.
