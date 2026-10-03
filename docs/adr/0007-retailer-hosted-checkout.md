# Keep purchase confirmation on the retailer

> **Scope/status notice — 2026-10-03:** Original-buyer prebinding was superseded by [ADR 0008](0008-guest-shopping-retailer-identification.md); handoff-only completion scope is superseded by [ADR 0009](0009-platform-native-sandbox-checkout.md). The statement that no commerce tools are registered is historical. Keep retailer authority, explicit confirmation, privacy, polling and effect uniqueness.

Both routes obtain retailer-hosted checkout and read only retailer-confirmed minimal status. The local synthetic retailer now implements single-use continuation redemption, original-buyer authentication, secure session/CSRF confirmation, exactly-once order creation and backend checkout/order reads. The middleware polls that retailer truth and does not create its own order model.

For the pilot, authenticated retailer polling is the completion channel permitted by the production plan; signed callbacks/inbox are deferred until polling is inadequate. This remains non-public: synthetic buyer credentials exist only in integration setup and no MCP/UCP commerce tool is registered. No middleware customer identity store or payment processing belongs in this demo core.
