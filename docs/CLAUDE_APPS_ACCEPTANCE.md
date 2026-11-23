# Testing MCP Apps on real Claude

Goal: find out whether the MCP Apps interface (product cards, cart, the button that moves to the checkout page) works on real Claude, and how far the host supports it. All data is synthetic and no money is taken.

## Preparation (once)

1. Install `cloudflared` (free tunnel, no account needed): `winget install --id Cloudflare.cloudflared`, then open a new terminal.
2. You need a Claude account that supports custom connectors (claude.ai on the web). If *Settings > Connectors > Add custom connector* does not appear, note which plan you are on and report it.

## Run

```
pnpm dev:claude
```

This opens 2 HTTPS tunnels (API 3100 and retailer 3101), starts a temporary stack with guest MCP enabled, then checks the public addresses itself. When you see 4 `PASS` lines and the line `Ready for Claude`, it is ready. If there is a `FAIL`, stop and paste the whole `=== Public endpoint check ===` block to me.

Every new run changes the tunnel addresses, so the connector has to be added again. While it runs, these 2 addresses are public (synthetic data only). Press Ctrl+C to stop everything.

## Connect to Claude

Claude > Settings > Connectors > Add custom connector. Paste `<API origin>/mcp` (the script prints it) and leave the OAuth fields empty. Open a new conversation and enable this connector.

## Test steps

Record each step as **Yes / No / Partly** with a screenshot (cover `continueUrl` and every `shoppingSession`).

| # | You send to Claude | Expected if the host fully supports it | Record |
|---|---|---|---|
| A | "Find me a tee" | Claude calls `search_products`; **product cards** appear in the chat (not just text) | Do the cards appear? Or only JSON/description text? |
| B | Tick 1 product, change the quantity, press **Add to cart** | **No message appears in the chat.** The view itself calls `start_shopping_session`, `prepare_mutation`, `execute_mutation` through the host and shows the **cart** right in the card. `+`/`−`/Remove change quantities in place | Does the cart appear without a message? If the card says "This host does not let the view act directly", the host does not forward `tools/call` from the view: record it; the view has fallen back to sending a message (ui/message) or a text box to copy |
| C | In the cart card: enter the code `SAVE10`, press **Apply**, then **Create checkout** | The cart shows the code accepted, then a **checkout** card with the button "Open the retailer's confirmation page", still with no message | Does the button open the retailer page (ui/open-link)? If not, is the URL shown to click by hand? |
| D | On the retailer page, fill in **fake** details and confirm; back in chat: "Check my order" | Claude calls `get_checkout`; the card shows the completed status and the order number | Are the status and order number right? Does the total match the retailer page? |
| E | Switch light/dark, narrow the window (or use the mobile app if available) | The view is readable and does not overflow sideways | Any display problems? |
| F | Ask Claude to read a cart with a wrong or expired `shoppingSession` | The card shows "Could not complete" with an explanation, not "This result has no view yet" | Does the error card appear? Does the log have the matching `toolErrors` line? |

## Good to know when reading the results

- Claude does not allow buying directly inside an interactive connector; checkout always ends on the retailer page. That is by design, not a bug.
- `shoppingSession` still appears in the tool calls that Claude shows in your own conversation. The card view does not contain it. When sharing screenshots with others, cover the tool-call part.
- If step A shows only text and no card, this host does not use the MCP Apps view yet. Try another surface (for example Claude desktop) before concluding.
- A shopping session started by the view lives only in the card's memory and is shared with Claude through `ui/update-model-context` (if the host supports it). If in a later step you ask Claude to show the cart and Claude does not know which cart, the host does not support this context yet: record it.
- If a tool reports `ownership_denied` or `shopping_session_required`, Claude used the wrong session: send "reuse the current shopping session".

## Send back to me

- The `=== Public endpoint check ===` block.
- The JSON log lines in the terminal (one line per request: route, response code, time, `id`, tool name, error code). The log contains no tool arguments, `shoppingSession`, query or retailer URL, so it can be pasted as is. The `id` matches the response's `x-request-id` header.
- The filled A–E table (Yes / No / Partly) and screenshots with private details covered.
- Any error message in the terminal running `pnpm dev:claude`.

From these results I will fix the view (for example remove or change a button if the host does not support `ui/message` or `ui/open-link`) and update the status in the architecture documents.

## Run 1 results — 2026-10-12

Host: Claude web (claude.ai in the browser), custom connector without OAuth, through the 2 Quick Tunnels of `pnpm dev:claude`. Synthetic data, no money taken. A and C ran on `df6a662`; B, D, E were re-run after fixes, on the code of `5377c14`.

| # | Result | Notes |
|---|---|---|
| A | Yes | Claude called `search_products` and product cards appeared in the chat. A generic prompt ("Find me a tee") sometimes made Claude ask a question back instead of calling the tool; naming the connector made it call correctly. |
| B | Yes | The first time 2 carts appeared: the button's message asked to "view the cart", so Claude called `get_cart` again after `execute_mutation`. Fixed; the re-run showed only 1 cart. |
| C | Yes | The SAVE10 code was accepted; the checkout card had the button to open the retailer page. |
| D | Yes | The first time, the buttons on the retailer page returned `{"error":"origin_denied"}`: `Referrer-Policy: no-referrer` made the browser send `Origin: null` on a same-origin form submit. Changed to `same-origin`; the re-run confirmed the order and the completed status in the chat. |
| E | Yes | Light/dark and a narrow window were readable, with no sideways overflow. |

Further fixes in this run (`5377c14`): `GET`/`DELETE /mcp` return 405 straight away (the stateless transport has no SSE/session; GET hanging made connections through the Quick Tunnel unreliable, and DELETE with an empty JSON header returned 400); `dev:claude` finds `cloudflared` in the default install folder and stops early if port 3100/3101 is busy. After the fixes: `pnpm check` passed, `pnpm test` 70/70.

Limits of the evidence: the results were observed by the tester in Claude and reported back; screenshots are not stored in the repo. The API did not log requests yet (`logger: false`), so on the server side there are only cloudflared's response-code counters, not a list of tool calls. The order count in the retailer database was not cross-checked; the `dev:claude` stack is temporary and its data is lost when it stops. Not tried: Claude desktop/mobile, two parallel guests, or recovery on real Claude. The retailer tunnel still exposes the whole of port 3101 (internal routes are protected only by a bearer token).

## Run 2 — the view acts directly (not yet tried on real Claude)

Change: pressing in the card no longer sends a message asking Claude. The view asks the host to forward `tools/call` to the existing MCP tools (`prepare_mutation` then `execute_mutation`, one `operationId` per operation; `recover_mutation` when the outcome is unknown), so idempotency and session ownership stay the same. Cart lines now also carry `catalogId` (the canonical catalog id) to send `replace_cart`.

Checked: 7 view tests (fake host in Node) and one real Chromium run with a fake host that has an in-memory retailer (add to cart, +, merge products, voucher, create checkout, and the branch where the host does not support `tools/call`). Not checked: whether Claude web forwards `tools/call` from the view. If not, the view falls back to `ui/message` and then the text box as before. Fill in the A–F table above again for this run.

## Run 3 — one session, one cart (not yet tried on real Claude)

Problem: every tool result is its own view frame; a frame that did not know Claude's session opened a new session, and a frame that had not seen a cart called `create_cart`, so one shopping trip could end up with several carts.

Changes:

- `search_products` and `get_product` accept an optional `shoppingSession` (only when guest commerce is enabled). The server only checks that the session is still valid and does not return it; the catalog result is the same with or without it. The view takes the session from the tool input, so it shares the session with Claude.
- The server instructions and tool descriptions ask Claude to call `start_shopping_session` once, reuse that session for every tool, and read `get_active_cart` before adding.
- The read-only tool `get_active_cart`: the session's open cart, read from the retailer (or `cart: null`). A cart that has moved to checkout or been cancelled no longer counts as open.
- `prepare_mutation` refuses `create_cart` with the code `active_cart_exists` (409) when the session already has an open cart; resending the same old `operationId` is still answered as before. This rule applies only to MCP; UCP is unchanged (the retailer still allows only one open cart per owner, as before).
- "Add to cart" always calls `get_active_cart` first: if there is a cart, `replace_cart` merges the old lines with the new ones; otherwise `create_cart`. On `revision_conflict` or `active_cart_exists` it re-reads and retries at most 2 times, each time with a new `operationId` (the previous one was confirmed failed by the retailer, so nothing is sent twice). A quantity edit/remove that hits `revision_conflict` reloads the cart and asks the user to try again.
- `search_products` accepts `queries` (1–5) in place of `query`: one call, one result grouped by query; the card shows each group but with one shared selection and one "Add to cart" button.

Checked by tests: 10 view tests (fake host in Node) and `tests/mcp-single-cart.test.ts` (PostgreSQL + HTTP retailer + the official MCP client): search "tee" and "jeans" in one call, add both into exactly one cart with 2 lines, a second `create_cart` is refused without the retailer creating a new cart, another session does not see this cart, and after checkout there is no open cart. Not checked: whether real Claude calls `start_shopping_session` before searching and passes the session into `search_products` as instructed; if Claude searches without passing the session, that view frame still opens its own session (then Claude and that frame have two different carts).

Extra test table for this run:

| # | You send to Claude | Expected |
|---|---|---|
| G | "Find tees and jeans" | One `search_products` call with `queries`, one card with 2 groups |
| H | Pick 1 tee and 1 pair of jeans in the card, press **Add to cart** | One cart with 2 lines; the log has `get_active_cart` then `prepare_mutation` |
| I | Send "find some socks too", pick in the new card, press **Add to cart** | Still the old cart, now 3 lines (no second cart) |
| J | Ask Claude to "create a new cart with 1 polo shirt" when a cart already exists | Claude gets `active_cart_exists` and merges into the existing cart |

## Run 4 — multi-seller data, delivery, variants, bundles (not yet tried on real Claude)

Data (all synthetic): each product has 2–3 made-up sellers (ShowMeOut Official, Street Style Shop, Fashion Depot 24h), each seller with its own price, delivery fee and delivery days; size and colour are explicit fields; 2 products have several colours (Basic polo shirt, Joggers). Each seller is an offer with its own variant id, so the retailer still prices every cart line itself and the cart operation contract (prepare/execute, idempotent) is unchanged.

Changes the user sees in the card:

- Search results group a product's offers into one card: pick size, colour, seller (an out-of-stock offer cannot be picked), and see the price and "Estimated delivery 2–4 days · delivery fee …" of the selected offer. `limit` of `search_products` now counts products, not lines.
- The cart shows the retailer's automatic promotions (`TOP_BOTTOM_COMBO`: 50,000 VND off each top + bottom set; `SOCKS_2_PLUS`: 10% off socks from 2 pairs) with their amounts, then the voucher code. The total is still computed by the retailer and does not include delivery fees yet.
- The MCP card did not show pictures yet because the view's CSP blocks external images; illustrations are available at the retailer (`/assets/*.svg`) for the web Chat App.

Checked by tests: `tests/marketplace.test.ts` (PostgreSQL + HTTP retailer: per-seller prices, bundles, SAVE10 after the bundle, idempotent replay, pictures, UCP responses valid against the locked schema) and 12 view tests with a fake host. Not checked on real Claude.

| # | You do | Expected |
|---|---|---|
| K | "Find a basic polo shirt", change colour/size, pick another seller | The price and delivery line change; an out-of-stock seller is greyed out |
| L | Pick 1 tee + 1 pair of jeans from the same seller, add to cart, apply `SAVE10` | The cart shows `TOP_BOTTOM_COMBO -50,000 VND`, SAVE10 applied, and the total matches the retailer page |

## Run 5 — new shopping-app style view (not yet tried on real Claude)

The card view was redone following the pattern of a shopping app in chat: one horizontally scrolling row of product cards per query, tap a card to go to the detail screen, a cart with pictures grouped by seller, a checkout screen and an "Order placed" screen. No payment service's brand or interface is used; checkout is still the retailer's confirmation page, with no money taken and no card field.

- List: picture, name, colour, lowest price (with "From" if sellers price differently), the first seller plus the number of other sellers. The cards no longer have a checkbox: picking and adding happen on the detail screen.
- Detail: large picture, colour thumbnails, size chips, a list of sellers (price, delivery fee, estimated delivery date counted from today), a quantity stepper, **Add to cart** and **Buy now**. At the time, "Buy now" added to the cart and then created a checkout for the session's whole cart (the view said so); since run 7 it checks out only that seller.
- Cart: grouped by seller, picture and "colour · Size" per line, `−`/`+`/Remove, promotions and voucher, a **Checkout** button with the total. The **Cart** button at the top of every screen reads the open cart from the retailer, so an old card in the chat does not show a stale cart.
- Pictures: the view draws an illustration by category and colour itself, so it needs no network. If the retailer feed has https pictures, the server puts exactly those origins into the CSP (`resourceDomains`; `connectDomains` stays empty) and the real picture is laid on top; a broken picture falls back to the drawing.
- Completion: the list of items (from the cart this card has seen), "Estimated delivery" (synthetic), "Sold by", order total, order number. A new card opened only from `get_checkout` has no item list because that result does not include the cart.
- Not yet: struck-through prices (the retailer does not return a list price yet), star ratings, several pictures per product, splitting the cart into several checkouts per seller (one session still had one cart and one checkout; per-seller checkout came later).

Server side: cart lines also carry `productId`, product name, category, picture, size/colour, seller, delivery (looked up from the catalog by the retailer's variant id); product entries also carry the category and an https picture.

Checked: 16 view tests (fake host in Node) and one real Chromium run with a fake host that has an in-memory retailer (light/dark, add to cart, merge a tee and jeans into one cart, bundle, create checkout, completion; 0 messages sent into the chat). Not checked: whether Claude web shows pictures from the tunnel address, the card height, and screen changes inside the card on the real host.

| # | You do | Expected |
|---|---|---|
| M | "Find tops and pants" | One card, two horizontally scrolling rows; tapping a card opens the detail screen |
| N | Pick a size, colour, another seller, press **Add to cart**, then go back and add pants | One cart, two lines, grouped by seller, with the combo promotion if both come from the same seller |
| O | Press **Checkout**, open the retailer page, confirm, come back and press "Check order status" | The "Order placed" screen has the items, seller, estimated delivery date |

## Run 6 — new look and the event layer (not yet tried on real Claude)

The view got a new look (indigo-ink palette, a bill-style cart, sizes as plain text buttons) and every exchange with the host was split into three kinds of events, `notification`, `tool_call`, `prompt`. Features, main visible text and tool ids stayed as in run 5. The full description is in `docs/MCP_APP_UI.md`.

- The "Order placed" screen has a **Back to shop** button: back to the products just viewed, or asking Claude for more suggestions if the card has no list. After an order is placed, the **Cart** button no longer shows the old cart's count.
- Search: a term matches only the start of a word of the product name, colour or size. Searching "tee" no longer returns "Street Style Shop" products just because of the shop name (cause: the variant id ends with the seller code). Details in `docs/MCP_APP_UI.md`.
- One frame only: the view has a search box and shortcuts; it searches inside the frame, and an empty result stops there ("No matching products for ..."); the server tells Claude not to search again when it is empty. Every screen has a **Back to shop** button.
- Added `pnpm dev:view`: a local test host to see the view and its event log without Claude.
- Checked: 19 view tests (including tests for the three kinds of events, in-frame search, empty results and the back-to-shop button on every screen) and 3 search-match tests (run without a database), one Chromium run at 320 px and 420 px, light and dark, and the flow pick → cart → checkout → completion → back to shop on the test host (0 console errors).
- Not checked: real Claude web (pictures through the tunnel, card height, screen changes). Steps M, N, O of run 5 are still the test steps; plus: after step O, pressing **Back to shop** must return to the product list. Plus: (P) send "find a tee": no Street Style Shop product that is not a tee appears; (Q) send something the shop does not sell (for example "find sunglasses"): Claude says there is none and stops, with only one new card in the chat; (R) in the card, type "pants" into the search box and press Search: the result replaces the content in the same frame. (S) open a product: the picture must show the whole item (not cropped or blown up) in both wide and narrow frames; tapping the picture must open the large picture in the same frame, closable with **Close** or a tap on the dark backdrop, and the size/seller picked before must still be selected. Catalog data already imported does not need re-importing. The database tests (`tests/marketplace.test.ts`) were not run in that session.

## Run 7 — English text and per-shop checkout (not yet tried on real Claude)

- All view, web agent, retailer and admin text is now in English, and so are the demo catalog (product names, colours), seller ids (`smo-official`, `street-style`, `depot-24h`), category ids (`tops`, `bottoms`, `dresses`, `socks`, `accessories`) and promotion codes. Search understands English price phrases ("under 200k", "between 100k and 300k"); Vietnamese phrases still work. A local database seeded before this change needs `pnpm dev:live --reset` (or a fresh `pnpm dev:claude`) to get the English catalog; migration 008 updates the store policies text if it was never edited.
- Promotions are computed per seller, so a top and a bottom from two different sellers no longer form a combo.
- A cart with several sellers is checked out one seller at a time: creating a checkout for one seller moves only that seller's lines into its own checkout, and the other sellers' lines, prices and promotions stay exactly as they were. A price change or an out-of-stock item at one seller does not block checking out another. "Buy now" checks out only the seller of the item being bought, together with that seller's items already in the cart.
- With items from two or more shops, the cart offers **Check out only <shop>** for each shop and **Check out all N shops**. Checking out one shop shows only that shop's items and confirmation page, with **Back to cart** and **Back to shop**; nothing about the other shops. Checking out all shops lists every shop with its own items, total and confirmation page. The web agent works the same way, and its product detail has one **Add to cart** per offer (no separate select step).
- A shop's confirmation link opened again after the order was placed goes to that order in the same browser (another browser reads that the link was already used, not an error code), and the view reads checkout statuses again before listing orders waiting for confirmation, so a placed order is never offered again.
- Extra steps: (T) add a tee from one seller and jeans from another, press **Check out only** for one: only that shop is shown; confirm it on the retailer page, press **Back to cart**: the other shop is still there with the same total and the paid order is not listed as waiting; (U) check out the other shop: a second confirmation page; (V) with a new two-shop cart, press **Check out all 2 shops**: both shops with their own links.

## Run 8 — a discount code for Buy now (not yet tried on real Claude)

- Buy now used to add the offer and create the checkout at once, so a shopper who never opened the cart had no place to type a voucher. The detail screen now has an optional **Discount code** field above **Buy now**. With a code, Buy now runs add → `set_vouchers` → `create_checkout`, each on the revision the step before returned. It sends the codes the cart already had accepted plus the new one, the same as **Apply code** on the cart, because `replace_cart` does not keep codes. Vouchers carry into the per-seller checkout (covered by `tests/split-checkout.test.ts`).
- If the retailer rejects the code, no checkout is made: the view shows the cart with "Rejected" next to the code and says why it stopped, and the shopper can try another code or press **Check out**.
- The `prepare_mutation` description tells Claude the same order for a "buy now" typed in chat: ask once for a code, apply it with `set_vouchers`, then check out on the new revision.
- The shopper web app (demo client) no longer has the **Cart** button and item badge in its header; the cart card on the page still shows the item count. The Cart/bag button inside the Claude view is unchanged.
- Checked: 3 new view tests (code applied and prior codes kept, rejected code stops before checkout, a host without tool calls gets a prompt naming the code) plus the existing Buy now test. Extra step: (V) open a product, type `SAVE10`, press **Buy now**: the checkout total includes the 10% discount; repeat with `NOPE`: the cart shows "Rejected" and no confirmation page opens.
