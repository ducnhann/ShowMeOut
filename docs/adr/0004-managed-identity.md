# Use managed per-user identity and separate grants

> **Scope/status notice — 2026-10-03:** Required shopper identity/commerce gating is superseded by [ADR 0008](0008-guest-shopping-retailer-identification.md) and [plan revision 4](../../RETAIL_COMMERCE_MIDDLEWARE_PRODUCTION_PLAN.md). Managed JWT verification remains for operators; catalog and guest shopping are public/capability-owned. The implementation-status statements below are historical.

Auth0 is the recommended provider, pending account setup and a real MCP compatibility test. The read-only implementation verifies signed tokens, issuer, audience, expiry, authorized client and scope; it does not claim to implement provider grant revocation or browser identity binding yet. Commerce stays blocked until those mechanisms are proven; synthetic signing keys exist only in local test/demo entry points and are not a public authentication fallback.
