# A3 coder — direct commerce and durable shared state

2026-10-14, Asia/Bangkok. Ready for independent QC. Coder verdict: **PASS for all A3 acceptance rows**; QC acceptance and the next dispatch remain Jarvis decisions. No R1.

- Base: `1a8dd931caa5f24453ee095e33b1b3a44bde690f`.
- Source/tests/docs/browser evidence: `4cae1da4363cf8c279447813f06d7c603d709c27`.
- Final/report SHA: report-only child of that source commit, supplied in the final handoff message.
- Environment: existing managed Windows worktree, PowerShell, Node22.14.0/pnpm11.19.0, bundled Playwright and installed Edge. Tests use isolated embedded PostgreSQL and real local HTTP services; browser hosts use a disposable localhost HTTPS certificate.
- Plan/spec/AC: `docs/superpowers/plans/2026-10-14-ucp-agent.md`, `docs/superpowers/specs/2026-10-14-agent-retailer-mvp-design.md`, `docs/jarvis/ac/A3.md`.

## Change and caller inventory

The guest buttons and legacy forms now share `shopping-controller.ts`, the existing `prepareCommerce`/`dispatchCommerce`/`readCommerce` client validators and SQLite request journal. The controller merges an add into the current owned active cart, checks the browser's reviewed revision, retains the original high-level intent and wire body, and projects fresh public state before later model turns. Root, legacy product/resource forms, action/recovery routes and chat callers were updated together. No demo-client runtime import accesses API internals or retailer databases.

The API shares existing commerce authorization/render validation with `GET /ucp/active-cart`, documented as a ShowMeOut extension. The existing core shopping lock/single-cart guard now protects guest UCP creation at preparation and execution. UCP requests durably bind their original expected revision and first response revision; reads/mutations expose a safe numeric ETag, and the independent remote transport exposes only the optional ETag field. SQLite identity/restart/backup/dispatch retain the same reviewed revision. Migration006 and the migration runner were updated; frozen artifacts and dependencies are unchanged.

The view separates selection, added/updated, retailer rejection and pending state. It provides quantities/removal, vouchers, cart/checkout cancellation, checkout creation, owned HTTPS handoff, current status and original-key recovery. Unknown replies disable writes across tabs; tab storage retains only public action context and CSRF. Server-held proof, buyer information and continuation URL stay out of root/model context. Expired view state is cleaned separately from commercial history. The expired-cookie renewal hook now replaces the old request cookie, so the renewal GET is usable immediately. Terminal checkout refresh replaces an obsolete summary with expired/canceled/completed unpaid status.

Changed areas: `apps/api/{operations,ucp-commerce}.ts`; demo-client `chat`, `commerce`, `guest`, `journal`, `main`, `shopping-controller`, `shopping-view`; `packages/contracts/ucp/remote.ts`; migration006/runner; shopping-actions, guest-shopping, shopping-chat and shopping-view tests; UI_CONTRACTS; sanitized `output/playwright/a3` evidence. The source commit contains38 files, including browser screenshots and exact harness/verification notes.

## A3 acceptance mapping

| AC | Evidence and coder verdict |
|---|---|
| A3-01 | PASS: real Edge journey uses explicit buttons for selection/add, quantity/voucher changes, removal, cart/checkout cancellation, checkout creation, hosted handoff, status refresh and original request recovery. Actual HTTP controller tests exercise the same actions without a chat prompt. |
| A3-02 | PASS: client prepare/dispatch/read validators remain the write path; real UCP and retailer HTTP are exercised. Guest proof stays in HttpOnly cookie/server transport. Current unit and browser checks reject wrong CSRF/foreign origin; independent owned-resource reads reject foreign guests. |
| A3-03 | PASS: two browser tabs report the same cart ID; stale quantity9 is rejected and refreshed to2. Two controller adds merge into the same cart. Later model context contains current quantity2 and no continuation/token. API active-cart reads supply current revision after reload. |
| A3-04 | PASS: deliberate browser double click sends one mutation. Lost committed PUT blocks new writes, survives reload and recovers its original key with zero additional retailer operations. Focused journal tests retain original precondition across restart/backup; existing UCP/guest tests cover middleware/retailer lost-response lookup and all enabled mutation recovery. Browser wire-loss recovery uses the saved API response, not a claimed second retailer dispatch. |
| A3-05 | PASS: selection emits no mutation and says not added. Confirmed mutation says added/updated. SAVE10 is applied; SALE10 is rejected with retailer feedback and totals. Business-error responses stay rejected; uncertain transport stays pending. Historical voucher warnings do not turn a successful cancel/conversion into a failed mutation. |
| A3-06 | PASS: new stale revision returns412 without allocating a UCP request; malformed tags return400 and missing tag428 with no allocation. Foreign resource GET returns403 from UCP. Controller tests observe retailer price180000 and stock rejection retaining confirmed quantity1/total180000; root refreshes confirmed state. |
| A3-07 | PASS: owned checkout read and HTTPS/no-credentials URL validation precede handoff redirect. Real browser guest entry and explicit retailer review create exactly one order; opening/returning alone create zero orders. Polling after explicit confirmation shows completed order and explicitly no collected payment. |
| A3-08 | PASS: keyboard and no-horizontal-overflow assertions at320px; sanitized screens cover initial empty, selection, pending/recovery, foreign-resource error, renewed guest, removed empty cart, canceled checkout, expired checkout and confirmed unpaid order. Refresh/back-to-shop remains available. Expiry summary is independently asserted to say expired, and handoff disappears. Completed views also checked at768/1440px. |
| A3-09 | PASS: whole journey uses actual local API and retailer HTTP; model only is injected. Required31-test focused suite and124-test whole suite pass, including MCP one-cart and locked-byte staging/checkout regression. Contract hashes/inventory remain unchanged. |
| A3-10 | PASS: UI_CONTRACTS documents `{cart:null|validated cart}` as a ShowMeOut local extension with existing ownership/admission checks, with no invented standard capability or frozen artifact change. |
| A3-11 | PASS: strong numeric ETag/If-Match; SQLite and PostgreSQL persist original precondition as identity. Cached replay returns its first body/ETag despite later revision changes; changed header with the same key conflicts. New requests reject stale/missing/invalid tags before intent allocation and never adopt a newly read revision for an old replacement body. |

## Executed final verification

- `pnpm exec tsx --test tests/shopping-actions.test.ts tests/guest-shopping.test.ts tests/ucp-commerce.test.ts tests/ucp-browser-session.test.ts tests/mcp-single-cart.test.ts`: **exit0,31pass/0fail/cancelled/skipped/todo**,27904.5225ms.
- `pnpm test`: **exit0,124pass/0fail/cancelled/skipped/todo**,19938.9147ms. Final full run followed the terminal-summary correction; the earlier full pass was repeated because that shared change warranted it.
- `pnpm check`: exit0, `tsc --noEmit`.
- `pnpm contracts:check`: exit0, locked artifact hashes, hosted response fixtures, discount composition, REST inventory and locked mutation projections pass.
- `git diff --check` and exact staged diff check: exit0. Saved harness EOF normalized before source commit; no behavioral source change followed verification.
- `pnpm exec tsx .cache/a3/browser.ts`: **exit0/pass:true**. Final browser client `https://localhost:60114`, API `http://127.0.0.1:60126`, retailer `http://127.0.0.1:60123`, hosted retailer `https://localhost:60115`. Exact config/assertions in `output/playwright/a3/notes.json`; reproducible harness in `browser-harness.txt`; command/result summary in `verification.txt`.
- Current unit agent/chat/view suite also passed24/24 before final service runs; full suite includes those cases. The expired-cookie renewal assertion was observed failing before its fix. Initial missing revision/controller regressions were observed failing before implementation.

Actual browser evidence includes selected/added, accepted/rejected voucher, pending, guest hosted entry, retailer review without exported form values, completed unpaid order, foreign error, renewed guest, removed empty cart, cancellation and expiry screenshots. Final expired/renewed/empty/order screenshots were visually inspected for layout and status accuracy.

## Test boundaries and remaining risks

Rapid independent boundary cases initially exhausted unchanged per-minute quotas. Disposable HTTP tests start fresh limiter windows between independent boundary phases; browser restarts only its test API process before independent expiry/removal checks (all durable data retained) and waits for the next actual limiter window before the final expiry case. Production quotas were neither raised nor bypassed. The real primary journey completes within normal quotas.

Automatic approval review previously failed on the account usage limit; the rejected browser launch did not execute. Work resumed after the reported reset time and ordinary usage availability was confirmed. All final service checks ran through normal approval; no alternate sandbox/tool bypass was used. A browser-only assertion initially matched two status elements; its locator was narrowed and the complete harness rerun successfully.

Apply additive migration006 before running the updated API. Existing authenticated callers keep optional preconditions; guest resource writes now require reviewed revisions. Legacy historical journal entries remain recoverable through their saved original request; no pending history is deleted. The durable local guest cookie remains necessary for reconnect ownership. An unavailable owned read disables mutation and qualifies cached state.

No required A3 check skipped and no remaining local blocker. Live Gemini/external merchant/public hosting was not tested; A3 explicitly permits an injected model and requires local services. Independent QC is still required. No deployment, push, merge, R1, extra worktree, subagent, new dependency or provider switch.

Skills used inline: ponytail/full, executing-plans, TDD, systematic-debugging, receiving-code-review, frontend-design, playwright and verification-before-completion. Existing delegated workflow overrides extra approval loops, agents and whole-plan continuation; Windows-native commands/harness preserve the skills' validation intent. No skill was used to send external messages.
