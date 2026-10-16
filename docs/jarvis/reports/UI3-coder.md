# UI3 coder — upright cards in horizontal rows

2026-10-16, Asia/Bangkok. Coder verification PASS; independent QC/image acceptance pending. No push, merge or deployment.

- Accepted base: `1ac8d7da42c801798935b653e9d3e81dc64e7541` (G1-fix1, independently accepted by QC5bf5cb37).
- Application CSS, imported plan/AC and browser harness: `14b75f08000c5dae863bd343e6793d1a60f049cb`.
- Final harness source: `2f767fd1a5d99a37cebf9e1aa35ac4c49e3c83fc`; application equal14b75f0. Only supplemental screenshot framing changed after review found the cart scroll position in the first long-title capture. Final evidence supersedes intermediate382738b.
- Final evidence/report commit SHA is supplied in the native QC/Jarvis packet; this file cannot embed its own hash.
- Imported only `a09921b:docs/superpowers/plans/2026-10-16-vertical-product-cards.md` and `a09921b:docs/jarvis/ac/UI3.md`. Same coder branch/worktree and existing separate QC retained. No extra agents/worktrees/schedules.

## Presentation and scope

Only two CSS lines in `apps/demo-client/shopping-view.ts` changed. Cards now place a full-width, contained image above title, price and View options. Width is `clamp(200px,60vw,240px)`; image area140px,120px at the existing600px mobile breakpoint. The detail column uses flex alignment, a two-line title area and bottom-aligned action. Long titles remain intact in the DOM/accessibility text and in the existing detail heading. Removed the mobile76px image-width override; it now adjusts height only.

Existing rail flex/overflow, independent labelled focusable regions, native input, nearest focus reveal, markup and action handlers are reused. No carousel or new state/dependency. Card/details/fallback/focus selectors and all renderer callers were traced through Codebase Memory then exact source/rg; graph coordinates were stale, and no exhaustive graph claim is made. The existing quiet catalog style, artwork, color, price and offer data are retained.

No model/prompt/prose/Markdown/history/protocol/MCP/controller/security/checkout/product-data change. `agent.ts` and `chat.ts` are identical to accepted G1-fix1; its privacy and signature regressions pass in the focused run.

## Fresh proof

Windows, Node22.14.0/pnpm11.19.0, installed Edge headless and bundled Playwright. CSS-only change uses meaningful existing renderer tests and actual geometry, with no CSS-source-string tests.

- Baseline browser geometry at accepted source failed **Image must sit above title**: [expected RED](../../../output/ui3/geometry-red.txt).
- `pnpm exec tsx --test tests/shopping-view.test.ts tests/shopping-chat.test.ts tests/shopping-agent.test.ts`: **34 PASS /0 FAIL**; [focused log](../../../output/ui3/focused.txt).
- `pnpm check`: exit0; [log](../../../output/ui3/check.txt). `pnpm contracts:check`: exit0; [log](../../../output/ui3/contracts.txt).
- `pnpm exec tsx output/ui3/browser.ts`: final exit0/PASS at2f767fd; [harness](../../../output/ui3/browser.ts), [log](../../../output/ui3/browser.txt), [geometry/input notes](../../../output/playwright/ui3/notes.json).
- Working/cached whitespace checks allow existing CRLF: exit0. Exact-key scan of new report/evidence: PASS; no environment changes or credential/provider transcript data.

Main browser flow uses actual disposable PostgreSQL, local UCP/retailer HTTP, owned HTTPS loopback and the existing guest client. Model replies are **deterministically injected**, with a local logical-origin bridge and synthetic operator identity; no paid Gemini or live Auth0/Claude claim. Thirteen synthetic catalog products are seeded: six shirts and six trousers plus a long malicious-title bag. Each main query has six distinct products and real overflow at320/768/1440.

At all three widths, every card's computed image bottom precedes title, title precedes price and price precedes action. Widths200–240px and image areas120/140px are asserted; action tops align. Six cards stay at one shared row top. A separate renderer boundary probe combines the same twelve distinct actual UCP products into each row: twelve remain on one row with exactly the same rail height as six. It is not an extra model query or product-data mutation.

Native horizontal wheel first→last→first, classic scrollbar drag both directions, ArrowRight, Tab through all six actions, Tab leaving the region, Shift+Tab return/reverse, detail→Back visible originating focus, and independent row positions pass. Separate mobile-emulated touch contexts at each width use trusted CDP touchStart/move/end first→last→first; no `scrollLeft` assignment substitutes for input. Reduced-motion animation none/scroll behavior auto; no document horizontal overflow.

Missing artwork is tested in a renderer probe using an actual returned product with optional metadata absent. Broken artwork is an intercepted local SVG404 in the real single-long-product flow; the existing script loads the placeholder successfully. Long malicious text stays escaped, no injected script runs, full title is available in detail, actions/Back remain usable. Empty state remains readable. Visible pending/unavailable/rejection/recovery states are checked in a labelled renderer-only state probe; no claim of a new end-to-end recovery test.

Scrolling, navigation and selection cause **0** retailer operations. One explicit Add at each width creates **exactly1** operation and confirms the selected canonical offer/quantity1 in the returned cart (three separate guest cases/three explicit additions total). Touch and later long/empty navigation add no effects. Existing commerce behavior is unchanged.

## Image handoff

Four final captures visually reviewed, each1000px viewport height:

| Capture | Image |
|---|---|
| Desktop1440, initial | [Upright initial rows](../../../output/playwright/ui3/catalog-initial-1440.png) |
| Desktop1440, first row scrolled to last | [Reachable last cards](../../../output/playwright/ui3/catalog-scrolled-1440.png) |
| Mobile320, native touch initial | [Initial upright rows](../../../output/playwright/ui3/catalog-touch-initial-320.png) |
| Mobile320, native touch to last | [Last card/action](../../../output/playwright/ui3/catalog-touch-scrolled-320.png) |

The frames are scrolled to the assistant/catalog to show closed activity, final answer, both rows and the empty cart. Initial/scrolled pairs show the first row moving while the second stays fixed. Partial next cards and native scrollbars provide continuation affordances. Supplemental320 captures cover Back focus, escaped long title/placeholder, empty and renderer-only pending/error states. Only eight images and measured notes are retained. No private buyer/account/session/credential data appears.

## AC disposition

| AC | Coder verdict |
|---|---|
| UI3-01 | PASS: upright image/title/price/action geometry at all widths; bounded compact cards, aligned actions, contained art/fallback. |
| UI3-02 | PASS: two independent horizontal rows, genuine six-card overflow, same-height twelve-card probe, first/last reachability, no page overflow, single/empty. |
| UI3-03 | PASS: native wheel/scrollbar/touch both directions, keyboard/visible Back focus/Tab exit, reduced motion, no carousel state. |
| UI3-04 | PASS: escaped/full detail titles, missing/broken fallback, selection0/Add1 expected offer per width, visible commerce-state probe, collapsed activity and Gemini fix preserved. |
| UI3-05 | PASS:34focused/check/contracts/diff and exact-source synthetic browser proof; CSS-only product scope, no paid provider calls. |
| UI3-06 | Coder report/evidence complete; independent QC exact-source checks and own four reviewed images/report pending. |

No broad suite or paid model rerun was needed for CSS-only presentation. Physical-device, real Auth0/Claude and deployment gates remain separate; Jarvis/QC must review their own required images before acceptance.
