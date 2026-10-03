# Build the synthetic two-route demo first

> **Scope/status notice — 2026-10-03:** Scope superseded by [ADR 0009](0009-platform-native-sandbox-checkout.md) and [plan revision 4](../../RETAIL_COMMERCE_MIDDLEWARE_PRODUCTION_PLAN.md): Apps and both checkout journeys are now planned. Existing two-route/retailer isolation principles remain.

Revision 3 selects capability set D: a Claude connector and an independent UCP client using one synthetic retailer. Live catalog, live commerce and Google distribution have separate gates; feed infrastructure and attribution analytics are excluded so neither external admission nor a larger reporting product blocks proving the shared core.
