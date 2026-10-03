# Operator authentication and historical MCP setup

Current scope: Auth0 protects operator/admin actions only. Public MCP connection, catalog and guest shopping require no Auth0 login. The MCP connector setup below is historical; use [GUEST_SHOPPING_TEST.md](GUEST_SHOPPING_TEST.md) and leave connector OAuth credentials empty. Existing Auth0 API/audience configuration remains for operator token validation.


The synthetic pilot uses **Auth0**. Its official MCP authorization documentation covers resource identifiers, discovery and client registration. The user configured a development tenant and ngrok origin; no production deployment has been created.

The remaining sections record the earlier account-bound MCP setup and are historical. Do not follow them to add shopper OAuth credentials to the current connector. Use [guest acceptance](GUEST_SHOPPING_TEST.md) for current connection checks and [plan revision 4](../RETAIL_COMMERCE_MIDDLEWARE_PRODUCTION_PLAN.md) for future UI/checkout scope. Operator issuer, audience, authorized clients and permissions still need valid managed-provider configuration.

Use the current [Auth0 MCP authorization guide](https://auth0.com/ai/docs/mcp/get-started/authorization-for-your-mcp-server) and [client registration guide](https://auth0.com/ai/docs/mcp/guides/registering-your-mcp-client-application) when configuring the account. These are setup references, not evidence that our integration has passed.

## Configuration checklist

1. Create a development tenant and choose a stable public HTTPS hostname for the API.
2. Enable the Resource Parameter Compatibility Profile and Include Issuer in Authorization Responses settings described in the guide. Configure the intended login connection for the selected client.
3. Register the MCP API with its exact public `/mcp` URL as identifier, RS256 signing, and the documented RFC 9068 authorization token profile. Define `catalog:read` and `catalog:write` permissions. In API Settings → RBAC Settings, enable **Enable RBAC** and **Add Permissions in the Access Token**.
4. Register the intended MCP client using a method supported by both Auth0 and the actual Claude client. Follow the provider's callback validation instructions; do not guess callback URLs or enable unrestricted registration.

The following settings are specific to this implementation:

| Environment variable | Value |
|---|---|
| `PUBLIC_ORIGIN` | Public HTTPS origin, without a path |
| `AUTH_ISSUER` | Exact tenant issuer URL, including its trailing slash |
| `AUTH_AUDIENCE` | Exact public origin plus `/mcp` |
| `AUTH_CLIENT_IDS` | Comma-separated allowlist of the verified clients' token client identifiers |

Give the Claude test user `catalog:read` only. Reserve `catalog:write` for a separate approved operator/client. This server checks both the requested `scope` and the signed-in user's `permissions` claim, plus issuer, audience, expiry and client binding. Tokens and secrets must not be pasted into tickets, transcripts or source files.

## Acceptance still required

Deploy the loopback API behind TLS, preserve its Host header, then verify protected-resource discovery, login and catalog tools from the user's actual Claude account. Record redacted evidence of the client identifier, granted scopes, successful search and denied unauthorized requests. Test two users, two clients, rejected cross-client tokens and insufficient scopes.

The local RSA-token tests prove verifier behavior only. They do not prove provider registration, Claude compatibility, user-to-grant ownership, revocation or consent. Hosted retailer continuation is implemented locally, but real grant ownership and revocation still need Auth0/Claude evidence before any commerce tools may be enabled. If the selected Claude/Auth0 combination cannot complete authorization, keep that gate open and resolve the contract first.
