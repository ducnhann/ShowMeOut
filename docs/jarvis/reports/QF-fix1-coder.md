# QF-fix1 coder — confirmed channel rejection releases client pending state

2026-10-15, Asia/Bangkok. Review-ready for independent QF-fix1 AND repeated whole-QF acceptance. Coder checks are not product acceptance. External Gemini/Auth0/Claude-host gates remain BLOCKED.

- Accepted base: `a92a381a58d4dfc209acd38622d37e792d03ed96`.
- Original independent failure: `d786318434dba50b8151f4dc9bb21658504302b7:docs/jarvis/reports/QF-qc.md` and its `output/qc-qf/integrated/`; untouched.
- Authoritative corrective AC imported alone from `6f8e185:docs/jarvis/ac/QF-fix1.md`; no board/QC commit imports.
- Product fix/tests: `325f1bde07d0d3ef5750131406fadca3e365799b`.
- Reviewed source/harness: `0432f382af4bf53d4e35bff3c605b43e111d51fb` (only browser selector correction after325f1bd). Integrated run records this SHA. Product bytes unchanged between these commits.
- Final report/evidence child SHA supplied in native/final packet. Same existing coder worktree/branch, no extra agents/worktrees. Windows, Node22.14.0/pnpm11.19.0, disposable PostgreSQL17, actual client/API/retailer HTTP and installed Edge/owned HTTPS loopback proxies.

## Correction and caller trace

The shared `apps/demo-client/commerce.ts` dispatch boundary previously treated every403 as uncertain. It now finishes the original journal entry only when403 has the complete expected UCP error envelope/version, the capability matching the original cart/checkout path, and exactly the server's channel_disabled/unrecoverable message. Missing, conflicting, malformed, unknown or differently scoped content remains uncertain. A status or code alone is insufficient.

Successful response validation, original key/body/revision, first-finished journal result and genuine network/lost reply/auth401/other403/429/5xx/in-flight conflict uncertainty are preserved. No controller, journal, UI or server-policy change; no blanket pending clearance or fresh-key recovery. Existing finish/state reload makes the rejection truthful and allows the owned Cancel while the channel stays disabled.

Production caller trace: dispatchCommerce is called by shopping-controller.finish; both original-input action replay and recoverShoppingAction reach it. Main action/recovery HTTP routes use those functions; root shopping state and buttons derive the persisted journal response. Catalog/ownership/retailer gates remain intact. Existing Codebase Memory showmeout-coder supplied the graph-first symbol lead; direct rg/source traced all production callers and renderer state. No configuration change or exhaustive/fresh graph-coverage claim.

## Reproduction and verification

The unchanged base's retained integrated harness reproduced403/channel_disabled with0new retailer effects, false pending, disabled Cancel after reload/direct action, at320/768/1440. Its controlled re-enable escape was retained only in original-reproduction evidence and is explicitly FAIL. New exact cart/checkout classification tests were RED (response unfinished), and actual client HTTP was RED (200pending instead of403rejected) before implementation. The original report/ref and screenshots remain preserved.

The actual client HTTP regression uses real middleware/retailer DB/HTTP. It proves delivered rejection settles the entry and explicit cancellation succeeds while disabled. A lost actual denial reply leaves an unfinished entry, survives client restart, and explicit original-key replay settles rejection without changing key/body/revision or adding effects; no journal editing. This exercises the same retained state as the old defect. Separate true lost-effect recovery still replays the original key/body/revision without duplicate effects.

| AC | Coder result/evidence |
|---|---|
| QF-F1-01 | PASS. Original base probe FAIL preserved under output/qf-fix1/original-reproduction; original immutable QC failure retained. classification-red.txt/client-red.txt show focused RED. |
| QF-F1-02 | PASS. Exact response only;19 classification/uncertainty subcases including malformed success/network loss; original journal identity asserted. |
| QF-F1-03 | PASS. Actual demo-client→UCP→retailer HTTP/DB denial0effects, readable owned cart, rejected/no pending on reload, cancel succeeds while off; unfinished denial/restart/original-key recovery. |
| QF-F1-04 | PASS. Required focused62 and full171; original-key/revision lost-effect recovery, negative uncertainty matrix; check/contracts/frozen lock pass. |
| QF-F1-05 | PASS. Actual keyboard320/768/1440 rejection→reload/no false pending→cancel while still disabled,0checkout effects; integrated enabled shopper/retailer run PASS at0432f38,1unpaid order/1summary;25sanitized screenshots/notes. |
| QF-F1-06 | Coder packet complete; independent corrective AND repeated whole-QF acceptance requested at final child SHA. External release gates remain separate. |

Exact commands (separate executions):

- `pnpm exec tsx --test --test-name-pattern "only the authoritative" tests/shopping-actions.test.ts`: RED exact cart/checkout cases before fix; classification-red.txt.
- `pnpm exec tsx --test --test-name-pattern "real client HTTP rejects" tests/shopping-actions.test.ts`: RED pending instead of rejected before fix; client-red.txt.
- `pnpm exec tsx --test tests/shopping-actions.test.ts`:24passed,0failed/skipped after fix.
- `pnpm exec tsx --test tests/shopping-actions.test.ts tests/guest-shopping.test.ts tests/ucp-commerce.test.ts tests/ucp-browser-session.test.ts tests/mcp-single-cart.test.ts tests/retailer-channels.test.ts tests/ucp-client.test.ts`:62passed,0failed/skipped; focused.txt.
- `pnpm install --frozen-lockfile`:exit0, already up to date; install.txt. Existing dependency directory, not a fresh-machine/fresh dependency-directory install. Manifest/lock unchanged; QC must repeat its independent whole-QF install gate.
- `pnpm check`:exit0; check.txt.
- `pnpm contracts:check`:exit0; frozen hashes/projections pass; contracts.txt.
- `pnpm test`:171passed,0failed/cancelled/skipped/todo at0432f38; full.txt.
- `$env:QF_SOURCE_SHA='0432f382af4bf53d4e35bff3c605b43e111d51fb'` then `pnpm exec tsx output/qf-fix1/integrated.ts`: exit0; all local harness assertions PASS; integrated/stdout.txt and integrated/notes.json. Script/fixture adapted from retained QC harness; original refs remain intact.
- Whitespace checks allow the repository's existing CRLF: `git -c core.whitespace=blank-at-eol,blank-at-eof,space-before-tab,cr-at-eol diff --check` and cached equivalent; exit0.

## Integrated evidence and limits

The repeated run uses one real DB/API/adapter/worker/operator/shopper/retailer system. Bad mapping3invalid/approval disabled; corrected mapping1accepted/2quarantined, explicit approval/import. Compact known selection has0effects; double Enter1add; stale tab0effects; SAVE10 accepted. Genuine lost reply blocks writes, then replays original key/revision with0duplicate effects. Stale price/stock0orders; two guests/foreign scope remain isolated; malicious title/note stay escaped.

At each of320/768/1440, keyboard checkout gives403/channel_disabled and0new checkout effects; reload retains the readable cart and rejected feedback without pending, then keyboard Cancel succeeds while channels remain disabled (1cancellation effect). Only after confirmed cancellation does the operator re-enable to prepare the next viewport case. This is not a workaround for rejected checkout or cancellation. After all cases, enabled shopping creates a fresh checkout; changed information/storefront policy rejects old review; the same checkout recovers existing account and required note, then explicit fresh confirmation places1unpaid order. Preserved shop-tab polling/dashboard reports1web_agent order/405000VND, no payment. Migration rerun preserves accepted catalog/settings/policy/summary.25corrected screenshots,19original failure screenshots; visually inspected original failure320, corrected rejection/reload320, canceled1440 and confirmed overview320.

The final source-status card honestly shows unavailable: the long paced retained fixed-clock source fixture exhausts its existing four-snapshot capacity. A separate unchanged-source diagnostic reproduces four200 snapshots followed by503/snapshot_capacity_reached; diagnostics/source-capacity.json. The accepted import and confirmed metrics remain visible and intact. No quota/timeout was weakened to hide this limit; independent QC can evaluate the existing capacity behavior separately.

One diagnostic run stopped on an ambiguous browser selector because the correct rejection now appears in both transcript and status. Only the selector was scoped to shopping status with normal navigation awaited; diagnostic retained under diagnostics. No quota/timeout/product change. Normal minute-boundary pacing respects existing request limits. No original failed branch was skipped or hidden.

Safe evidence under output/qf-fix1 includes original failure reproduction, corrected integrated screenshots/notes, passing logs, RED logs and provenance. Buyer fields/summary and retailer-only order reference are masked; no private credentials/session/idempotency/continuation values in notes. Only synthetic model/operator login and labelled logical-origin loopback bridge are seams; actual DB/API/source adapter/worker/retailer and signed API JWT checks remain.

No known unresolved finding in the bounded client correction; existing source capacity limit above remains; independent QC pending. Parent QF acceptance is owned by Jarvis after QC, not this coder report. Gemini key/model and root .env absent; real Auth0/Claude-host smoke, remote Linux CI, cold-network/fresh-machine install and public deployment remain unverified/external. No new dependency, migration, provider, protocol artifact, push, merge or deployment. See [provenance](../../../output/qf-fix1/provenance.json) for presence-only facts and graph limits.
