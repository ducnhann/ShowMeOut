# A2-fix1 coder — early image fallback

2026-10-14, Asia/Bangkok. Ready for independent QC; no A3.

- Base: `c6ab90d645bdc1d3dc106d89b3dc24fac7ab4a33`.
- Source/evidence: `f9b9374173c4a2ecbe82d3357f9507460d4490a2`.
- Final/report SHA: report-only child, supplied in final/message.
- Review input read via git show: `1448ada4a6498be60b65cd41f1adb30441f3d7ae:docs/jarvis/reports/A2-qc.md`, its harness/timing notes; no QC report merge.
- Authoritative correction AC: `1f40f4767c6bf9367a2a008dcf08f714a6b98be0:docs/jarvis/ac/A2-fix1.md`.
- Environment: existing managed coder worktree, Node22.14.0/pnpm11.19.0, bundled Playwright and installed Edge.

## Root fix and caller inventory

Only runtime change: shoppingScript in apps/demo-client/shopping-view.ts shares one guarded fallback(img) action between the capturing error listener and startup scan of complete images with naturalWidth0. Guard is set before assigning the existing local placeholder, so placeholder failure cannot re-enter. Four-line delta (three additions/one replacement); no inline handler, new image service/dependency, CSP, model, session, commerce or styling change.

shoppingScript callers: main.ts serves it at /assets/shopping.js; renderer references this external deferred asset; shopping-view tests consume it. Added one behavioral VM test using the standard library, exercising pre-existing failure, late error, healthy-image exclusion and repeated-error guard. Actual browser proof below checks real resource loading, not just src assignment.

## AC mapping

| Criterion | Evidence / coder verdict |
|---|---|
| A2-07 / startup failure | PASS: artwork404 before250ms deferred-script delay now becomes loaded local placeholder; complete true/naturalWidth150 on all three card/detail images. |
| Late error / one attempt | PASS: delayed artwork404 after script startup loads placeholder; broken-placeholder404 yields one coalesced placeholder request, guard true, no additional requests during500ms observation. |
| RED → GREEN ordering / ordinary abort | PASS: same timing-controlled harness run against base fails early case; after fix it passes. Ordinary aborted artwork also passes with loaded naturalWidth150. |
| Original A2 boundaries | PASS: actual320/768/1440 keyboard composer/details/radio/quantity/selection/back/focus/overflow assertions retained; exact canonical selection quantity2 and zero selection requests. Escaped malicious title does not execute; self CSP/route/privacy tests pass. |
| Focused/check/contracts | PASS:14 focused tests, zero failed/skipped; typecheck/contracts exit0. Full suite deliberately not repeated: correction affects one external-script fallback action and has direct behavioral/browser coverage, no changed backend behavior/new unresolved risk. |
| Immutable report/evidence | PASS for coder handoff: source/report identities and browser ordering/image/request states committed. Independent QC remains pending and must rerun its unchanged reproduction. |

## Executed verification

- RED focused: `pnpm exec tsx --test tests/shopping-view.test.ts tests/shopping-chat.test.ts tests/ucp-client.test.ts tests/ucp-browser-session.test.ts`, exit1,13pass/1fail. New startup-failure test observed no placeholder assignment. .cache/a2-fix1/red.log.
- Browser RED: `pnpm exec tsx .cache/a2-fix1/browser.ts red`, exit1 on image fallback regression. Early404 errors23.5ms vs script responseEnd280.7ms; all images complete true/naturalWidth0/guard null, zero placeholder requests. Ordinary abort and late404 happened to pass in this run; they are not falsely reported as reproduced failures. Broken-placeholder early case also lacked a fallback before fix.
- Same browser harness GREEN: `pnpm exec tsx .cache/a2-fix1/browser.ts green`, exit0. Four image cases pass and all original viewport interaction assertions pass;14 injected synthetic catalog reads.
- Final focused command above: exit0,14pass/0fail/cancelled/skipped/todo,1,303.1194ms. .cache/a2-fix1/focused.log.
- `pnpm check`: exit0.
- `pnpm contracts:check`: exit0; frozen hash/fixture/composition/inventory/projection checks pass.
- Git/staged whitespace checks pass. No provider or framework install; no broad/full regression rerun.

Initial scratch harness extraction produced a syntax error; corrected only its extraction boundary before recording browser RED. This was not a product failure.

## Browser scope, states and counts

Real headless Edge, local HTTPS server forwarding requests into actual Fastify demoClient, existing synthetic injected model/UCP fixtures, disposable ignored certificate/journal. No live provider/merchant call. Script download delayed250ms through browser routing only; artwork forced404. Late-error case delays artwork500ms. Ordinary case aborts artwork. Placeholder-break case returns404 for placeholder too.

| GREEN case | Artwork error / script responseEnd ms | Final image state | Placeholder requests |
|---|---|---|---|
| early404 |22.9–23.0 /270.9 |3/3 complete true, naturalWidth150, guard true, placeholder URL |1, stable |
| ordinary abort |browser error events not recorded in this run /21.7 |3/3 complete true, naturalWidth150, guard true |1, stable |
| late404 |523.3–523.6 /16.3 |3/3 complete true, naturalWidth150, guard true |1, stable |
| broken placeholder |artwork22.9 /269.3; placeholder error272.4–272.5 |3/3 complete true, naturalWidth0, guard true |1, stable after500ms |

A deliberately unavailable placeholder remains broken; the verified safeguard is bounded attempts, not an invented successful load.

Evidence output/playwright/a2-fix1:
- browser-harness.txt: exact same RED/GREEN harness; copy to .cache/a2-fix1/browser.ts. It reuses the A2 synthetic localhost certificate at .cache/a2/browser.key/.pem; generate disposable test files locally if absent, never commit them.
- red/notes.json and red/early-404.png: failed timing/image proof.
- green/notes.json; chat/detail screenshots at320/768/1440; early-404, ordinary-abort, late-404 and broken-placeholder PNGs.
- Server/browser/journal closed by harness; screenshot/notes contain no owner cookie/provider/retailer credential/buyer information.

## Local graph and remaining gates

Approved local0.11.0 index refreshed at source: showmeout-coder,3,607nodes/6,286edges; two changed code/test paths no_recorded_issue. Generation2026-10-14T08:51:41Z. metadata_changed/old partial parse/ignored image limitations remain; direct source/test/browser evidence is authoritative.

No A3, deployment, new provider/service/dependency or general privacy classifier. Live Gemini/Claude acceptance remains separate. Await QC and Jarvis.
