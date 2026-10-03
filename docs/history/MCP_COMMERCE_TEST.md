# Phase 3 MCP commerce demo test

Historical account-bound guide. The current guest runtime uses [GUEST_SHOPPING_TEST.md](GUEST_SHOPPING_TEST.md); it does not require the shopper permissions or UCP login setup below.


The Phase 2 MCP and UCP catalog routes are already verified. This is the first externally testable Phase 3 interface. It uses the synthetic retailer only. UCP commerce remains a separate Phase 4 task.

## Setup once in Auth0

1. On the existing ShowMeOut MCP API (`https://<api-origin>/mcp`), add the permission `commerce:write`. Keep API RBAC and **Add Permissions in the Access Token** enabled.
2. Create a `showmeout-commerce-demo` role with `catalog:read` and `commerce:write` for that API. Assign it only to the Auth0 user who will test checkout. Keep a second test user without this role.
3. Under **Applications → Applications → [existing Claude application] → APIs**, edit the ShowMeOut API's **User-Delegated Access** and allow `commerce:write` as well as `catalog:read`. This is a user-delegated grant, not a machine-to-machine client-credentials grant. Reconnect Claude so it requests a fresh token. The server requires both `scope` and `permissions` claims to include `commerce:write`.
4. Find the test user's exact Auth0 **User ID** under **User Management → Users**. This is the token `sub`, such as `google-oauth2|...`; it is not the email address.

The API creates the local `(subject, client)` commerce grant only when a valid Auth0 token carries `commerce:write`. An existing locally revoked grant remains revoked. The single configured buyer subject is the only one offered commerce tools in this pilot.

## Local `.env`

Add these lines to the ignored `.env` file:

```dotenv
MCP_COMMERCE_DEMO=enabled
RETAILER_HOSTED_ORIGIN=https://<retailer-tunnel>
DEMO_BUYER_SUBJECT=<exact-Auth0-User-ID>
DEMO_BUYER_SECRET=<random-64-character-hex-value>
```

Any visual separator in `.env` must start with `#`. A bare line of dashes is parsed as part of the next variable name by Node and can silently prevent `MCP_COMMERCE_DEMO` from loading.

Generate the buyer secret locally in PowerShell, then paste its result into `.env` without sharing it in a chat or screenshot:

```powershell
[Convert]::ToHexString([System.Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLowerInvariant()
```

The buyer secret is a separate synthetic retailer login credential. Its plaintext stays in the ignored local `.env`; the retailer stores only its hash. The current `dev:live` runner creates a fresh disposable database each time, so it seeds this buyer on each start.

Keep `pnpm dev:live` running from cart creation through voucher and checkout. Restarting it creates empty retailer and middleware databases, so prior cart and operation IDs no longer belong to the active session. If `execute_mutation` returns `unknown_outcome`, do not treat a cart ID stated in Claude's prose as confirmed; call `recent_operations` and `recover_mutation` with the returned operation ID.

## Start all three public routes

The existing API and UCP client tunnels still serve ports 3100 and 3200. Add a third HTTPS tunnel to the hosted retailer on port 3101. Its current HTTPS origin goes in `RETAILER_HOSTED_ORIGIN`.

1. Start the three tunnels: 3100 API, 3200 UCP client, 3101 hosted retailer.
2. Start `pnpm dev:ucp-client` and verify its public `/.well-known/ucp` returns JSON.
3. Stop any old `dev:live` process, then start `pnpm dev:live` with the new `.env`. The commerce demo will bind the retailer to `127.0.0.1:3101` and the API to `127.0.0.1:3100`.
4. Verify `https://<api-origin>/health` reports `commerce: demo_enabled`. The Auth0 issuer, audience and existing Claude client ID remain those used for catalog testing.

The hosted retailer tunnel is for the browser confirmation page. Do not point `RETAILER_ORIGIN` or expose the retailer bearer token through Claude.

## Test in Claude

Disconnect and reconnect the ShowMeOut connector after the Auth0 permission and server changes. The configured buyer should see the two catalog tools plus these seven commerce tools:

`prepare_mutation`, `execute_mutation`, `recover_mutation`, `get_operation`, `recent_operations`, `get_cart`, `get_checkout`.

Ask Claude to search for a shirt, then:

1. Prepare and execute `create_cart` with a **canonical variant UUID** returned by `search_products` or `get_product`. Preparation alone must not create a cart.
2. Read the cart. Prepare/execute `set_vouchers` with `SAVE10` and optionally an invalid code to see the retailer's feedback.
3. Prepare/execute `create_checkout` using the cart's latest `revision`. The result contains a single-use `continueUrl`.
4. Open the URL yourself in a browser. Enter the exact `DEMO_BUYER_SUBJECT` and `DEMO_BUYER_SECRET` from your local `.env`, review the amount and confirm once. Do not paste the secret into Claude.
5. Ask Claude to call `get_checkout` for the checkout ID. It should report a retailer-confirmed `placed` order. Repeated confirmation does not create a second order.
6. Test reconnect/recovery with `recent_operations`, `get_operation` and `recover_mutation`. If an execute result is `unknown_outcome`, recover the same operation ID; do not prepare a new mutation.

With the second Auth0 user, reconnect and confirm that only the two catalog tools appear. Removing the demo role from the buyer and reconnecting should likewise hide commerce tools; previously issued tokens can remain valid until expiry.

Record redacted tool names, outcome states, order count and denial results. Do not record access tokens, client secrets, buyer secret, continuation token or full checkout URL.

## What this proves

The local integration suite already tests the MCP transport through hosted confirmation and order polling with synthetic credentials. Your Claude test proves the actual Auth0 and connector path. UCP cart and checkout schemas, independent client journaling and Google distribution remain outside this Phase 3 check.
