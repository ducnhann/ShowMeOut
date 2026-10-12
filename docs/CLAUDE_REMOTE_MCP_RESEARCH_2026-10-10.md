# Claude remote MCP deployment research — 2026-10-10

Primary documentation checked on 2026-10-10. This note supports deploying ShowMeOut as a public remote MCP connector used in real Claude conversations. It is documentation research, not evidence that a deployment or Claude acceptance test has passed.

## Supported route and accounts

Claude supports remote custom connectors on Free, Pro, Max, Team and Enterprise; Free has one custom-connector slot. Remote connections originate from Anthropic's infrastructure even in Claude Desktop, so localhost, a private LAN or a VPN-only URL will not work. Team additions require Owner/Primary Owner; Enterprise also permits a custom role with Manage access to Libraries. After organization setup, members connect and enable the connector individually. [Claude Help: remote custom connectors](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp).

Host the MCP endpoint at a public HTTPS URL, such as `https://<deployment-host>/mcp`. Claude's official quickstart explicitly distinguishes local Claude Code testing from public HTTPS hosting for web, Desktop, mobile and Cowork. Passing a local CLI test alone does not establish those surfaces work. [Claude server quickstart](https://claude.com/docs/connectors/building/quickstart).

Use Streamable HTTP. Legacy HTTP+SSE is still supported but being deprecated. A custom connector can be added by URL without Anthropic review; directory publication is a separate distribution step. Claude supports tools, prompts, resources, and text/image results, but not resource subscriptions or sampling. Current documented web/Desktop limits are approximately 150,000 characters per tool result and 240 seconds per call; keep ordinary commerce calls far below them. [Build an MCP server for Claude](https://claude.com/docs/connectors/building).

## Authentication and guest-shopping implications

Authless servers are supported by default. Thus a bounded anonymous guest-shopping MVP does not require adding OAuth just to connect Claude. This is a deployment recommendation, not proof of adequate isolation: private cart/session access still requires ShowMeOut's own ownership controls, and a public endpoint needs abuse limits.

For account-bound operations, Claude supports OAuth DCR/CIMD. Hosted callback: `https://claude.ai/api/mcp/auth_callback`; support S256 PKCE, protected-resource discovery, token refresh and form-urlencoded token exchange. Discovery must identify the exact MCP URL. Initiating OAuth requires HTTP 401; a `WWW-Authenticate` header on HTTP 200 is ignored. Static API-key/request-header auth is beta for a limited set of organizations, and a shared key cannot identify an individual user. Do not assume it is available to this account. [Claude connector authentication](https://claude.com/docs/connectors/building/authentication).

The same authentication page documents outbound range `160.79.104.0/21`; verify the live IP reference before setting any firewall allowlist. IP allowlisting is reachability configuration, not buyer authentication. [Anthropic IP reference](https://platform.claude.com/docs/en/api/ip-addresses).

## Transport and deployment checks

The 2025-11-25 transport specification requires a single MCP endpoint for POST and GET. POST accepts JSON-RPC and responds with JSON or SSE; GET may return 405 when no standalone SSE stream exists. Validate a supplied Origin and reject an invalid one with 403. Preserve content types, Accept negotiation, protocol-version headers, and session headers where used through the reverse proxy. Session identifiers are optional; stateful transport requires secure IDs, expiration behavior, and client reconnect handling. A 405 from GET alone does not mean the server is broken. [MCP Streamable HTTP specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports).

Use the existing SDK transport rather than implementing MCP framing manually. Protocol/package migration should be driven by a demonstrated incompatibility, not merely a newer specification existing. This recommendation needs verification against ShowMeOut's actual deployment configuration.

## Real Claude acceptance test

Claude has no separate connector staging environment: test through a custom connector in the real client. A development tunnel is an official iteration option, but durable deployment needs a stable public URL. In Customize > Connectors, add the URL; select No sign in for the guest endpoint where offered. Then check Connected status, every advertised tool under Tool permissions, enable the connector with + > Connectors in a conversation, and make a real call. Confirm both Claude's result and server-side received arguments. [Test your connector](https://claude.com/docs/connectors/building/testing), [connector setup](https://support.claude.com/en/articles/11176164-use-connectors-to-extend-claude-s-capabilities).

Inference from this documented setup: Claude web itself is the MCP client; adding an authless connector does not require the developer to supply an Anthropic Messages API key. The user still needs a Claude account and available connector slot. Credentials required by a backend retailer or other downstream service remain a separate concern. [Connector setup](https://support.claude.com/en/articles/11176164-use-connectors-to-extend-claude-s-capabilities).

First exercise initialize, tools/list and tools/call with MCP Inspector, then verify the real shopping flow in Claude web and Desktop: list/search, guest session, own cart, voucher/error path, external hosted handoff, and final status after user confirmation. Also test another guest cannot access the first guest's resources, repeated requests do not duplicate checkout, and deployment restart/reconnect behavior. The latest Inspector docs require Node 22.19.0 or newer and offer `npx @modelcontextprotocol/inspector --server-url https://<host>/mcp --transport http`. This is tooling compatibility, not the app's Node runtime requirement. [MCP Inspector](https://modelcontextprotocol.io/docs/2026-07-28/tools/inspector).

## MCP Apps and commerce boundary

MCP Apps are optional UI supplied by the same server. Claude documents SDK helpers `registerAppTool`/`registerAppResource`; use a `ui://` HTML resource, tool `_meta.ui.resourceUri`, and MIME type `text/html;profile=mcp-app`. The official quickstart recommends the `ext-apps` 1.x line alongside MCP SDK 1.x, with a text fallback and narrowly declared CSP origins; production should bundle or self-host scripts. [MCP Apps quickstart](https://claude.com/docs/connectors/building/mcp-apps/quickstart).

Claude's `ui.domain` is the first 32 hexadecimal characters of the SHA-256 hash of the exact server URL, plus `.claudemcpcontent.com`. Changing the endpoint URL changes that value. Test the actual intended host rather than inferring rendering support from returned HTML. [MCP Apps getting started](https://claude.com/docs/connectors/building/mcp-apps/getting-started).

Interactive connectors are available across Claude web, Cowork, Desktop and mobile. However, Claude explicitly does not support purchases through third-party interactive connectors. Therefore do not promise payment inside a ShowMeOut MCP App. Keep final buyer confirmation/payment on the retailer's hosted site; an externally hosted checkout flow still needs real retailer integration and end-to-end validation. This architecture is an inference from the documented boundary, not an Anthropic approval of this particular product. [Interactive connectors](https://support.claude.com/en/articles/13454812-use-interactive-connectors-in-claude).

Directory review also rejects connectors that transfer money, cryptocurrency or financial assets. It requires narrow tool descriptions, read/write separation, annotations, validation, successful functional tests, and legitimately owned/proxied APIs. A private custom connector does not itself imply directory acceptance. [Connector pre-submission checklist](https://claude.com/docs/connectors/building/review-criteria).

## Scope recommendation and remaining proof

The user selected Claude web and currently has no VPS/hosting. First run the existing commerce backend locally, expose only the necessary public endpoints through temporary HTTPS tunneling, and record a real Claude web acceptance flow. Then move the passing service to persistent hosting with stable URLs for a hosted pilot. Temporary tunneling depends on the local machine and process remaining up; it is connection proof, not an always-on deployment. Do not choose or provision a hosting provider in this research.

Ship the existing tool-based remote commerce interface first. MCP Apps are optional later, and directory publication is unnecessary for URL installation. OAuth becomes necessary when the chosen release needs personal accounts rather than anonymous scoped sessions. No unrelated airline project is part of this deployment scope.

Publicly hosting a mock retailer proves a working remote integration and mock shopping flow, not a real purchase. Actual merchandise/payment requires a real retailer/provider, credentials and documented business operations. This research does not establish any of those integrations, hosting credentials, available Claude account controls, live connectivity, or production readiness.
