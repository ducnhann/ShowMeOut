# UI1 coder — collapsed web-agent catalog activity

2026-10-15. Review-ready; independent QC and reviewed-image delivery pending. Horizontal scrolling remains queued separately. No self-acceptance or deployment.

- Accepted local MVP base: `1122cef1a8fac212d9b71d3d4a5d5e8805e206a0`.
- Reviewed source/tests/browser harness: `c80e612eea8c326dc34d5e36c9ac80305989c89f`.
- Final evidence/report child SHA supplied in native/final packet. Same coder worktree/branch, no extra agents/worktrees.
- Imported only UI1 plan and AC from251c7a6; no board/QC commits. Existing Codebase Memory project unchanged; graph-first renderShoppingPage lead confirmed by direct renderer/chat/journal/main caller inspection. No exhaustive freshness claim.

## Behavior and design

The web-agent renderer now places one native closed `details`/`summary` in each completed assistant turn with stored validated catalog reads. Summary counts result rows, so a single grouped tool invocation returning two underlying searches says2reads. Expanded compact rows distinguish Search and Product lookup, escape query/title text and show observed product counts, including0. Detail rows use the validated title rather than an identifier. No empty disclosure for greetings or commerce-only assistant replies.

Final answer remains outside the disclosure; current catalog groups/cards remain outside the transcript. The disclosure uses the existing ink/yellow/paper styling, quiet border and native marker. Expanded lists have bounded height, focusable scrollable read rows and native keyboard semantics. No custom toggle handler or new protocol/store/history schema. The existing single truthful Working status already met the requirement and is reused unchanged; no invented live reads/progress.

Production changes are confined to `apps/demo-client/shopping-view.ts`: read-only projection, message body wrapper and local styles. Chat/agent/journal/controller/retailer/CSP behavior is unchanged. Product rails retain their current grid; MCP view and horizontal scrolling are untouched. Activity only projects safe fields from existing validated stored reads, never raw JSON, model intermediate text, private keys or continuation/buyer fields. Commerce pending/rejection/recovery stays visible outside it.

## AC mapping

| AC | Coder evidence/verdict |
|---|---|
| UI1-01 | PASS. RED2→GREEN renderer checks; two assistant turns produce two closed groups, mixed search/detail/empty reads count honestly, zero-read turn has none. Actual grouped two-query read gives2reads/2groups/4products. |
| UI1-02 | PASS. Tests assert answer/cards outside disclosure and no private/raw data in rows. Browser pauses injected model to inspect one Working status and no fabricated activity before completion; intermediate sentinel absent from final UI. |
| UI1-03 | PASS. Enter expands, Space collapses at320/768/1440. Native semantics, bounded focusable read list, escaped labels. Visible chat error/commerce unavailable browser cases; renderer preserves pending/rejection/recovery outside disclosure. |
| UI1-04 | PASS. Actual local HTTP browser detail/back/select0effects then Add1effect per viewport. Local product art/options/sellers/prices remain. Existing fallback tests pass. No rail/MCP/protocol/provider/dependency/config change. |
| UI1-05 | PASS. Focused27/typecheck/contracts/diff and actual UCP/retailer HTTP browser checks below. Zero-read, working, error and unavailable states recorded; synthetic model/origin seams labelled. |
| UI1-06 | Coder images/report complete; independent QC must capture and review its own desktop collapsed, desktop expanded and mobile collapsed images under output/playwright/qc-ui1, with prompt/viewport/config notes. Jarvis embeds reviewed images for human; not yet an independent acceptance claim. |

## Fresh verification

Windows, Node22.14.0/pnpm11.19.0, disposable PostgreSQL17, installed Edge headless and host-bundled Playwright.

- `pnpm exec tsx --test tests/shopping-view.test.ts`: before implementation,5passed/2failed; [RED log](../../../output/ui1/renderer-red.txt).
- `pnpm exec tsx --test tests/shopping-view.test.ts tests/shopping-chat.test.ts tests/shopping-agent.test.ts`:27passed,0failed/skipped; [focused log](../../../output/ui1/focused.txt).
- `pnpm check`:exit0; [log](../../../output/ui1/check.txt).
- `pnpm contracts:check`:exit0; frozen contracts unchanged; [log](../../../output/ui1/contracts.txt).
- `pnpm exec tsx output/ui1/browser.ts`:exit0/PASS atc80e612; [script](../../../output/ui1/browser.ts), [log](../../../output/ui1/browser.txt), [notes](../../../output/playwright/ui1/notes.json).
- Working/staged diff checks allow existing CRLF: `git -c core.whitespace=blank-at-eol,blank-at-eof,space-before-tab,cr-at-eol diff --check` and cached equivalent, exit0. RED terminal whitespace normalized only.

No broad suite rerun: shared chat/controller behavior was not changed and focused checks passed. Previous broad MVP results are historical, not claimed as newly executed.

## Required image handoff

Actual prompt: **Find shirts and jeans, with available sizes and prices.** Deterministic injected model requests `áo thun` and `quần jean` through actual local UCP HTTP against four synthetic products with real retailer offers. Real PostgreSQL/API/retailer, signed test setup and owned HTTPS loopback client; labelled logical-origin transport bridge. No live model/auth/Claude-host equivalence.

- Desktop collapsed1440×1100: [image](../../../output/playwright/ui1/catalog-collapsed-1440.png).
- Desktop expanded1440×1100: [image](../../../output/playwright/ui1/catalog-expanded-1440.png).
- Mobile collapsed320×1100: [image](../../../output/playwright/ui1/catalog-collapsed-320.png), intentionally scrolled to the assistant/catalog so both query groups/prices/options fit. Full-page companion retained.

All three required images visually inspected.768px captures and full-page variants also retained. Zero-read greeting is a separate guest case, keeping final catalog images focused. Keyboard detail/back/select/add, error and actual API-shutdown unavailable screenshots retained at all widths. Notes record dimensions, prompt, model seam and exact source SHA. No document overflow; no buyer/credential/capability data supplied to notes/images.

No known unresolved local finding from bounded author inspection. Independent QC must produce its own reviewed images, not simply relabel coder captures. Live Gemini/Auth0/Claude gates remain separately BLOCKED/unverified. No new dependencies/providers/migrations, extra agent/worktree, push, merge or deployment. Jarvis owns acceptance and next UI task.
