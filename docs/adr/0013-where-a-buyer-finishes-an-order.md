# Each shop says where its buyers finish an order

This extends [ADR 0007](0007-retailer-hosted-checkout.md) and [ADR 0011](0011-catalog-source-registry.md). Until now every shop was assumed to have a website, yet no shop's website was ever used: all carts went to the shared commerce engine, which knew only the bundled demo shops.

`shops.order_mode` is `showmeout` (default) or `website`. A shop chooses it when it registers and can change it later in the Portal. Website mode needs a website. A shop in `showmeout` mode needs neither a website nor product links, so the `url` column of a file is optional.

**Website mode.** Offers carry `buyAtShop: true` in MCP and in the UCP `metadata.showmeout`. `shopPage` is the shop's own product link with `utm_source=showmeout`, and is present only when that link is HTTPS and on the declared website. Without it the views say so and show no button. Carts refuse these offers with `buy_at_shop` (409). The order lives on the shop's site. ShowMeOut neither sees nor counts it, so a shop measures these visits by `utm_source`. A shop goes live only when an approved offer has such a link.

**ShowMeOut mode.** A registered shop that keeps no database with the commerce engine is priced from what it imported (`importedOffers`). An expired price is refused with `variant_unavailable`. The bundled promotions and SAVE10 apply only to the bundled demo sellers: a shop's price is never cut by a promotion it did not make.

**Prices from files stand for 7 days**, not 15 minutes. A file is a price list and the shop answers for it. Live sources and Push keep 15 minutes, because those systems can confirm a price at any time.

Two edges are accepted. A line that is already in a cart when its shop switches to website mode is refused as `variant_unavailable` if the shop is priced from its import. UCP still leaves out offers whose price has expired, while the Claude view shows them with a link to the shop.

[HeyCupie](../HEYCUPIE.md) is the reference shop for website mode. It has its own site, database and orders, and the commerce engine does not know it. How a shop without a website takes orders is [ADR 0014](0014-pay-on-delivery-through-an-order-link.md). Tests: `tests/heycupie.test.ts`, `tests/shop-without-website.test.ts`, `tests/shop-visibility.test.ts`.
