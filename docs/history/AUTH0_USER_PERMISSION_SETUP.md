# Auth0 user and permission setup

> **Scope/status notice — 2026-10-03:** Historical shopper-role procedure. Current public MCP/UCP guest shopping needs no assigned catalog/commerce buyer role; use [guest acceptance](GUEST_SHOPPING_TEST.md). Auth0 permissions remain relevant to protected operator/admin actions. [Plan revision 4](../RETAIL_COMMERCE_MIDDLEWARE_PRODUCTION_PLAN.md) supersedes its required-shopper instructions.

This guide configures ShowMeOut catalog authorization. For the opt-in synthetic MCP commerce demo and its `commerce:write` permission, continue with [MCP_COMMERCE_TEST.md](MCP_COMMERCE_TEST.md).

## 1. Choose the public values

Keep one stable HTTPS origin while testing. Let:

```text
PUBLIC_ORIGIN = https://<your-public-host>
AUTH_ISSUER   = https://<your-tenant>.auth0.com/
API_IDENTIFIER = https://<your-public-host>/mcp
```

The API identifier must include `/mcp`, and the issuer must keep its trailing slash. Do not use a changing tunnel URL after registering the API unless you repeat the URL configuration below.

## 2. Create or update the Auth0 API

In Auth0 Dashboard:

1. Open **Applications → APIs**.
2. Create an API named `ShowMeOut MCP` if one does not already exist.
3. Set **Identifier** to the exact `API_IDENTIFIER` above.
4. Set **Signing Algorithm** to `RS256`.
5. In **RBAC Settings**, enable **Enable RBAC** and **Add Permissions in the Access Token**.
6. If the dashboard offers a token dialect, select the RFC 9068 authorization profile used by the existing ShowMeOut setup.
7. In **Permissions**, add:
   - `catalog:read` — read the catalog;
   - `catalog:write` — approve/import catalog data (operator-only).

Auth0 documents the RBAC token setting under **Applications → APIs → API → Settings → RBAC Settings**. The resulting token should contain a `permissions` array, while ShowMeOut also requires `catalog:read` in the space-separated `scope` claim.

## 3. Create the roles

Open **User Management → Roles** and create:

| Role | Permissions |
|---|---|
| `showmeout-catalog-reader` | `catalog:read` on `ShowMeOut MCP` |
| `showmeout-catalog-operator` | `catalog:read`, `catalog:write` on `ShowMeOut MCP` |

Assign permissions to a role from the role’s **Permissions → Add Permissions** action. Do not give `catalog:write` to the Claude shopper account.

## 4. Create the test users

Use **User Management → Users**:

1. Create or identify **User A — Catalog reader**.
2. Assign `showmeout-catalog-reader` to User A.
3. Create or identify **User B — No access** and assign no ShowMeOut role.
4. If operator behavior must be tested, create **User C — Operator** and assign `showmeout-catalog-operator`.

If using Google, sign in once through Auth0 first so the user appears in the tenant, then assign the role. Auth0’s dashboard exposes assigned roles on the user’s **Roles** tab.

## 5. Create the Claude application

Use a manually registered **Regular Web Application**:

1. Open **Applications → Applications → Create Application**.
2. Name it `ShowMeOut Claude Catalog`.
3. Choose **Regular Web Applications**.
4. In **Advanced Settings → Grant Types**, keep **Authorization Code** enabled. Enable refresh tokens/offline access if the tenant presents that option.
5. Add these exact Allowed Callback URLs:

```text
https://claude.ai/api/mcp/auth_callback
https://claude.com/api/mcp/auth_callback
```

6. Save the application.
7. Copy its **Client ID** and **Client Secret**. Keep the secret only in Claude’s connector settings; never put it in `.env`, source, tickets, or logs.

The callback URL must match exactly, including scheme, host, path, and trailing slash behavior.

## 6. Authorize the application to call the API

On the Claude application, open its **APIs** or **API Authorization** section:

1. Add the `ShowMeOut MCP` API.
2. Allow `catalog:read` for this application.
3. Do not grant `catalog:write` to the Claude shopper application.

For an operator application, authorize the same API with both catalog permissions. Keep this as a separate client ID.

## 7. Configure ShowMeOut locally

Copy `.env.example` to `.env`, then set only non-secret configuration like this:

```dotenv
PUBLIC_ORIGIN=https://<your-public-host>
AUTH_ISSUER=https://<your-tenant>.auth0.com/
AUTH_AUDIENCE=https://<your-public-host>/mcp
AUTH_CLIENT_IDS=<claude-client-id>,<operator-client-id>
```

`AUTH_CLIENT_IDS` is an allowlist of client IDs, not client secrets. Do not add the Claude secret to this file.

Start the local live stack and public tunnel using the project’s existing procedure in [AUTH0_CLAUDE_LIVE_CHECK.md](AUTH0_CLAUDE_LIVE_CHECK.md). If the public origin changes, update the API identifier, callback URLs, `AUTH_AUDIENCE`, and tunnel before testing again.

## 8. Connect Claude

In Claude:

1. Add a custom connector for `https://<your-public-host>/mcp`.
2. Open **Advanced settings**.
3. Enter the Claude application’s Client ID and Client Secret.
4. Connect and sign in as User A.
5. Approve `catalog:read`.
6. Search for `áo thun` and retrieve one product detail.
7. Disconnect and reconnect once to verify reauthorization/refresh behavior.

Use manual client credentials for this demo. Do not leave Advanced settings blank if the tenant’s dynamic client registration would produce a new client ID, because that ID will fail ShowMeOut’s `AUTH_CLIENT_IDS` allowlist.

## 9. Run the negative checks

Record results without recording tokens or secrets:

1. User B authenticates but receives `403` for catalog access because no role grants `catalog:read`.
2. A request with no/invalid/expired token receives `401`.
3. A token from a client ID absent from `AUTH_CLIENT_IDS` receives `401`.
4. User A’s token has the exact issuer, `/mcp` audience, `catalog:read` scope, and matching `client_id` or `azp`.
5. Remove User A’s role, reconnect, and confirm access is denied; restore the role afterward.

The local automated suite already covers the equivalent JWT, subject/client ownership, revocation, and recovery cases. This step proves the real Auth0 tenant and Claude client behave the same way.

## 10. Commerce handoff

The opt-in synthetic MCP demo now provisions a local `(subject, client)` commerce grant from a valid Auth0 token with `commerce:write`, while preserving locally revoked grants. Follow [MCP_COMMERCE_TEST.md](MCP_COMMERCE_TEST.md) for the buyer account, retailer tunnel and Claude test. UCP commerce remains unregistered.

## Official references

- Auth0 [RBAC permissions in access tokens](https://support.auth0.com/center/s/article/Adding-RBAC-Permissions-to-Access-Tokens)
- Auth0 [viewing roles assigned to users](https://auth0.com/docs/manage-users/access-control/configure-core-rbac/rbac-users/view-user-roles)
- Auth0 [Authorization Code flow for regular web apps](https://auth0.com/docs/get-started/authentication-and-authorization-flow/authorization-code-flow/add-login-auth-code-flow)
- Project-specific callback and acceptance checks: [AUTH0_CLAUDE_LIVE_CHECK.md](AUTH0_CLAUDE_LIVE_CHECK.md)
