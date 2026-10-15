# UI2 acceptance — horizontal product scrolling

Plan: `docs/superpowers/plans/2026-10-15-horizontal-catalog.md`. Base: `4e25b98f3ed3cdcbdc2f794a5487dcab7f244cc3`.

- [ ] **UI2-01** Products in each query group form one horizontally scrollable row at320/768/1440; increasing to six or more products does not add product rows. Query groups remain separate. No horizontal overflow of the document or clipped headings/actions.
- [ ] **UI2-02** Cards retain readable image/title/price/View options, with a clear scroll affordance. Native pointer/trackpad/scrollbar and touch gesture scroll both directions. A six-product fixture genuinely overflows at every tested width; its last product is reachable. Empty/single-result states are usable.
- [ ] **UI2-03** Each scroll region has a meaningful accessible label and visible focus; keyboard scroll works, Tab reaches offscreen actions without trapping focus, and detail→Back returns focus to the originating visible card. Scrolling one group does not move another; reduced-motion behavior is respected.
- [ ] **UI2-04** UI1 activity stays collapsed by default; final answer/products remain outside it. Existing detail/options/back/select/add, fallback, escaped long/malicious text and visible commerce error/pending/recovery remain correct. Selection/scroll/navigation cause zero mutations; explicit Add produces one expected effect.
- [ ] **UI2-05** Relevant focused tests, typecheck, contracts and diff checks pass; actual local HTTP/browser proof covers320/768/1440, independent rows, first/last positions, keyboard/pointer/touch interactions and action counts. Preserve security/protocol/checkout logic with no new dependency/migration/provider or MCP/UI change.
- [ ] **UI2-06** Coder/QC reports identify base/source/final SHAs, AC verdicts, exact checks and fixture/model/viewport notes. Independent QC supplies desktop/mobile first-position and scrolled screenshots clearly showing horizontal layout and reachable later products; Jarvis embeds reviewed examples. No live-model/auth/deployment claim from synthetic local fixtures.

Existing two-worktree workflow applies: coder SOL6.1 medium/one GOAL; independent QC, Jarvis acceptance. Keep Codebase Memory unchanged and communication concise.
