# Independent UCP catalog demo — Phase 2

For the combined local stack, [use one terminal](../README.md#one-terminal-development). `pnpm dev` starts the web agent before the live API. `pnpm dev:full` also opens the four public ngrok tunnels. The separate commands below are useful for debugging.

Current guest commerce is opt-in with `UCP_COMMERCE_DEMO=enabled`; follow [guest setup and acceptance](GUEST_SHOPPING_TEST.md). Shopper Auth0 is not required. This page covers the existing public catalog/forms and read-only CLI agent. [Plan revision 4](../RETAIL_COMMERCE_MIDDLEWARE_PRODUCTION_PLAN.md) adds integrated chat and both checkout journeys; native sandbox payment is not implemented. M2 retains direct retailer-cart/handoff; M4 adds native sandbox checkout as an alternative to hosted handoff. For current runtime/environment/setup boundaries and two-developer preparation, use [CONTRIBUTING.md](../CONTRIBUTING.md).

The ShowMeOut API publishes its business profile and generic read-only catalog over HTTPS. The separate demo client publishes a platform profile, discovers the business, negotiates the pinned catalog capabilities, and makes real UCP REST requests. Catalog reads and MCP connection need no shopper login or Auth0 token; admin routes remain protected. The planned UCP platform offers retailer-hosted checkout/handoff or native sandbox checkout. The current forms are not an exact Gemini UI or an approved consumer-shopping integration.

## Configure

In `.env`, set `PUBLIC_ORIGIN` to the API HTTPS URL, `CLIENT_ORIGIN` to the demo-client HTTPS URL, `BUSINESS_PROFILE_URL` to `${PUBLIC_ORIGIN}/.well-known/ucp`, and `UCP_PLATFORM_PROFILE_URL` to `${CLIENT_ORIGIN}/.well-known/ucp`. Do not leave spaces before values. Keep managed Auth0 configuration for operator/admin verification; the UCP catalog does not use `AUTH_UCP_AUDIENCE`, `UCP_CLIENT_ID`, or `UCP_CLIENT_SECRET`. MCP connector setup uses its URL only, without shopper OAuth credentials.

The API validates the independent platform profile during startup. Start the two public tunnels first, because each tunnel can obtain its HTTPS hostname before its local service is ready. With ngrok, run one terminal per tunnel:

```powershell
ngrok http 3100
ngrok http 3200
```

Copy the two HTTPS origins into `.env`, then use this order:

1. Set `PUBLIC_ORIGIN` to the API tunnel and `CLIENT_ORIGIN` to the client tunnel. Set `BUSINESS_PROFILE_URL=${PUBLIC_ORIGIN}/.well-known/ucp` and `UCP_PLATFORM_PROFILE_URL=${CLIENT_ORIGIN}/.well-known/ucp`.
2. Start `pnpm dev:ucp-client`. Its platform-profile endpoint works before the API is available.
3. Confirm the public client profile is live before starting the API:

   ```powershell
   curl.exe -i https://<client-tunnel>/.well-known/ucp
   ```

   Expect HTTP 200 and `content-type: application/json`.
4. Start `pnpm dev:live` (or `pnpm dev:api`). `dev:live` seeds the 30-product/60-variant synthetic catalog.
5. Confirm the public API publishes both routes:

   ```powershell
   curl.exe -i https://<api-tunnel>/.well-known/ucp
   curl.exe -i https://<api-tunnel>/mcp
   ```

   The UCP profile returns HTTP 200 JSON. MCP must not return a shopper OAuth challenge; a raw GET is not a complete MCP initialization and may return a transport error. `/health` reports `mcpAuth: "none"`; use an MCP client for connection/tool validation. Both processes and both tunnels must stay running.

If `pnpm dev:live` says `ucp_profile_response_rejected`, use the status/content type now included in that error. A refused connection or non-JSON response means the client tunnel is stopped, stale, or pointing at the wrong local port; start/restart the client tunnel and update both client URL variables before retrying. If `dev:live` says port 3100 is already in use, stop that old process first; the command does not hot-reload it.

Open the client URL and search `tee`. Open a product and expand **UCP protocol exchange** to inspect the profile, negotiated capabilities, request ID, and schema-valid response. No sign-in is needed. The API still checks the configured platform profile and UCP headers, but that profile URL is **not** caller authentication. Generic catalog data is public; request size, pagination, host checks, and rate limiting still apply. Do not put private prices or customer data in this public catalog.

## Own AI agent

Set `GEMINI_API_KEY` in `.env` (keep it private) and explicitly set `GEMINI_MODEL` to a currently available model with supported function calling, verified against the provider. The runtime now requires both settings and has no default model; `.env.example` leaves the model blank. Local injected-model tests do not verify provider availability. From a local terminal run:

`pnpm demo:agent -- "Find a blue T-shirt and tell me its price"`

The local model runner chooses a read-only search/detail tool, the tool makes the same independent UCP HTTP call, and the runner prints the UCP method/path/status to stderr before the model's answer. This uses the Gemini **API as our own agent's model**; it is not an integration with Gemini's consumer shopping surface. Do not expose the model runner publicly without authentication and spend controls.

The model-driven CLI agent remains read-only. Browser commerce is separately opt-in and uses guest ownership. The demo profile is pinned to UCP `2026-08-25`; Google-specific wire compatibility is outside the current delivery scope. Live model execution requires private provider configuration. Any future Google Merchant Center/onboarding work would need its own scope; model API access does not establish shopping-product approval.

### Provider verification boundary

Earlier dated model results remain in [implementation history](../HANDOFF.md); they do not establish current availability. This audit made no paid model call. Choose a current configured model and record its actual tool-call result instead of silently trusting an old default/fallback. Provider failure must produce an honest error, never fabricated catalog or commerce data.
