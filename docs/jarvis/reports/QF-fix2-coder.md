# QF-fix2 coder — source availability does not deny import history

2026-10-15. Review-ready for independent QF-fix2 and updated final QF acceptance. No self-acceptance or deployment.

- Base: `1d7566024247a1427a86eb461090e3f9a4bfac96`.
- Reviewed source/regressions/browser harness: `df9f7c8073004efa642cc627babcf809fc434ded`.
- Final evidence/report child supplied in native/final packet. Existing coder worktree/branch, no extra agents/worktrees.
- Authoritative AC imported alone from `a423b6d:docs/jarvis/ac/QF-fix2.md`; no board/QC commit imports.
- Original F2 report, status-copy RED and screenshots remain at `9b3108bb9bee21258018181927684b016bc794de:docs/jarvis/reports/QF-qc.md` and `output/qc-qf-fix1/`. Original F1 failure remains at `d786318434dba50b8151f4dc9bb21658504302b7`.

## Change and callers

Removed only “No import has been reported as successful.” from the source availability card in `apps/retailer-portal/view.ts`. The unavailable/not-configured warning still says the provisioned source is not ready. The existing Last accepted catalog section retains sole ownership of accepted generation/import/quarantine history and its initial empty state. No conditional history logic added.

Normal Overview `/` and Catalog connection `/catalog` both use this card through the server's existing portalPage call. Checkout/channels use their own branches; error rendering selects the error branch. No caller/status/auth/adapter/journal/controller changes. A byte-exact comparison against base proves this sentence removal is the entire production delta. API, client/F1, adapter, contracts, migrations, scripts and dependency files are unchanged: [scope proof](../../../output/qf-fix2/scope.json).

Codebase Memory configuration unchanged. Graph-first portalPage query returned no indexed lead; direct source/rg covers the renderer and its server callers. This is qualified navigation, not an exhaustive graph claim.

## AC mapping

| AC | Coder evidence/verdict |
|---|---|
| QF-F2-01 | PASS. New renderer checks observed RED4 before removal. Overview/catalog unavailable+prior-success retain Generation1/1accepted/2quarantined and no false history claim. Initial unavailable/not-configured still shows no accepted catalog in its owning section. |
| QF-F2-02 | PASS. Exact production delta is one removed sentence. No duplicate history branch, adapter/limit/status/auth/F1 change. Root/catalog callers inspected. |
| QF-F2-03 | PASS. Shared retained QC status fixture rendered in local HTTP/Edge at320/768/1440 for both routes and prior-success/initial states:12screenshots, no document overflow; keyboard skip-to-content works. Notes identify fixture state and exact source SHA. |
| QF-F2-04 | PASS coder scope. Focused9/typecheck/diff pass freshly. Prior full/F1/integrated results are attributed below; not presented as fresh. QC must run final frozen/check/contracts/full suite once on corrected final. |
| QF-F2-05 | Coder packet complete; independent QF-fix2-qc.md and updated QF-qc.md requested at final child. Jarvis owns acceptance. External gates remain separate BLOCKED. |

## Fresh verification

Windows, Node22.14.0/pnpm11.19.0, installed Edge headless with host-bundled Playwright.

- `pnpm exec tsx --test tests/retailer-portal-view.test.ts`: before correction,4failed as expected; [RED log](../../../output/qf-fix2/renderer-red.txt).
- `pnpm exec tsx --test tests/retailer-portal-view.test.ts tests/retailer-portal.test.ts`:9passed,0failed/skipped; [focused log](../../../output/qf-fix2/focused.txt). Includes existing real portal/HTTP/DB checks as well as the new renderer checks.
- `pnpm check`:exit0; [log](../../../output/qf-fix2/typecheck.txt).
- `pnpm exec tsx output/qf-fix2/browser.ts`:exit0/PASS atdf9f7c8; [script](../../../output/qf-fix2/browser.ts), [log](../../../output/qf-fix2/browser.txt), [fixture notes](../../../output/qf-fix2/views/notes.json).
- Working and staged whitespace checks: `git -c core.whitespace=blank-at-eol,blank-at-eof,space-before-tab,cr-at-eol diff --check` and cached equivalent, exit0. Existing CRLF allowed; RED log terminal blank-space normalized.

Browser evidence is explicitly a focused renderer/status fixture, using the retained QC status values, not a repeated auth/onboarding/order integration claim. Visually inspected prior-success Overview320, Catalog768 and initial Overview1440. Source warning/history are legible and consistent. All12captures assert both copy and history facts; no buyer/credential/private capability data is supplied.

## Carried evidence and limits

Independent QC9b3108bb verified F1 resolved on base1d75660, fresh frozen/check/contracts/focused62/full171, actual keyboard cancellation and full integrated shopper/retailer persistence/order proof. That historical execution remains attributed to its original SHA. This task did not rerun the unchanged pipeline or broad suite. The copy-only production delta permits QC to carry that evidence forward explicitly while running its final required suite and inspecting this status correction.

Source snapshot capacity/TTL remain unchanged and expected. No new dependency, migration, provider, protocol artifact, push, merge or deployment. Real Gemini/Auth0/Claude-host gates remain external BLOCKED; no live smoke claim. No unresolved finding in this bounded correction from author inspection; independent QC and final acceptance are pending.
