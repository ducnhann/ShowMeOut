# Auth0–Claude live authorization check

> **Scope/status notice — 2026-10-03:** Historical account-bound MCP procedure, superseded by public MCP and [guest acceptance](GUEST_SHOPPING_TEST.md). Do not register shopper OAuth credentials for the current connector. Operator/admin managed authentication is separate; [plan revision 4](../RETAIL_COMMERCE_MIDDLEWARE_PRODUCTION_PLAN.md) governs future scope.

Checked on 2026-09-23 against the public ShowMeOut URL and current first-party documentation.

## Recommended registration path

Use the existing Auth0 application as a **manually registered Regular Web Application**, then enter its client ID and client secret in Claude's custom connector **Advanced settings**. This matches the server's current `AUTH_CLIENT_IDS` allowlist.

Configure that Auth0 application with:

- Allowed Callback URLs: `https://claude.ai/api/mcp/auth_callback`
- Also allow `https://claude.com/api/mcp/auth_callback` for Anthropic's announced future callback migration.
- Grant type: Authorization Code; refresh token support is recommended for a durable connection.
- API user-delegated access: `catalog:read` for `https://slicing-curry-viewpoint.ngrok-free.dev/mcp`.

Keep this server configuration:

```dotenv
PUBLIC_ORIGIN=https://slicing-curry-viewpoint.ngrok-free.dev
AUTH_ISSUER=https://dev-server-showmeout.au.auth0.com/
AUTH_AUDIENCE=https://slicing-curry-viewpoint.ngrok-free.dev/mcp
AUTH_CLIENT_IDS=<the exact Client ID shown by your Auth0 application>
```

The client secret belongs only in Claude's connector configuration. Do not add it to ShowMeOut's `.env`, source files, logs, or this document.

### If Auth0 logs `Unknown client`

The `client_id` in the Auth0 event must be the registered Auth0 application ID currently shown in your Auth0 dashboard. An event containing an ID that is not present under **Applications**, such as `DBboHE3p65lXFq1VIhG5OeY6ufQqqu2H`, means Claude used its DCR/default client path or an unsaved Advanced setting. Do not add an unregistered event ID to `AUTH_CLIENT_IDS`; enter the registered application ID **and its client secret** in Claude's Advanced settings, save the connector, and retry.

Claude also supports Dynamic Client Registration (DCR). The live Auth0 metadata advertises `https://dev-server-showmeout.au.auth0.com/oidc/register`, so leaving Claude's Advanced settings blank makes DCR possible. Do not use that path with the current code: Auth0 will assign Claude a new `tpc_...` client ID, while ShowMeOut accepts only IDs listed in `AUTH_CLIENT_IDS`. [Anthropic supports both DCR and user-supplied client credentials](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp), and [Auth0 supports manual or dynamic MCP client registration](https://auth0.com/ai/docs/mcp/guides/registering-your-mcp-client-application).

## Auth0 access configuration

The test user's role must contain `catalog:read`, and the role must be assigned to the Google user. If the user does not yet appear under **User Management → Users**, sign in once through Auth0, then assign the role.

For the API/resource server:

- Identifier: `https://slicing-curry-viewpoint.ngrok-free.dev/mcp`
- Signing algorithm: RS256
- Token dialect: `rfc9068_profile_authz`
- Authorization policies/RBAC: enabled
- Permission: `catalog:read`

Auth0's MCP guide uses `rfc9068_profile_authz` so the token includes RBAC permissions. ShowMeOut currently authorizes from the token's space-separated `scope` claim, so the issued token must contain `catalog:read` in `scope`; a `permissions` array alone is insufficient for this implementation. With RBAC enabled, Auth0 defines `scope` as the intersection of requested permissions and permissions assigned to the user. Verify the actual token rather than assuming the role assignment worked. See [Auth0's MCP authorization guide](https://auth0.com/ai/docs/mcp/get-started/authorization-for-your-mcp-server) and [Auth0 RBAC token behavior](https://auth0.com/docs/get-started/apis/enable-role-based-access-control-for-apis).

If the application is configured as third-party, it also needs an explicit user-delegated API grant for `catalog:read`, and its login connection must remain domain-level. Auth0 documents those controls in [Manual CIMD registration](https://auth0.com/ai/docs/mcp/guides/registering-your-mcp-client-application/manual-cimd-registration). Manual CIMD is Auth0's production recommendation, but it is not needed for this temporary demo because Claude accepts a manual client ID and secret.

## Discovery requirements and current results

The MCP server is a resource server; Auth0 is the authorization server. The MCP specification requires protected-resource discovery, Auth0 discovery, PKCE, the OAuth `resource` parameter, and audience validation. See the [MCP 2025-06-18 authorization specification](https://modelcontextprotocol.io/specification/2025-06-18/basic/authorization) supported by Claude and the newer [2025-11-25 authorization specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization).

Current public observations:

| Check | Expected | Observed 2026-09-23 |
|---|---|---|
| `GET /.well-known/oauth-protected-resource/mcp` | Exact resource, Auth0 issuer, `catalog:read` | Pass |
| Auth0 `/.well-known/oauth-authorization-server` | Matching issuer, authorize/token/JWKS endpoints, S256 PKCE | Pass |
| Auth0 client callback | Exact Claude callback accepted | Fail: `Callback URL mismatch` |
| `GET /health` | HTTP 200 | Pass |
| `GET /ready` | HTTP 200 | Pass after starting `pnpm dev:live` |
| Unauthenticated `GET` or `POST /mcp` | HTTP 401 plus `WWW-Authenticate` discovery challenge | Pass after request-boundary fix |

The protected-resource response currently is:

```json
{
  "resource": "https://slicing-curry-viewpoint.ngrok-free.dev/mcp",
  "authorization_servers": ["https://dev-server-showmeout.au.auth0.com/"],
  "scopes_supported": ["catalog:read"],
  "bearer_methods_supported": ["header"]
}
```

Discovery, service readiness and the OAuth challenge are now correct. Claude cannot complete authorization until the callback URL is allowed in the Auth0 application.

## Exact acceptance checks

Run these without copying any access token into a terminal transcript or document:

```powershell
curl.exe -i https://slicing-curry-viewpoint.ngrok-free.dev/health
curl.exe -i https://slicing-curry-viewpoint.ngrok-free.dev/ready
curl.exe -i https://slicing-curry-viewpoint.ngrok-free.dev/.well-known/oauth-protected-resource/mcp
curl.exe -i https://dev-server-showmeout.au.auth0.com/.well-known/oauth-authorization-server
curl.exe -i https://slicing-curry-viewpoint.ngrok-free.dev/mcp
```

The last command must return `401`, with a header equivalent to:

```http
WWW-Authenticate: Bearer resource_metadata="https://slicing-curry-viewpoint.ngrok-free.dev/.well-known/oauth-protected-resource/mcp"
```

Then in Claude:

1. Add `https://slicing-curry-viewpoint.ngrok-free.dev/mcp` as a custom connector.
2. Open Advanced settings and enter the Auth0 application client ID and secret.
3. Connect, sign in with the role-assigned Google test user, and approve `catalog:read`.
4. Confirm Claude lists `search_products` and `get_product`.
5. Ask Claude to search for the synthetic product and retrieve one returned product ID.
6. Disconnect and reconnect once to confirm token refresh/re-authorization behavior.
7. Repeat with a user lacking the role; authentication may succeed, but access must be denied for missing `catalog:read`.

Acceptance requires all of the following:

- Token `iss` exactly matches the Auth0 issuer.
- Token `aud` contains the exact `/mcp` URL.
- Token `scope` contains `catalog:read`.
- Token `client_id` or `azp` equals the configured `AUTH_CLIENT_IDS` entry.
- Missing/invalid/expired tokens return 401.
- Insufficient scope returns 403.
- No access token or client secret is logged.

## Repository mismatch to keep visible

`AUTH_CLIENT_IDS` is an extra server policy, not an MCP OAuth discovery requirement. It is safe with a pre-registered Claude client, but it conflicts with open DCR because every dynamically registered client receives a different ID. Keep the allowlist and use Claude's Advanced settings for this demo. If the product later accepts arbitrary MCP clients through DCR, replace the static allowlist with an explicit client-registration trust policy and tests; do not simply accept every `client_id`.
