# Retailer guarantees protect commercial effects

The shared mutation module persists immutable intent before dispatch and relies on retailer-enforced durable uniqueness/outcome lookup, not a middleware-only lock. An ambiguous dispatch remains unknown until authoritative evidence resolves it; revocation permits internal outcome reconciliation but not redispatch or user-visible cached access.

The local synthetic retailer and middleware ledger now implement this foundation for cart, voucher, hosted checkout and order-status operations, including lost-response and delayed-commit recovery. Authenticated polling supplies pilot completion synchronization. An opt-in synthetic MCP demo registers finite commerce tools only for a configured buyer with `commerce:write`; the default remains catalog-only. Real Auth0/Claude evidence is still required before declaring the phase complete.
