# UI3 — Vertical Product Cards Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans inline in the existing coder worktree. No new agent/worktree.

**Goal:** Display upright product cards with image above details/actions, keeping each query group in one horizontally scrolling row.

**Architecture:** Extend existing card presentation in apps/demo-client/shopping-view.ts. Retain native product-rail scrolling, data/actions and focus handling. No controller, model, protocol or product-data changes.

**Tech Stack:** Existing TypeScript HTML/CSS renderer, native browser overflow, installed test/browser tooling.

**Spec:** docs/jarvis/ac/UI3.md (latest user design); existing docs/superpowers/specs/2026-10-14-agent-retailer-mvp-design.md and UI2 accessibility/commerce invariants apply.

## Global Constraints

- Base accepted Gemini final 1ac8d7da42c801798935b653e9d3e81dc64e7541; signature/privacy correction must survive.
- Existing coder gpt-6.1-sol / medium, one GOAL; existing QC independently reviews exact commit. No new dependencies/providers/migrations/deployment.
- Graph-first Codebase Memory unchanged; exact source/browser evidence authoritative. No credentials/provider transcripts in evidence.
- No prompt/answer shortening, Markdown rendering or MCP UI work in this task.

## Review Focus

- Six/twelve products and two groups: one row per group, count does not increase row height; rows scroll independently.
- Narrow viewport: upright cards, next-card/scrollbar affordance, no page overflow or clipped actions.
- Long/malicious names and missing/broken art: readable safe details/fallback; full product name remains available through accessible detail navigation.
- Offscreen keyboard actions: Tab/ShiftTab, native arrows, escape from region and Back restore visible originating focus.
- Commerce: scrolling/select/navigation have zero effects; explicit Add exactly one expected offer/quantity effect; pending/error/recovery visible.

### Task 1: Upright cards in native horizontal rails

**Files:** Modify apps/demo-client/shopping-view.ts; reuse tests/shopping-view.test.ts and existing UI2/G1 browser harness patterns. Add bounded evidence under output/ui3/ and output/playwright/ui3/; report docs/jarvis/reports/UI3-coder.md. No new component framework or product-art/schema edits.

**Interfaces:** Consume existing query groups, validated product/variant image/title/price and View options action. Produce same markup/action contracts and public data, with upright presentation only. Existing detail/options/back/select/add handlers remain responsible for effects.

- [ ] Trace card/rail image selectors including mobile overrides, card DOM/action/focus callers and fallback; use frontend-design with existing visual style.
- [ ] Change card layout to vertical: bounded image area on top, title then price, View options below. Aim for compact 200–240px card widths, approximately140px image area (about120px on mobile), preserve aspect ratio/object-fit contain and action alignment. Adjust within that range for actual readable browser geometry; record chosen values. Keep existing rail flex/overflow structure. Remove contradictory sideways/mobile image rules rather than pile on overrides.
- [ ] Run renderer/browser checks. For this CSS-focused reversible change, avoid source-string tests that merely restate CSS. Reuse meaningful existing renderer tests; add a behavioral regression only if markup/focus logic changes. Prove actual computed image-above-title-above-action positions in the browser.
- [ ] Run pnpm exec tsx --test tests/shopping-view.test.ts tests/shopping-chat.test.ts tests/shopping-agent.test.ts; pnpm check; pnpm contracts:check; git diff --check. Expected zero failures. Broaden only on justified shared changes/failures; no paid Gemini calls needed for presentation-only proof.
- [ ] Use actual local synthetic HTTP/DB/browser at320/768/1440: six cards in each of two groups genuinely overflow; first/last positions, native wheel/scrollbar/touch and keyboard/back focus, independent groups, empty/single/long/broken art, reduced motion and action counts. Compare6vs12 row height. Preserve collapsed activity and visible final answer/commerce states.
- [ ] Inspect/capture desktop/mobile initial and scrolled views showing upright cards and reachable last card. Record fixture, injected-model seam, viewport/source and input modes; no live-provider claim. Commit bounded changes/report/evidence and send exact packet to existing QC and Jarvis. QC gets its own reviewed images, not relabelled coder captures.

Self-review: latest user request and all five review conditions map to this single presentation task and UI3 AC. No other subsystem required.
