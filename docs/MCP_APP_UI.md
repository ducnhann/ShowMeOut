# ShowMeOut MCP App view

This document describes the view layer that runs inside Claude's chat frame and how to try it without Claude. The retailer, cart and checkout live in the shared commerce core; the view is only a screen on top of that core.

## Files

| File | Role |
|---|---|
| `apps/api/mcp-app.ts` | Registers the `ui://` resource (mime `text/html;profile=mcp-app`), `_meta.ui.csp`, and the `structuredContent` schema of every tool that has a view. |
| `apps/api/mcp-app-view.ts` | One self-contained HTML page (CSS + script, no external script, no network calls). Every string from the retailer goes into `textContent`. |
| `apps/api/mcp-commerce.ts` | The shopping tools the view calls through the host. |
| `scripts/view-playground.ts` | Local test host (`pnpm dev:view`): renders the view in a sandboxed iframe, answers JSON-RPC and logs events. |
| `tests/mcp-app-view.test.ts` | Runs the view's real script against a fake DOM and a fake host. |

## One frame: search inside the view

Every time Claude calls `search_products`, the host adds a new frame to the chat. So that the shopper works in one frame only, the view has a **Search products** box (on the Shop page and above the results) and, under it, one list of the shop's six categories in cells of equal size (the same on every shop screen). Tapping a category turns that filter on or off; typing new words drops the filter and searches the whole shop. A search in the view is a `tool_call` to `search_products` itself (several kinds separated by commas, for example "tee, jeans", go into `queries`), and its result replaces the current screen instead of adding a frame. With no results the view says "No matching products for ..." and stops; it does not try other words on its own. The server also tells Claude (in its instructions, the tool description, and a `notice` field inside the empty result itself, because a host may pass only the structured data to the model) to report an empty search and stop, and not to call `search_products` again just to refresh results. The card is entirely in Vietnamese or English: the `language` Claude passes, else the shopper's own words (`packages/contracts/written-language.ts`), else the host's locale. The Vietnamese texts are in `apps/api/mcp-app-view-vi.ts`; a test fails when one is missing.

## How search matches

A term matches only the start of a word of the product name, colour or size (accents removed, case ignored), so "tee" matches "Blue tee" but not "street-style" or "steel". Earlier the catalog matched substrings across the retailer's variant id as well, and that id ends with the seller code (`~street-style`), so a search could return every product of one seller. Vietnamese product words are translated to the catalog's words first (`packages/contracts/vietnamese-search.ts`), with or without accents: "áo thun" finds tees and also titles written "Áo thun". The rule lives in `packages/contracts/search.ts` and is shared by `searchCatalog` (MCP) and `/ucp/catalog/search`. Imported data does not need re-importing because the rule is in the query.

## Three kinds of events between view and host

The view calls no retailer and no other API. Everything that leaves the iframe goes through `postMessage` using MCP Apps JSON-RPC (version 2026-01-26), grouped into three kinds:

| Kind | Purpose | Actual messages | Examples in the view |
|---|---|---|---|
| `notification` | Changes only local view state; nothing is sent out. | (none), plus `ui/notifications/size-changed` and `ui/notifications/initialized`, which tell the host the size and state | pick a size, a seller, a quantity, open/close the large picture |
| `tool_call` | Asks the host to run an MCP tool and return its result. | `tools/call` | `get_active_cart`, `prepare_mutation` + `execute_mutation` when **Add to cart** or **Check out** is pressed |
| `prompt` | Asks the host to send a natural-language message on the shopper's behalf. | `ui/message` | only when the host does not let the view run tools, or when Claude needs to take over |

In `mcp-app-view.ts` these three kinds are the `events` object (`events.notification`, `events.tool_call`, `events.prompt`); no other view code calls `postMessage`.

The other direction (host → view, "state hydration"): `ui/notifications/tool-input` (the arguments of the running tool, to show "Searching for ..."), `ui/notifications/tool-result` (the `structuredContent` result), `ui/notifications/host-context-changed` (light/dark), `ui/notifications/tool-cancelled`.

Besides these, the view uses `ui/open-link` (opens the retailer's confirmation page, https only) and `ui/update-model-context` (tells Claude the current cart and session so the next chat turn works on the same cart).

## About the `@modelcontextprotocol/ext-apps` package

The repo uses a hand-written bridge that follows the specification (resource, `_meta.ui`, `ui/initialize`, `tools/call`, `ui/message`). The `@modelcontextprotocol/ext-apps` package is not added yet because the view is a single HTML page with no build step, while the package targets bundled views, and installing it needs `pnpm add` on a networked machine together with `pnpm check` and `pnpm test`, which was not possible in that session. To switch: add a bundling step for the view (for example Vite with a single-file output), use the package's `App` in place of `request`/`notify`, and use `registerAppTool`/`registerAppResource` in `mcp-app.ts`. The current behaviour and tests are the reference.

## Design

A compact interface with little decoration; yellow is used only for small accents (the count on the Cart button, the selected seller, the order-placed tick):

- The cart reads like a bill: one block per seller with a bold rule, thin rules between lines, a dotted rule above the totals.
- Sizes are plain text buttons; the selected size has a bold border.
- Product cards in the horizontal rows have their own border and background: a square picture with a thin border, a name of at most two lines, a colour dot with the colour name, the price (with a small "From" when sellers price differently), and the seller below a thin rule; cards share one height and the thin horizontal scrollbar suits the dark theme.
- Detail screen: the product picture is shown whole (`object-fit: contain`, square, at most 340 px, centred) so it is never cropped or blown up in a wide frame. Tapping the picture opens a large viewer inside the frame (`role=dialog`, `aria-modal`); it closes with the **Close** button, Esc or a tap on the dark backdrop, and focus returns to the picture. This is the `zoom` `notification` event; nothing is sent out and nothing more is loaded from the network.
- The main buttons are ink coloured. Every screen (detail, cart, empty cart, checkout, done, operation result, error) has a **Back to shop** button: back to the products just viewed, or to the Shop page when there is no list yet.
- Colours: indigo ink `#18213b`, green-tinted off-white paper `#f4f6f5`, yellow `#f6c945`, red `#c23b22` (errors), green `#17794f` (success); the dark theme swaps ink and paper.
- Type: the system font (the view may not load external fonts because the CSP allows no network), weight 800 for emphasis, slightly negative letter spacing on headings, and `tabular-nums` for prices.
- Works from 320 px wide; keyboard focus is clearly visible.

## Trying it

```
node --experimental-transform-types --test tests/mcp-app-view.test.ts tests/search-match.test.ts   # view tests, no database needed
pnpm dev:view                                                           # open http://127.0.0.1:4179/
```

The `dev:view` page has three scenarios (search tops and pants, one product detail, empty cart), a light/dark toggle, widths of 320/420/640, a log of the events the view sends to the host (coloured by `notification` / `tool_call` / `prompt`), a panel of "messages the view asks the host to send" and a box with the context shared with the model. This host:

- accepts messages only from the iframe it created (`event.source`), and the iframe has `sandbox="allow-scripts"` (not same-origin);
- lets the view run only the tools on its allow list; other tools are refused with `-32601` and shown as "blocked" in the log;
- uses a fake retailer inside the page, so its amounts are not a real retailer's; checkout links are not opened.

The playground does not replace a test on real Claude: it cannot check Claude's CSP, the card size in the chat, or pictures through a tunnel.
