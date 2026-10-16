# UI3 — upright cards, horizontal scrolling

Base: accepted G1-fix1 final 1ac8d7da42c801798935b653e9d3e81dc64e7541. Plan: docs/superpowers/plans/2026-10-16-vertical-product-cards.md.

- UI3-01: Every catalog card is upright at320/768/1440: product image above title/price, View options below. Readable bounded widths and compact image area, consistent alignment; art retains aspect ratio and fallback. No sideways image/details layout on mobile or desktop.
- UI3-02: Each query group remains one independent native horizontal row, with reachable first/last product, next-card/scrollbar affordance and no document horizontal overflow. Six products genuinely overflow at each width; twelve products do not create another row or increase rail height. Empty/single states usable.
- UI3-03: Native pointer/wheel/scrollbar/touch both directions and keyboard access work. Labelled focusable rails, visible focus, Tab/ShiftTab reach offscreen actions and leave row, Back restores visible originating card. Reduced-motion respected; no carousel dependency/state.
- UI3-04: Escaped long/malicious titles, missing/broken images, detail/options/back/select/add and visible commerce pending/error/recovery stay usable. Full names reachable through accessible detail flow. Scroll/navigation/select cause zero mutations; explicit Add one expected offer/quantity effect. UI1 collapsed activity and Gemini private-signature fix preserved.
- UI3-05: Focused renderer/chat/agent tests/check/contracts/diff pass; actual browser geometry proves vertical arrangement and one-row behavior at320/768/1440. Product-only presentation scope, no model/prompt/history/security/protocol/checkout/data/MCP changes. No paid provider test required; report synthetic seams honestly.
- UI3-06: Coder commits docs/jarvis/reports/UI3-coder.md with exact base/source/final SHAs, AC/checks/limits and desktop/mobile initial/scrolled images. QC independently tests exact source in existing worktree, writes/commits docs/jarvis/reports/UI3-qc.md and supplies own four reviewed images under output/playwright/qc-ui3/. Jarvis reviews images before acceptance/delivery. No receipt-only messages, extra agents/worktrees, push/merge/deployment.

Human requested planning and dispatch directly; existing two-chat execution method remains authorized. Shortening duplicated agent prose is outside UI3.
