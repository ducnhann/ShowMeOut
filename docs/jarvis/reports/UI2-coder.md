# UI2 coder — native horizontal catalog rows

2026-10-15. Review-ready; independent QC and reviewed images pending. No self-acceptance or deployment.

- Accepted UI1 base: `4e25b98f3ed3cdcbdc2f794a5487dcab7f244cc3` (QC20c9c3fc).
- Reviewed source/tests/browser harness: `b44c5b5fd2bcfd2508ef069eca4e9bdd4db3a15e`.
- Final report/evidence child SHA supplied in native/final packet. Same coder worktree/branch; no extra agents/worktrees.
- Imported only plan/AC from00fbf2f. No board/QC commits. Existing Codebase Memory configuration unchanged; graph-first renderer lead was stale, so exact source/rg traced rail/card/media and detail/back focus behavior. No exhaustive graph claim.

## Result and ownership

Each query's existing product rail is now a native horizontal flex row with bounded240–320px cards, horizontal overflow, visible partial next card/native scrollbar, and an accessible focusable region labelled by query. Removed the mobile stacking rule. Query headings remain outside their own independent rows; there is no document overflow. No carousel, drag framework, snap, automatic rotation or extra row state.

Native arrow scrolling and Tab remain browser-owned. A small catalog-action focus handler requests nearest instant native visibility after focus, only if that action is still focused. This fixes an observed8px clipped action after backward Tab; stale/unrelated focus cannot move old cards. Existing detail/Back opener focus is reused and benefits from the same visibility guard. Scroll padding leaves focus room. No key interception or trap; reduced motion remains respected.

Production changes are confined to `apps/demo-client/shopping-view.ts`. UI1 activity stays closed by default and answer/cards stay outside it. Prices/options/art/fallback, commerce status/recovery, ownership/auth/CSP, transport/history, checkout and MCP are unchanged. No dependency/provider/migration/protocol changes.

## AC mapping

| AC | Coder evidence/verdict |
|---|---|
| UI2-01 | PASS. Actual six products in each of two rows at320/768/1440. Browser geometry records one shared top per row, overflow width greater than viewport, independent groups and no document overflow. |
| UI2-02 | PASS. Readable card image/title/price/options, partial-next/native-bar affordance. Desktop native wheel and actual scrollbar drag pass. Separate mobile touch contexts use trusted touch start/move/end to reach last product and return first; last action fully reachable. Empty/single/long result cases pass. |
| UI2-03 | PASS. Labelled focusable region/visible focus; arrow scroll, Tab to last, Tab leaves the row, Shift+Tab returns, detail→Back restores originating visible action. Row positions independent. Reduced-motion animation none/scroll behavior auto; focus reveal instant. |
| UI2-04 | PASS. UI1 collapsed activity and answer/card boundaries preserved. Scroll/navigation/selection0retailer effects; explicit Add1effect, selected canonical offer/quantity1 confirmed in returned cart. Escaped long malicious title, art/fallback tests, pending/rejection/recovery renderer checks pass. |
| UI2-05 | PASS. Focused29/check/contracts/diff; actual local UCP/retailer HTTP/Edge native-input matrix below. No backend/security/checkout/MCP changes. |
| UI2-06 | Coder report and first/scrolled images complete. QC must independently supply reviewed desktop/mobile initial/scrolled images under output/playwright/qc-ui2 with prompt/config/source/viewport notes. Jarvis embeds reviewed images; independent acceptance pending. |

## Fresh proof

Windows, Node22.14.0/pnpm11.19.0, installed Edge headless/host-bundled Playwright and disposable PostgreSQL17.

- `pnpm exec tsx --test tests/shopping-view.test.ts`: before implementation,7passed/1failed (missing accessible row); [RED log](../../../output/ui2/renderer-red.txt).
- Actual browser exposed the clipped focused action before the nearest-visibility guard; [geometry RED](../../../output/ui2/focus-clipping-red.txt).
- `pnpm exec tsx --test tests/shopping-view.test.ts tests/shopping-chat.test.ts tests/shopping-agent.test.ts`:29passed,0failed/skipped; [focused log](../../../output/ui2/focused.txt).
- `pnpm check`:exit0; [log](../../../output/ui2/check.txt).
- `pnpm contracts:check`:exit0; frozen artifacts unchanged; [log](../../../output/ui2/contracts.txt).
- `pnpm exec tsx output/ui2/browser.ts`:exit0/PASS atb44c5b5; [script](../../../output/ui2/browser.ts), [log](../../../output/ui2/browser.txt), [measured notes](../../../output/playwright/ui2/notes.json).
- Working/staged whitespace checks allow existing CRLF: `git -c core.whitespace=blank-at-eol,blank-at-eof,space-before-tab,cr-at-eol diff --check` and cached equivalent, exit0. RED terminal whitespace normalized only.

The browser fixture has thirteen synthetic products: six in `áo`, six in `quần`, plus a separate long/malicious-title single-result case. Both main rows genuinely overflow all widths; this is not a two-card desktop fixture. Actual PostgreSQL/UCP/retailer HTTP and owned HTTPS loopback client are used. Model and logical-origin transport bridge are labelled synthetic seams. Native wheel distance is bounded to the measured row range and its hit target checked; no scrollLeft assignment substitutes for input. Desktop mouse/keyboard/classic-scrollbar contexts and separate mobile-emulated touch contexts are explicit in notes. Native scrollbar drag passed at all three widths; touch first→last→first and independence also passed at all widths.

Early harness diagnostics included a high-level touch command producing no movement, and an oversized wheel reset causing browser history navigation. Final proof uses trusted [Chrome Input protocol](https://raw.githubusercontent.com/ChromeDevTools/devtools-protocol/master/json/browser_protocol.json) touch events and measured native wheel distances. The real focus clipping was fixed in the owning renderer; no service limit/timeout was weakened. Failed diagnostic services were cleaned up only by verified owned fixture identity. No failed assertion is credited as PASS.

## Image handoff

Actual prompt: **Find shirts, polos and trousers with sizes and prices.** Injected model requests `áo` and `quần`; all product facts/actions come from local validated UCP/retailer data. Viewports1440/768/320×1000. Touch captures use separate mobile emulation; desktop captures show native scrollbar/partial-next affordance. Four required images visually inspected:

- [Desktop initial](../../../output/playwright/ui2/catalog-initial-1440.png).
- [Desktop scrolled](../../../output/playwright/ui2/catalog-scrolled-1440.png).
- [Mobile initial](../../../output/playwright/ui2/catalog-touch-initial-320.png).
- [Mobile scrolled](../../../output/playwright/ui2/catalog-touch-scrolled-320.png).

Additional tablet, keyboard Back-focus, single/long/empty and full-page captures retained. Images are positioned at the activity/catalog so headings/cards/prices/options are clear. Notes contain no buyer/credential/private capability data. QC must independently capture/review its own images under output/playwright/qc-ui2, not relabel coder captures.

No broad suite or unchanged order pipeline rerun: presentation/focus changes are covered by focused tests and actual HTTP action counts. Earlier MVP results remain historical. No known unresolved local finding from bounded author inspection; QC/Jarvis acceptance pending. Physical-device testing and live Gemini/Auth0/Claude-host gates remain separately unverified/BLOCKED. No push, merge or deployment.
