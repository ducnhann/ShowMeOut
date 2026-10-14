# A3-fix1 coder — preserve shop during retailer navigation

2026-10-14, Asia/Bangkok. Ready for independent QC. Coder verdict: PASS for correction rows and parent A3-08; independent QC remains required. No R1.

- Base/final A3: `6cbc8a44c86dd0a1c7c16d321dc47c0558a564d5` (original source `4cae1da4363cf8c279447813f06d7c603d709c27`).
- Correction source/tests/docs/evidence: `0087841adb21aa485f5fb1ce8e17ad7932308fdd`.
- Final/report SHA: report-only child, supplied in final/native handoff.
- Exact QC input read from `f400869638fc30dc034273fbdeb695b56e196236:docs/jarvis/reports/A3-qc.md` and its hosted-return probe. Original FAIL and evidence preserved; no QC commit cherry-picked.
- Imported only `c283dda:docs/jarvis/ac/A3-fix1.md`, verified byte-identical before staging. No Jarvis board commit imported. Parent A3 plan/spec/AC still apply.

## Root cause and bounded fix

The original root and legacy handoff anchors navigated their originating page to the retailer. After confirmation the retailer terminal order page had no controls, leaving no shop page to refresh. Both anchors now use normal `target="_blank" rel="noopener noreferrer"` navigation through the unchanged owned `/shopping/handoff/:id` route. The legacy retailer-order link uses the same attributes. Visible copy announces “new tab” and explains Ctrl+W to close that retailer tab, return here and refresh retailer status.

Runtime delta is two presentation lines across `apps/demo-client/shopping-view.ts:93` and `apps/demo-client/main.ts:118` (three anchors). No redirect/auth/commerce/client transport/controller/retailer/schema/provider/dependency/migration change. No capability or custom return URL added. Existing ownership, status and HTTPS/no-userinfo checks remain intact. Updated view test and UI_CONTRACTS; source commit also contains exact correction AC and separate sanitized RED/GREEN evidence.

Caller inventory: graph-first search found demoClient/renderShoppingPage and connected tests; direct source/literal inventory checked root shoppingResource handoff, main legacy resource handoff/order anchor, their root/resource handlers, owned redirect route, renderer/asset callers, shopping-view tests and browser harnesses. Root completed view has no external order anchor to change. No other demo-client retailer handoff/order anchor found.

## Reproduction and browser result

QC's focused probe was rerun before any product edit, with only scratch/output/certificate paths adapted. Actual Edge/local API/retailer HTTP: explicit confirmation produced one unpaid order, one open page on retailer origin, no `a,button,form` controls, and no remaining shop tab. Exit1 on the exact A3-08 missing-return assertion. Notes/screens/stdout and adapted probe retained under `output/playwright/a3-fix1/red/`.

The corrected harness independently exercises root320 and legacy320 confirmed entries. Enter opens a second page; the originating page object and exact original URL stay open. Explicit local retailer review creates exactly one order in each independent context. Headless native-tab equivalent closes the retailer page and activates the retained original object; Enter on its existing status-refresh link then reads completed authoritative state and unpaid text, with zero additional retailer operation effects. There is no client `goto`, return URL injection or history after handoff. Both original/retailer page identities and sanitized URLs before return, original URL after return and effect deltas are recorded in `green/notes.json`.

Root768 and legacy1440 preview cases close the retailer tab without confirming: zero new orders and refreshed requires_escalation state. Both root and legacy320 entry screens are additionally resized/captured at768/1440 for instructions and no-overflow checks. The completed legacy retailer-order anchor is activated with Enter and also returns by closing its separate page; it preserves its original resource URL and creates no extra order. All popup cases assert null opener and empty document/network referrer. No page errors collected. Screenshots were captured with animations disabled and visually checked for readable instructions/status at320/1440.

## Acceptance mapping

| AC | Evidence / coder verdict |
|---|---|
| A3-F1-01 | PASS: three anchors use announced normal new-tab navigation with explicit noopener/noreferrer. Both root and legacy original pages stay open; Windows Ctrl+W/refresh instructions visible. Legacy order link is independently exercised after completion. |
| A3-F1-02 | PASS: root points only at owned local handoff, not continuation. Existing route/validators unchanged. Real popups have null opener, empty referrer and explicit safe rel. New view regression confirms no capability URL in root HTML. No new proof/buyer/provider data exposure. |
| A3-F1-03 | PASS: exact original QC probe reproduced failure on unchanged base; green root320 performs Enter→new retailer page→explicit review/order→native-tab-equivalent close/activate→Enter refresh, retaining original object/URL, one unpaid order and zero extra commercial effects. |
| A3-F1-04 | PASS: independent legacy320 same supported interaction and completed status. Root/legacy instructions checked320/768/1440; independent root768/legacy1440 unconfirmed return gives zero orders. Legacy external order link checked for safe popup and retained originating page. |
| A3-F1-05 | PASS: required focused31, view5, typecheck, contracts and diff checks pass. Existing commerce/recovery/ownership guarantees exercised by required suite. Previous full124 evidence remains attributed to original A3 SHA; no new shared commerce behavior warrants repeating it. |
| A3-F1-06 | PASS for coder handoff: immutable source/report identities, imported exact AC, commands and separate browser evidence recorded. Independent `A3-fix1-qc.md` remains QC's pending deliverable. Original FAIL preserved. |
| Parent A3-08 | PASS for coder correction: retailer navigation no longer consumes the shop; supported tab-close and existing status-refresh interaction demonstrated through both entries. Other original A3 rows remain covered by focused regressions/prior independent QC. |

## Exact executed checks

- `pnpm exec tsx .cache/a3-fix1/red.ts`: exit1, expected assertion “A3-08: handoff leaves no shop tab or in-page route back to shop”; one order, one retailer page, zero controls. Original service config in red/notes.json.
- `pnpm exec tsx --test tests/shopping-view.test.ts`: new link test observed RED (missing target), then GREEN **5pass/0fail** after markup fix,468.9818ms.
- `pnpm exec tsx .cache/a3-fix1/green.ts`: **exit0/pass:true**, four independent scenarios, two confirmed orders total, no preview orders, no extra commercial effects or page errors. Client `https://localhost:58446`, API `http://127.0.0.1:58456`, retailer `http://127.0.0.1:58453`, hosted `https://localhost:58447`. Exact harness/config/screens/results in green/.
- `pnpm exec tsx --test tests/shopping-actions.test.ts tests/guest-shopping.test.ts tests/ucp-commerce.test.ts tests/ucp-browser-session.test.ts tests/mcp-single-cart.test.ts`: **exit0,31pass/0fail/cancelled/skipped/todo**,13361.0737ms; output in focused.txt.
- `pnpm check`: exit0.
- `pnpm contracts:check`: exit0, locked artifact hashes/fixtures/discount composition/REST inventory/mutation projections pass.
- `git diff --check` and staged diff check: exit0; normal LF/CRLF notices only.

Environment: existing Windows managed coder worktree; Node22.14.0/pnpm11.19.0, bundled Playwright/installed Edge, normal migration006, disposable PostgreSQL/local HTTP and disposable HTTPS browser hosts. Model alone injected; validated discovery and commerce replies. No quota reset/raise or API restart in green; all four cases passed within existing windows. Temporary key/proof/SQLite data stay ignored; exported URLs omit continuation queries and guest form values. Reproduction instructions in `output/playwright/a3-fix1/README.md`.

## Graph limits and scope ruling

Initial graph generation08:51:41Z was stale for current main/view. Full native refresh of this exact root as showmeout-coder produced3736nodes/6632edges, generation2026-10-14T14:28:19Z. All four changed source/test/AC paths report no recorded parse issue but metadata_changed even after refresh. Eight historical/SQL partial parses,61 intentional exclusions,zero skipped/unusable files remain; no completeness claim. Full exact-path diagnostics retained in graph-coverage.json. Direct source/Git and executed browser evidence take precedence.

Ruling: existing scoped task/worktree and native Windows ledger/harness replace skill bash scaffolding; existing independent QC is final reviewer, no added delegation or whole-plan continuation. Explicit correction dispatch governs the link-only verification scope. No minor findings deferred. Full suite was deliberately not repeated for unchanged shared behavior, and its original124 pass is not presented as correction-SHA evidence.

No remaining local blocker. Live external provider/merchant/hosting not tested; this task requires local HTTP/Edge. Migration006 from A3 still required; no new migration. No R1, deployment, push, merge, extra worktree, subagent or next task. Ready for QC to independently review both corrected entry points and native return behavior.
