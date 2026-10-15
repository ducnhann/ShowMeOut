# UI2 — horizontal catalog rows

Goal: reduce catalog height by displaying each search group's products in one horizontally scrollable row on desktop and mobile. Base accepted UI1: `4e25b98f3ed3cdcbdc2f794a5487dcab7f244cc3`. AC: `docs/jarvis/ac/UI2.md`.

## Design and boundaries

Reuse the existing `.query-group`/`.product-rail`/`.product-card` structure in `apps/demo-client/shopping-view.ts`. Each query keeps its heading and independent single row. Use native horizontal overflow, readable bounded card widths and an obvious overflow affordance (a partial next card and/or visible scrollbar). The page itself must not overflow horizontally. Row height must not grow with product count. Empty and single-product results remain sensible.

Use a labeled focusable scroll region with visible focus and native keyboard scrolling; Tab still reaches every View options button, including offscreen cards. Touch swipe, trackpad/mouse scrolling and scrollbar must work. Prefer native CSS/platform behavior; no carousel library, auto-rotation, drag framework or extra control state. Optional snap must not trap input or force motion. Preserve reduced-motion preferences.

Existing detail/back navigation restores focus to the originating card and keeps it visible. Selection still has zero commercial effects; explicit Add remains the only mutation. Preserve UI1 collapsed activity, final answer visibility, query identity/product options/prices/art/fallback, commerce status/recovery and all protocol/security behavior. Do not change MCP rendering, model/transport/history/schema, product data or checkout logic.

## Work

1. Inspect renderer/style/media rules and detail/back focus callers; use existing graph-first navigation with direct source for gaps. Remove the mobile grid override that currently stacks cards, rather than layering contradictory rules.
2. Implement the row at the responsible presentation layer, keeping card text/price/action readable and every product reachable. Use frontend-design and existing dependencies.
3. Add meaningful focused renderer/browser proof. A fixture must include at least six products in one query group plus a second group, so overflow is actually exercised on desktop as well as mobile. Avoid implementation-mirroring CSS assertions as the sole proof.
4. Run relevant shopping-view/chat/agent tests, typecheck, contracts and diff checks. Broaden only if shared behavior changes or failures justify it.
5. Actual local UCP/retailer HTTP/Edge at320/768/1440: swipe/native scroll both directions, keyboard scroll and Tab to last card, independent group position, detail/back focus and explicit selection/add effects. Inspect long product names, empty/single results and collapsed activity. Screenshot first and scrolled positions.
6. Commit bounded source/tests/docs/evidence and `UI2-coder.md`; send immutable packet directly to existing QC, completion to Jarvis. QC independently checks AC and produces its own desktop/mobile initial/scrolled images under `output/playwright/qc-ui2/` for human delivery. No extra agents/worktrees or deployment.
