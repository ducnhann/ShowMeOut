# Web agent grouped activity — UI1 implementation plan

Goal: keep agent activity compact and optional while the final answer and catalog products remain immediately visible. Supply actual catalog-layout images for the human to review. Horizontal catalog scrolling is the next requested change, outside this first task.

Base: accepted local MVP `1122cef1a8fac212d9b71d3d4a5d5e8805e206a0`. Scope: UCP demo web agent, not the MCP app view. Existing coder and independent QC worktrees only; coder SOL6.1 medium with one GOAL. AC: `docs/jarvis/ac/UI1.md`.

## Current behavior and design

`runShoppingTurn` already discards intermediate model text and returns only final answer plus validated read evidence. `/chat` completes a single request, saves assistant text/results, then the browser reloads. The transcript currently renders text only; catalog groups/cards are outside it. Reuse those boundaries.

- While the request is running, retain one compact truthful working status. Do not invent live tool names, counts or progress before there is evidence; streaming/SSE is unnecessary.
- For each completed assistant message with catalog reads, render one native `details`/`summary` disclosure, closed by default. A short summary such as “Catalog activity · 2 reads” exposes optional detail. Inside, show compact safe rows identifying search/product lookup, query or product title and observed result count using existing validated evidence. Count underlying reads honestly; a grouped invocation can contain multiple reads.
- Keep final answer outside the disclosure. Keep final product results and their current selection/cart actions visible outside it. Ordinary zero-read conversation has no empty activity disclosure.
- Native keyboard and screen-reader behavior, escaped text, constrained expansion and responsive layout. Keep errors, pending-commerce recovery, rejection and confirmed shopping status clearly visible.
- No raw model reasoning, prompts, tool JSON, credentials, continuation links or buyer information in activity. Existing server-owned transcript/history limits and UCP safety remain unchanged.

## Implementation steps

1. Inspect `shopping-view.ts` renderer/script/styles, `chat.ts` final-result shape and journal message consumers. Use existing Codebase Memory graph-first, qualify gaps with exact source. Reuse stored validated results; avoid a new event protocol/schema/store.
2. Add focused renderer regressions for one closed disclosure per assistant turn, multiple/search/detail/empty reads, zero-read greeting, escaped activity labels and final cards/text outside disclosure. Add chat-level regression only if shared behavior changes.
3. Implement grouped disclosure and compact pending appearance in the responsible renderer. Preserve products, ownership/commerce controls, request semantics, CSP and no-inline-handler rules. Use frontend-design without a new framework/dependency.
4. Run relevant shopping-view/chat/agent tests, typecheck, contracts and diff checks. Broad suites only if changed shared behavior or a failure warrants them.
5. Actual browser with local UCP/retailer HTTP and labeled injected model: catalog request with multiple product groups, grouped activity closed by default, Enter/Space expand/collapse, final products usable, detail/selection/add unaffected. Inspect 320/768/1440 layouts and status/error states.
6. Commit source/tests/docs and sanitized evidence; report `UI1-coder.md` with base/source/final SHAs and AC map. Send immutable packet directly to QC and completion to Jarvis. Independent QC supplies its own final screenshots and report. No deployment or horizontal-rail implementation in UI1.

## Screenshot delivery

QC must provide clean final screenshots, not only test logs: desktop catalog with collapsed activity; same catalog with activity expanded; mobile catalog with activity collapsed. Save viewport images and optional full-page images under `output/playwright/qc-ui1/`. Include actual prompt, viewport and synthetic/model configuration in sanitized notes. Images should show the product cards, query groups, prices and options affordance clearly. Jarvis embeds the reviewed desktop/mobile images and links the expanded example when reporting to the human.
