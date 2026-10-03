# Operator Auth0 configuration

Auth0 protects /admin actions. Public MCP/catalog and guest commerce need no shopper OAuth credentials; connect Claude using the MCP URL only. Current shopper setup is [guest acceptance](GUEST_SHOPPING_TEST.md).

The existing API startup still requires PUBLIC_ORIGIN (HTTPS), AUTH_ISSUER, AUTH_AUDIENCE equal to public origin plus /mcp, and nonempty AUTH_CLIENT_IDS. This audience coupling is current implementation behavior, despite admin-only authorization. Configure the operator token with the expected issuer/audience/client, expiry, scope and signed permissions; catalog:write authorizes protected mapping/import/control actions. Local synthetic-key tests do not prove managed-provider configuration or revocation.

[CONTRIBUTING](../CONTRIBUTING.md) owns environment/service setup. Verify authorized and denied admin requests with the actual provider before claiming operator acceptance. Keep tokens/client secrets private. Prior Claude OAuth callbacks, shopper roles and registration walkthroughs are [historical](history/README.md), not current connector instructions.
